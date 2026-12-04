# Preguntas para llenar en el MCP · SGX Studio

Lo que no está en el MCP ni en los repos y hace falta para terminar SGX Studio. Contesta debajo de cada una; con las
respuestas se escribe el documento `sgx_studio` del MCP.

Leyenda: **[bloquea]** sin esto no se puede publicar o probar de verdad · **[decide]** cambia cómo se construye · **[dato]** solo falta el dato.

## 1. AI Studio

1. **[bloquea]** ¿Cómo entra el código de GitHub a AI Studio? En `summitxr` solo dice "el usuario publica desde AI Studio" y que los cambios de AI Studio no vuelven a GitHub. ¿Importas el repo, pegas un zip, o AI Studio lo lee directo?
   - R: **Pull desde GitHub a AI Studio** (Danelson, 3 dic). `main` es lo que AI Studio jala.
2. **[bloquea]** ¿AI Studio tiene un límite de tamaño? El repo pesa unos 130 MB (los modelos de personas y de profundidad son 120 MB) y `dist/` 193 MB. Si hay límite, esos modelos se mudan al CDN de Bunny.
   - R: **Sí hay límite: 250 MB** (AI Studio no dejó publicar, 3 dic). Se quitó el modelo de personas y los modelos ya no se copian a `dist/`. La app bajó de 343 MB a 101 MB.

### Nota de la pregunta 2: qué modelos quedan

| Modelo | Peso | Quién lo usa | Dónde vive |
|---|---|---|---|
| Profundidad (Depth Anything V2 Small) | 66 MB | FOOH: "Calle en 3D y luz" | `packs/ml/depth` |
| Modelos 3D de marca (GLB) | 2 MB | 360 y FOOH | `packs/sgx` |
| Modelos de muestra del Content Studio | 3 MB | Content | `modules/content/assets` |

- Se quitó **Personas (YOLOX + EfficientSAM, 56 MB)**: ya no existen "Detectar gente" ni "Recortar objeto" en el 360, ni "Detectar gente" en FOOH. Los recortes que un proyecto ya traía guardados se siguen viendo.
- Si hiciera falta bajar más, el modelo de profundidad se muda a `cdn.spatialgineers.com` y la app queda en unos 36 MB.

3. **[decide]** ¿SGX Studio va en una app nueva de AI Studio, o dentro de la app del Summit (`summitxr`)?
   - R:
4. **[decide]** ¿Qué proyecto de Firebase usa? Opciones: el que AI Studio crea solo para cada app (como el del Summit), o `sgx-content-hub`, que se creó hoy. El archivo `firebase-applet-config.json` apunta ahora a `sgx-content-hub`.
   - R:
5. **[dato]** Cuando AI Studio crea el proyecto, ¿activa también Storage, o solo Firestore y Auth? Los estudios guardan archivos en Storage.
   - R:
6. **[dato]** ¿El dominio final? (ej. `studio.spatialgineers.com`). El link del cliente sale de ahí: `https://DOMINIO/ver/?s=ID`.
   - R:

## 2. Claude

7. **[bloquea]** ¿Se usa la misma llave y el mismo workspace de Anthropic del Highbot, o uno aparte para el Studio? (Recomendado: aparte, con su propio límite mensual.)
   - R: **La del Highbot** (Danelson, 3 dic): la misma `ANTHROPIC_API_KEY` y su workspace. El gasto del Studio cuenta contra el límite mensual del Highbot.
8. **[dato]** ¿Límite de gasto mensual para el Studio? El Render Node usa US$200 al mes.
   - R:
9. **[decide]** El 360 trae su manual para Claude (`MANUAL_IA.md`). ¿FOOH y Content deben tener el suyo? ¿Quién lo escribe?
   - R:
10. **[decide]** El código del 360 trae un ID de modelo escrito (`modules/sgx360/js/editor.js`, lo usa con el Render Node). La regla dice que no va ninguno en el código. ¿Se saca a la configuración del Nodo?
    - R:

## 3. Bunny

