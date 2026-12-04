# SGX Studio

Un solo sistema y un solo repo: **SGX360 Studio + FOOH Lab + Content Studio + el visor del cliente (VisGen)**, con Claude adentro.
Lo que el equipo termina se sube a **Bunny Stream** y el cliente lo ve por un link del mismo sitio. El Player es otro producto y no se toca desde aquí.

Fundadores: Danelson Maldonado González y Ricardo A. Hernández Díaz.

## Qué hay en el repo

| Carpeta | Qué es |
|---|---|
| `app/` | El Studio del equipo: entrada con Google, proyectos, los tres formatos y Entregas. `app/sgx-tokens.css` tiene los colores, cortes y tipografías de todo el sistema |
| `modules/sgx360/` | Formato Video 360 (código fuente) |
| `modules/fooh/` | Formato FOOH |
| `modules/content/` | Formato Escena 3D (código fuente) |
| `visor/` | VisGen, el visor del cliente: `/ver/?s=ID` |
| `packs/` | La biblioteca común: modelos 3D de marca (`sgx/`) y el modelo de profundidad de FOOH (`ml/depth/`). El servidor la entrega en `/packs`; no se copia a `dist/`. Hay una copia en Firebase Hosting (`firebase deploy --only hosting`): si a lo publicado le falta un archivo, el servidor lo trae de ahí (`PACKS_CLOUD`) |
| `vendor/` | El motor común: three.js r170, Draco, los muxers y TF.js. El servidor lo entrega en `/vendor`; ningún formato baja su motor de un CDN |
| `server.js`, `server/` | El servidor: Claude, Bunny, links del cliente. `server/manual/` tiene lo que Claude sabe de cada formato |
| `scripts/build.mjs` | Arma `dist/` (unos 9 MB; falla si pasa de 20 MB) |
| `firestore.rules`, `storage.rules` | Quién lee y escribe |

## Cómo se conecta todo

```
Equipo ─▶ /            Proyecto: 360 · FOOH · Escena 3D ─exporta─▶ Entregas ──TUS firmado──▶ Bunny Stream (HLS)
                              │ Claude: /api/claude                 │ "Publicar para cliente"
Cliente ─▶ /ver/?s=ID  VisGen ◀── /api/share ◀── link (Firestore) ◀─┘
```

- Tiene la misma forma que la app del Summit (`summitxr`): un servidor Express que Google AI Studio publica en Cloud Run.
- **Un proyecto es dueño de todo.** Se abre un proyecto y dentro están sus piezas. Cada formato guarda en `projects/{id}/work/{formato}` y sus archivos en Storage; lo que es del equipo y no de un proyecto (kits de cliente, presets) queda en `apps/{formato}`.
- **Biblioteca del proyecto** (`projects/{id}/library`): lo que un formato exporta, o un archivo añadido a mano, se lleva a otro formato con un botón. Un video exportado ofrece subirse a Bunny como entrega del proyecto abierto.
- Los tres formatos hablan con el Studio por `window.claude.use(...)` (`app/runtime.js`): datos en Firestore, archivos en Storage y Claude por el servidor, que le suma el manual del formato y el nombre del proyecto y del cliente.
- Un solo motor (`vendor/`), una sola biblioteca 3D (`packs/`) y un solo diseño (`app/sgx-tokens.css`) para los tres.
- Las llaves de Claude y de Bunny viven solo en el servidor. El navegador sube a Bunny con una firma de 24 horas.
- El servidor no tiene permisos propios en Firestore: lee y escribe con la sesión de la persona, así que mandan las reglas.
- El cliente no entra a Firestore: el visor pide `/api/share`.

## Correr

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Abre `http://localhost:3000`. Para probar sin gastar en Claude: `CLAUDE_MOCK=1 npm start` (no funciona en producción).

Pruebas:

```bash
npm test
```

Para probar guardar, abrir y las reglas sin tocar los datos reales, con los emuladores de Firebase (Auth 9099, Firestore 8080, Storage 9199) corriendo:

```bash
SGX_EMULATORS=1 CLAUDE_MOCK=1 npm start
```

En ese modo el Studio usa el proyecto local `demo-sgx` y se entra desde la consola del navegador con `__sgxDevSignIn('nombre@spatialgineers.com', 'Nombre')`. No funciona en producción.

## Publicar desde AI Studio

Los pasos y lo que AI Studio no debe tocar están en [`AI_STUDIO.md`](AI_STUDIO.md). Después de jalar: `npm run check` dice si el repo llegó completo.

## Configurar

Variables del servidor (Cloud Run → Variables & Secrets). La lista completa está en `.env.example`. Nunca en el repo ni en el chat.

| Variable | Qué es |
|---|---|
| `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` | Claude para los estudios |
| `BUNNY_STREAM_KEY`, `BUNNY_LIBRARY_ID`, `BUNNY_CDN_HOST` | La librería de Bunny Stream |

Para saber si quedaron bien: `/api/claude/status` debe decir `live` y `/api/bunny/status` debe decir `ready: true`.

- `firebase-applet-config.json` dice qué proyecto de Firebase usa la app.
- Las reglas (`firestore.rules`, `storage.rules`) se publican en la consola de Firebase cuando cambian.
- En Bunny: encoding premium para 1440p y 2160p, y CORS activo en el pull zone.
- Equipo: cualquier correo `@spatialgineers.com` entra solo. Otros: `SGX_TEAM_EMAILS` o un documento en `team/{correo}`.

**Peso:** AI Studio no publica apps de más de 250 MB. Hoy son unos 83 MB con dependencias. Nada pesado entra a `dist/` ni se guarda dos veces.

Lo que falta por decidir está en `docs/PREGUNTAS_MCP.md`.
