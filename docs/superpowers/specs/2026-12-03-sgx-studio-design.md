# SGX Studio · diseño (3 dic 2026)

> **Actualización (3 dic, tarde): un solo sistema.** Danelson pidió un solo repo con todo conectado y con la forma de las
> apps de AI Studio (como `summitxr`). Cambió esto: el visor vive en `visor/` y sale en `/ver/?s=ID`; el código de los tres
> estudios vive en `modules/`; las Cloud Functions y Firebase Hosting se reemplazaron por un servidor Express (`server.js`)
> sin Admin SDK; el link del cliente guarda una copia de los videos. Lo de abajo queda como historia donde diga otra cosa.
> El estado vigente está en `README.md`.


## Por qué
Spatialgineers tiene cuatro herramientas de creación sueltas (SGX360 Studio, FOOH Lab, SGX Content Studio y el
pipeline de render) y un visor para clientes (VisGen). El equipo quiere **un solo lugar para crear** sin importar el
formato, y que lo terminado llegue al cliente por **un link** que reproduzca el video desde Bunny.

## Tres productos
| Producto | Público | Repo | Dónde vive |
|---|---|---|---|
| **SGX Studio** (360 + FOOH + Content) | Equipo | `sgx360studio` | Firebase Hosting `sgx-content-hub.web.app` |
| **VisGen** (visor) | Clientes | `sgx360visgen` | Firebase Hosting `sgx-visgen.web.app` |
| **Player** (Quest / `xp_player.js`) | Clientes en visor | `sgx360studioapp` | **No se toca** |

## Flujo
1. El equipo crea en un módulo del Studio (360, FOOH o Content) o trae el MP4 final del Render Node.
2. Al exportar, el Studio ofrece **Subir a Bunny**: el navegador sube por TUS directo a Bunny Stream
   (la llave nunca sale del servidor: la Cloud Function firma la subida).
3. Bunny codifica (premium: hasta 2160p, entrada máxima 3840×2160; el 360 sale en 4K 30 fps).
4. **Publicar para cliente** crea un `share` y da el link `sgx-visgen.web.app/?s=<id>`.
5. VisGen pide `/api/share?id=` y reproduce el `playlist.m3u8` de Bunny con hls.js (Safari/Quest: nativo).

## Cómo se unen los módulos (decisión clave)
Los tres módulos ya hablan con su anfitrión por la misma interfaz que tienen en claude.ai:
`window.claude.use('db' | 'user' | 'assets' | 'sample' | 'downloads')`. El Studio implementa esa interfaz sobre Firebase
(`app/runtime.js`), así que **los módulos entran sin cambiar su código**:

| Capacidad | En SGX Studio |
|---|---|
| `db` | Firestore, bajo `apps/<módulo>/…` |
| `user` | Firebase Auth (Google, dominio `@spatialgineers.com` o lista `team`) |
| `assets` | Firebase Storage `blobs/<id>`, servido en `/_blob/<id>` (función `blob`) |
| `sample` | Claude por la función `claude` (llave en Secret Manager; el 360 lleva su `MANUAL_IA.md` como system) |
| `downloads` | Descarga normal + diálogo **Subir a Bunny** si es video |

Cada módulo corre en un iframe del mismo origen (`/modules/<id>/`); el shell los mantiene vivos al cambiar de pestaña.

## Datos (Firestore)
- `projects/{id}`: nombre, cliente, creado por, fechas.
- `assets/{id}`: entrega en Bunny: `projectId`, `title`, `projection` (`360` · `360tb` · `flat`), `module`,
  `status` (`uploading` · `processing` · `ready` · `error`), `bunny{videoId, status, encodeProgress, hls, thumb, width, height, length}`.
- `shares/{id}`: `projectId`, `title`, `note`, `assetIds`, `active`, `views`. Solo el servidor lo lee para el cliente.
- `team/{email}`: personas fuera del dominio con acceso.
- `apps/{módulo}/…`: lo que cada módulo guarda con `db`.
- `ai_usage/{id}`: cada llamada a Claude (tokens, módulo, persona).

## Funciones (us-central1)
`claude` (HTTP, `/api/claude`), `bunnyCreateVideo`, `bunnyRefresh`, `bunnyDelete`, `publishShare`, `setShareActive`
(callables), `bunnyWebhook` (`/api/bunny-webhook`), `share` (`/api/share`, público), `blob` (`/_blob/**`).

Configuración: secretos `ANTHROPIC_API_KEY`, `BUNNY_STREAM_KEY`, opcional `BUNNY_TOKEN_KEY`; parámetros
`BUNNY_LIBRARY_ID`, `BUNNY_CDN_HOST`, `CLAUDE_MODEL`, `VISGEN_URL` en `functions/.env`.

## Alcance
- Sí: shell con login, proyectos, módulos, entregas, publicar a cliente; VisGen con `?s=`; Claude en los tres módulos.
- No: reescribir los módulos, cambiar el Player, mover el render pesado (sigue en el Render Node).
- Anti-meta: que el cliente vea herramientas internas, o que una llave llegue al navegador.

## Approaches considerados
- **Hub + módulos intactos + VisGen aparte (elegido):** rápido, no rompe lo que produce hoy.
- Reescribir todo en una app React: semanas de trabajo y riesgo sobre más de 4.500 líneas probadas.
- Página de enlaces: no hay proyecto compartido ni publicación al cliente.
- Bunny Storage con HLS propio para 360 > 4K: descartado; el 360 web sale en 4K 30 fps y Bunny Stream lo cubre.
