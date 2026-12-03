# CLAUDE.md · SGX Studio

- Con el equipo, en español. Actualizaciones cortas.
- Marca: "Spatialgineers Summit" (nunca "SGX Summit"); nada de lenguaje de pilotos, aviación ni espacio. Se nombra a los dos fundadores: Danelson Maldonado González y Ricardo A. Hernández Díaz.
- Diseño: SGX Design System (radio 0, cortes de 45°, amarillo solo para acción, cian para telemetría). Colores retirados: #B87333, #00FFFF, #FFAA00.
- Ningún ID de modelo de IA en el código, los commits ni los documentos. El modelo va en `functions/.env.sgx-content-hub` (ignorado por git).
- Llaves: nunca en el código ni en el chat. Solo `firebase functions:secrets:set`.
- Los módulos (360, FOOH, Content) no se editan aquí: se arreglan en su repo y se vuelve a correr `tools/build.py`.
- El Player no se toca.
- Antes de publicar, borrar o gastar, pregunta.
