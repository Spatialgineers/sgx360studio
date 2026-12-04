# CLAUDE.md · SGX Studio

- Con el equipo, en español. Actualizaciones cortas y frecuentes.
- **Un solo repo.** El Studio (`app/`), los tres estudios (`modules/`), la biblioteca común (`packs/`), el visor del cliente (`visor/`) y el servidor (`server.js`, `server/`) viven aquí. No se crean repos aparte para piezas de este sistema. El Player no se toca.
- **Un solo sistema.** El proyecto es dueño del trabajo: cada formato guarda en `projects/{id}/work/{formato}` y comparte la biblioteca del proyecto. Hay un motor (`vendor/`, sin CDN), una biblioteca 3D (`packs/`) y un diseño (`app/sgx-tokens.css`). No se le da a un formato su propia copia de nada de eso.
- **Peso:** AI Studio no publica más de 250 MB. Los modelos viven una sola vez en `packs/` y el servidor los entrega en `/packs`; nunca se copian a `dist/`. Antes de añadir un archivo de más de 5 MB, pregunta.
- **Pipeline:** sigue el skill `sgx-aistudio-pipeline` (Claude → GitHub `main` → AI Studio → Cloud Run). Subir no es publicar.
- **AI Studio:** sus instrucciones viven en `AI_STUDIO.md` (jalar `main`, `npm run check`, no tocar `packs/` ni `vendor/`, sin Gemini). Si cambia el pipeline, se actualiza ese archivo.
- **Forma de AI Studio**, igual que `summitxr`: servidor Express en Cloud Run, `npm run build` y `npm start`. Lo que AI Studio cambie no llega a GitHub: hay que pasarlo al repo a mano.
- **El servidor no usa Admin SDK.** Verifica el ID token y habla con Firestore por REST con el token de la persona. Si una ruta necesita leer o escribir algo, la regla tiene que permitirlo.
- Marca: "Spatialgineers Summit" (nunca "SGX Summit"); nada de lenguaje de pilotos, aviación ni espacio. Se nombra a los dos fundadores: Danelson Maldonado González y Ricardo A. Hernández Díaz.
- Diseño: SGX Design System (radio 0, cortes de 45°, amarillo solo para acción, cian para telemetría). Tipografías gratis de Google Fonts: Orbitron, Chakra Petch, Exo 2 y Share Tech Mono. Colores retirados: #B87333, #00FFFF, #FFAA00.
- Ningún ID de modelo de IA en el código, los commits ni los documentos. El modelo va en la variable `CLAUDE_MODEL` del servidor.
- Llaves: solo en las variables del servidor. Nunca en el código, nunca con prefijo `VITE_`, nunca en el chat.
- Antes de dar algo por hecho: `npm run build`, `npm test` y abrir `/`, `/ver/` y los tres estudios. Guardar y abrir se prueba con los emuladores (`SGX_EMULATORS=1`), nunca con datos de prueba en el Firestore real.
- Antes de publicar, borrar o gastar, pregunta.
