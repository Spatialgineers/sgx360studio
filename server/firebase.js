// Firebase desde el servidor, sin Admin SDK (igual que summitxr: el servicio de Cloud Run que publica AI Studio
// no tiene permisos propios sobre Firestore). Dos piezas:
//  - quién es: el ID token se verifica con Identity Toolkit;
//  - datos: Firestore por REST con el token de la persona, así que mandan las reglas (firestore.rules).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
// Desarrollo: con SGX_EMULATORS=1 todo va a los emuladores locales de Firebase, con un proyecto de mentira
// ("demo-sgx"). Así se prueba guardar, abrir y las reglas sin tocar los datos reales. En producción no se activa.
export const EMU = process.env.SGX_EMULATORS === '1' && process.env.NODE_ENV !== 'production';
const fileConfig = JSON.parse(readFileSync(join(ROOT, 'firebase-applet-config.json'), 'utf8'));
export const fbConfig = EMU ? { ...fileConfig, projectId: 'demo-sgx', storageBucket: 'demo-sgx.appspot.com', apiKey: 'demo', emulators: true } : fileConfig;
const FS_ORIGIN = EMU ? 'http://127.0.0.1:8080' : 'https://firestore.googleapis.com';
const ID_ORIGIN = EMU ? 'http://127.0.0.1:9099/identitytoolkit.googleapis.com' : 'https://identitytoolkit.googleapis.com';
export const STORAGE_ORIGIN = EMU ? 'http://127.0.0.1:9199' : 'https://firebasestorage.googleapis.com';
const DB = fbConfig.firestoreDatabaseId || '(default)';
const DOCS = `${FS_ORIGIN}/v1/projects/${fbConfig.projectId}/databases/${encodeURIComponent(DB)}/documents`;
const TEAM_DOMAIN = (process.env.SGX_TEAM_DOMAIN || 'spatialgineers.com').toLowerCase();
const TEAM_EMAILS = new Set((process.env.SGX_TEAM_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));

// ---------------------------------------------------------------- valores de Firestore REST
export function enc(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)])) } };
}
export function dec(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return Date.parse(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
  return null;
}
const headers = (token) => ({ 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) });
const docPath = (p) => p.split('/').map(encodeURIComponent).join('/');
async function fail(r) { const e = new Error(`firestore ${r.status}`); e.status = r.status; throw e; }

/** Lee un documento. Sin token: solo lo que las reglas dejan leer a cualquiera. Devuelve null si no existe. */
export async function getDoc(path, token) {
  const r = await fetch(`${DOCS}/${docPath(path)}`, { headers: headers(token), signal: AbortSignal.timeout(8000) });
  if (r.status === 404) return null;
  if (!r.ok) await fail(r);
  return dec({ mapValue: { fields: (await r.json()).fields || {} } });
}
export async function setDoc(path, data, token) {
  const r = await fetch(`${DOCS}/${docPath(path)}`, { method: 'PATCH', headers: headers(token), body: JSON.stringify({ fields: enc(data).mapValue.fields }), signal: AbortSignal.timeout(8000) });
  if (!r.ok) await fail(r);
}
export async function patchDoc(path, data, token) {
  const mask = Object.keys(data).map((k) => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&');
  const r = await fetch(`${DOCS}/${docPath(path)}?${mask}&currentDocument.exists=true`, { method: 'PATCH', headers: headers(token), body: JSON.stringify({ fields: enc(data).mapValue.fields }), signal: AbortSignal.timeout(8000) });
  if (!r.ok) await fail(r);
}
export async function deleteDoc(path, token) {
  const r = await fetch(`${DOCS}/${docPath(path)}`, { method: 'DELETE', headers: headers(token), signal: AbortSignal.timeout(8000) });
  if (!r.ok && r.status !== 404) await fail(r);
}

// ---------------------------------------------------------------- quién es del equipo
const cache = new Map();                                   // token -> { who, exp }
function claims(token) { try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()); } catch { return null; } }

/** Devuelve { uid, email, name, token } si el token es de alguien del equipo; si no, null. */
export async function teamFromRequest(req) {
  const m = (req.get('authorization') || '').match(/^Bearer (.+)$/);
  if (!m) return null;
  const token = m[1];
  const hit = cache.get(token); if (hit && hit.exp > Date.now()) return hit.who;
  const c = claims(token);
  if (!c || typeof c.exp !== 'number' || c.exp * 1000 <= Date.now() || c.aud !== fbConfig.projectId) return null;
  let user;
  try {
    const r = await fetch(`${ID_ORIGIN}/v1/accounts:lookup?key=${encodeURIComponent(EMU ? 'demo' : process.env.FIREBASE_API_KEY || fbConfig.apiKey)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: token }), signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return null;
    user = (await r.json())?.users?.[0];
  } catch { return null; }
  if (!user || user.disabled) return null;
  const email = String(user.email || '').trim().toLowerCase();
  const viaGoogle = (user.providerUserInfo || []).some((p) => p?.providerId === 'google.com');
  if (!email || !(user.emailVerified === true || viaGoogle)) return null;
  let ok = email.endsWith('@' + TEAM_DOMAIN) || TEAM_EMAILS.has(email);
  if (!ok) ok = !!(await getDoc(`team/${email}`, token).catch(() => null));      // invitados: doc team/{correo}
  const who = ok ? { uid: String(user.localId), email, name: user.displayName || email, token } : null;
  if (cache.size > 500) cache.clear();
  cache.set(token, { who, exp: Math.min(c.exp * 1000, Date.now() + 5 * 60 * 1000) });
  return who;
}
