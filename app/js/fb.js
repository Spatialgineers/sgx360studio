// Firebase del Studio: una sola instancia en el shell; los módulos la usan a través de caps.js.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, connectAuthEmulator, signInWithCredential,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator,
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, query, where, orderBy, onSnapshot, limit,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { getStorage, ref, uploadBytesResumable, getDownloadURL, deleteObject, connectStorageEmulator } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js';

// Configuración pública de la app web (no es secreta: la seguridad la ponen las reglas y el servidor).
// Sale de firebase-applet-config.json, el mismo archivo que usa una app de AI Studio.
export const config = await (await fetch('/firebase-applet-config.json')).json();
const dbId = config.firestoreDatabaseId && config.firestoreDatabaseId !== '(default)' ? config.firestoreDatabaseId : undefined;

export const app = initializeApp(config);
export const auth = getAuth(app);
export const fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }, dbId);
export const storage = getStorage(app);
// Desarrollo (servidor con SGX_EMULATORS=1): emuladores locales y un proyecto de mentira. Nunca pasa en producción.
if (config.emulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(fs, '127.0.0.1', 8080);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
  window.__sgxDevSignIn = (email, name) => signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, name: name || 'Prueba' })));
}
/** Llama al servidor del Studio con la sesión del equipo. */
export async function api(method, path, body) {
  const token = await auth.currentUser?.getIdToken();
  const r = await fetch(path, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Error ${r.status}`), { code: j.code });
  return j;
}

export function signIn() {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, p);
}
export { signOut, onAuthStateChanged, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, query, where, orderBy, onSnapshot, limit, ref, uploadBytesResumable, getDownloadURL, deleteObject };
