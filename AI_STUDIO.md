# Instrucciones para Google AI Studio

Este archivo es para el asistente de AI Studio (y para quien jale el proyecto ahí). Léelo antes de tocar nada.

## Tu trabajo aquí

Jalar `main` de GitHub, construir y publicar. **No desarrollas en este proyecto.** El código se escribe en GitHub;
AI Studio solo lo publica en Cloud Run.

## Al jalar el proyecto

1. Jala la rama `main` completa. Es la única fuente de la verdad.
2. Corre `npm install`.
3. Corre `npm run check`. Debe decir "Repo completo". Si dice que faltan archivos, **vuelve a jalar `main`**.
   No los recrees, no los reemplaces por otros y no cambies el código para que funcione sin ellos.
   Tampoco cambies `scripts/check.mjs` para que deje de revisarlos.
4. Corre `npm run build`. Debe terminar con `dist/ listo · ~8 MB`.
5. Arranca con `npm start` y publica.

## Lo que no se toca

- **`packs/` y `vendor/`.** Son archivos grandes a propósito (modelos 3D, el modelo de profundidad en 11 partes
  binarias `packs/ml/depth/depth.0.bin` … `depth.10.bin`, y three.js). No se borran, no se mueven, no se comprimen y no se
  copian a `dist/`. El servidor los entrega directo en `/packs` y `/vendor`.
  Si al jalar no llegan las partes del modelo de profundidad, **no es un error y no hay que arreglar nada**: el servidor
  las trae solo de la copia en la nube (variable `PACKS_CLOUD`, ya tiene su valor por defecto).
- **`AI_STUDIO.md` y `scripts/check.mjs`.** No se borran ni se reescriben.
- **`metadata.json`.** `majorCapabilities` va vacío. Esta app **no usa Gemini**: su IA es Claude, llamado desde
  `server.js`. No añadas la API de Gemini, ni `@google/genai`, ni `GEMINI_API_KEY`.
- **`app/sgx-tokens.css`** (colores, tipografías y espaciado), `firestore.rules`, `storage.rules` y
  `firebase-applet-config.json`.
- **La forma de la app.** Es un servidor Express (`server.js`) con `npm run build` y `npm start`. No la conviertas a
  Vite, React ni TypeScript, no añadas dependencias y no reorganices carpetas.
- **Llaves.** Van solo en los secretos de AI Studio / Cloud Run. Nunca en el código y nunca con prefijo `VITE_`.

## Si algo falla

- **Faltan archivos** → vuelve a jalar `main`.
- **El build falla o hay un error al arrancar** → no lo arregles aquí. Copia el mensaje de error completo y pásalo
  al equipo para corregirlo en GitHub. Un arreglo hecho en AI Studio se pierde en el próximo pull y deja a GitHub
  y a la app publicada distintos.
- **Si de todos modos cambiaste algo**, súbelo a la rama `main` (no a `sgx-claude/...` ni a otra rama) con un mensaje que diga qué
  archivo cambiaste y por qué.

## Secretos que el servidor espera

`ANTHROPIC_API_KEY`, `CLAUDE_MODEL`, `BUNNY_STREAM_KEY`, `BUNNY_LIBRARY_ID`, `BUNNY_CDN_HOST`.
Opcionales: `BUNNY_COLLECTION_ID`, `BUNNY_TOKEN_KEY`, `CLAUDE_USER_DAILY`, `SGX_TEAM_EMAILS`.

## Cómo saber que quedó bien

- `/api/claude/status` responde `live`.
- `/api/bunny/status` responde `ready: true`.
- `/packs/ml/depth/depth.0.bin` y `/vendor/three/three.module.js` responden 200.
- Abren `/`, `/ver/` y los tres formatos (Video 360, FOOH, Escena 3D).
