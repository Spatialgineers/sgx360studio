# SGX Studio

El estudio del equipo de Spatialgineers: **SGX360 Studio + FOOH Lab + Content Studio** en una sola app, con Claude adentro.
Lo que se termina se sube a **Bunny Stream** y le llega al cliente por un link de **VisGen** (repo `sgx360visgen`).
El Player es otro producto y no se toca desde aquí.

Fundadores: Danelson Maldonado González y Ricardo A. Hernández Díaz.

## Cómo funciona

```
SGX Studio (sgx-content-hub.web.app)  ──TUS firmado──▶  Bunny Stream (4K 30 fps, HLS)
   ├─ 360 · FOOH · Content (iframes)                         │
   └─ Entregas: subir, publicar link                         ▼
Firebase: Auth · Firestore · Storage · Functions   ──/api/share──▶  VisGen (sgx-visgen.web.app/?s=ID)
```

- Los tres estudios no se editan: `tools/build.py` les inyecta `/runtime.js`, que les da `window.claude.use(...)` servido por Firebase
  (db → Firestore `apps/{módulo}`, assets → Storage, sample → `/api/claude`, downloads → descarga + "Subir a Bunny").
- Las llaves de Bunny y de Claude viven solo en Secret Manager. El navegador sube con una firma TUS de 24 h.
- El cliente nunca toca Firestore: VisGen lee la función pública `share`.

Diseño completo: `docs/superpowers/specs/2026-12-03-sgx-studio-design.md`.

## Armar

Clona `sgx360studioapp` y `sgxcontentstudio` al lado de este repo y corre:

```bash
python3 tools/build.py
```

Sale `dist/` (no se sube al repo).

## Pruebas

```bash
cd functions && npm install && npm test
```

## Configurar (una sola vez)

1. Plan **Blaze** en el proyecto `sgx-content-hub` (Functions y Storage lo necesitan).
2. Secretos (se escriben en la terminal, nunca en el chat ni en archivos):
   ```bash
   npx firebase-tools functions:secrets:set ANTHROPIC_API_KEY
   npx firebase-tools functions:secrets:set BUNNY_STREAM_KEY
   npx firebase-tools functions:secrets:set BUNNY_TOKEN_KEY   # escribe off si no usas token del CDN
   ```
3. `functions/.env`: `BUNNY_LIBRARY_ID`, `BUNNY_CDN_HOST` (vz-xxxx.b-cdn.net), `BUNNY_COLLECTION_ID` (opcional).
4. `functions/.env.sgx-content-hub` (ignorado por git): `CLAUDE_MODEL=` con el modelo que use el equipo.
5. En Bunny: encoding premium (para 1440p/2160p), webhook `https://sgx-content-hub.web.app/api/bunny-webhook`, CORS activo en el pull zone.
6. Equipo: cualquier correo verificado `@spatialgineers.com`, o un doc en `team/{correo}`.

## Desplegar

```bash
npx firebase-tools deploy --only firestore,storage,functions,hosting
```