11. **[bloquea]** Library ID y CDN host de la librería de Bunny Stream para entregas. ¿Ya existe una, o se crea una nueva solo para clientes?
    - R: **Todavía no está lista** (Danelson, 3 dic): hay que preparar la librería. Hasta entonces Entregas avisa "Bunny no está configurado" y lo demás funciona.
12. **[bloquea]** ¿La librería tiene encoding premium? Sin él Bunny solo saca hasta 1080p y el 360 en 4K se ve borroso.
    - R: Pendiente: se decide al preparar la librería.
13. **[decide]** ¿Los links del cliente llevan token del CDN (el video solo abre desde el visor) o quedan abiertos para quien tenga el enlace?
    - R:
14. **[decide]** ¿Una colección de Bunny por cliente, por proyecto, o todo junto?
    - R:
15. **[dato]** El estándar del Player dice 5.7K para Quest. Para el visor web dijiste 4K a 30 fps. ¿El equipo exporta dos archivos (5.7K para el Player y 4K para Bunny) o uno solo?
    - R:

## 4. Equipo y clientes

16. **[dato]** ¿Quién entra al Studio además de los correos `@spatialgineers.com`? ¿Entran Initiates del Guild? ¿Con qué permisos?
    - R:
17. **[decide]** ¿El cliente solo mira, o también comenta y aprueba desde el visor? El MSA habla de 2 rondas de revisión y Sign-Off: ¿el visor debe registrar eso?
    - R:
18. **[decide]** ¿El link del cliente vence? ¿Lleva contraseña? ¿Se cuentan las vistas? (Hoy: no vence, sin contraseña, sin conteo.)
    - R:
19. **[decide]** ¿El visor lleva la marca del cliente (logo, color), o siempre la de Spatialgineers?
    - R:
20. **[dato]** ¿Qué es un "proyecto" en el Studio: lo mismo que un SOW? ¿Lleva número de SOW, Tier y pilar?
    - R:

## 5. Los estudios

21. **[decide]** Hoy los tres estudios comparten sesión, proyectos, Claude y entregas, pero cada uno guarda su trabajo por separado. ¿Qué tiene que pasar de uno a otro? Ej.: un objeto del Content Studio que entra a una toma de FOOH, o un video de FOOH que entra al 360.
    - R (4 dic 2026, hecho en el código): ya no guardan por separado. El proyecto es dueño del trabajo de los tres formatos y tiene una biblioteca: lo que un formato exporta (video, imagen, modelo .glb, audio) se lleva a otro con un botón. Falta decidir si algo debe pasar solo, sin botón.
22. **[decide]** El 360 hace el render final en la PC de producción con el Render Node. Desde la app en la nube no se llega a esa PC. ¿El render sigue saliendo de SGX360 Desktop y el Studio web queda para armar, revisar y entregar?
    - R:
23. **[dato]** ¿De dónde sale la versión vigente del FOOH Lab? Aquí se copió la página del artifact. ¿Hay código fuente en otro lado?
    - R:
24. **[decide]** ¿Los repos viejos (`sgx360studioapp`, `sgxcontentstudio`, `sgx360visgen`) se archivan? El de VisGen quedó hoy con una versión que ya no hace falta.
    - R:
25. **[decide]** El 360 usa Space Grotesk por dentro (también es gratis de Google). ¿Se cambia a Chakra Petch y Exo 2 como el resto?
    - R (4 dic 2026, hecho): sí. La interfaz del 360 y de FOOH usa Orbitron, Chakra Petch, Exo 2 y Share Tech Mono, desde un solo archivo (`app/sgx-tokens.css`). Los textos que el 360 pinta dentro del video conservan sus fuentes de estilo.

## 6. MCP

26. **[dato]** ¿SGX Studio entra al MCP público (`summit.spatialgineers.com/mcp`) como skill, o solo al MCP local como conocimiento interno?
    - R:
27. **[dato]** Las reglas (`REGLAS_SGX_IA.md` v1.1) todavía dicen Space Grotesk y Roboto Mono; el design system dice Orbitron, Chakra Petch, Exo 2 y Share Tech Mono. ¿Se corrigen las reglas?
    - R:
