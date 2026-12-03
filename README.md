# SGX Studio

Un solo sistema y un solo repo: **SGX360 Studio + FOOH Lab + Content Studio + el visor del cliente (VisGen)**, con Claude adentro.
Lo que el equipo termina se sube a **Bunny Stream** y el cliente lo ve por un link del mismo sitio. El Player es otro producto y no se toca desde aquí.

Fundadores: Danelson Maldonado González y Ricardo A. Hernández Díaz.

## Qué hay en el repo

| Carpeta | Qué es |
|---|---|
| `app/` | El Studio del equipo: entrada con Google, proyectos, los tres estudios y Entregas |
| `modules/sgx360/` | SGX360 Studio (código fuente) |
| `modules/fooh/` | FOOH Lab |
| `modules/content/` | Content Studio (código fuente) |
| `visor/` | VisGen, el visor del cliente: `/ver/?s=ID` |
| `packs/` | La biblioteca común: modelos 3D de marca (`sgx/`) y el modelo de profundidad de FOOH (`ml/depth/`). El servidor la entrega en `/packs`; no se copia a `dist/` |
| `server.js`, `server/` | El servidor: Claude, Bunny, links del cliente |
| `scripts/build.mjs` | Arma `dist/` (unos 9 MB; falla si pasa de 20 MB) |
| `firestore.rules`, `storage.rules` | Quién lee y escribe |

## Cómo se conecta todo

```
Equipo ─▶ /            Studio: 360 · FOOH · Content ──exporta──▶ Entregas ──TUS firmado──▶ Bunny Stream (HLS)
                              │ Claude: /api/claude                 │ "Publicar para cliente"
Cliente ─▶ /ver/?s=ID  VisGen ◀── /api/share ◀── link (Firestore) ◀─┘
```

- Tiene la misma forma que la app del Summit (`summitxr`): un servidor Express que Google AI Studio publica en Cloud Run.
- Los tres estudios hablan con el Studio por `window.claude.use(...)` (`app/runtime.js`): datos en Firestore, archivos en Storage, Claude por el servidor, y cada video exportado ofrece "Subir a Bunny".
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

**Peso:** AI Studio no publica apps de más de 250 MB. Hoy son unos 101 MB con dependencias. Nada pesado entra a `dist/` ni se guarda dos veces.

Lo que falta por decidir está en `docs/PREGUNTAS_MCP.md`.
