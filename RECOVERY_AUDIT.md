# Auditoría de la base recuperada

## Revisión de Git

Se descargó `refs/heads/recovery/legacy-project` del remoto `saidicabello/gisrcorp`. `59682283ab6bbf913cf39c2c25efe37d4a52d8a9` es el extremo de la rama recuperada y contiene `aa3dbb78ffcadbd44269ce8ec1a96a7695da3551` en su historial. La nueva rama local `development/gisrcorp` partió del primer hash completo. La referencia remota `main` se observó en `593fe2f30afb863dedf1b693c8fff0b5ba07cd11`. Se conservó el [informe original](RECOVERY_REPORT.md).

## Inventario de los 16 archivos

| Archivos | Papel y decisión |
| --- | --- |
| `index.html`, `src/main.js`, `src/style.css` | Portada, navegación, generador fijo y flotante, exploración, encuesta, precios y animaciones. Son demostraciones del navegador. Se conserva la portada y se incorpora un estudio con lógica de servidor propia. |
| `src/data/images.js`, `src/features/horizontalStrip.js`, `src/features/verticalCarousels.js`, `src/features/nsfwTransition.js` | Catálogo de muestras abstractas por tono, carruseles y orquestación de transiciones. El catálogo no contiene medios de clientes. |
| `src/features/age/AgeGateModal.js`, `src/features/age/ageGateValidation.js`, `src/features/age/ageVerification.js` | Formulario de edad, cálculo y registro local de 24 horas. Se usa en la demostración histórica y carece de verificación de identidad o autorización de servidor. |
| `src/features/generatorResolution.js` | Dimensiones de imagen a partir de proporciones y límites de píxeles, seis presets y límites de pasos. El video aplica cinco dimensiones y una duración admitida de forma independiente en el servidor. |
| `package.json`, `package-lock.json`, `.gitignore` | Scripts Vite, dependencias fijadas y exclusión de compilación, configuraciones locales, modelos y salidas. |
| `vercel.json` | El commit `5968228` excluye específicamente la rama de recuperación del despliegue Git. El informe original describe el estado previo a ese commit. |
| `RECOVERY_REPORT.md` | Origen histórico, funcionalidad recuperada, exclusión de recursos, pruebas y trabajo pendiente. |

## Verificaciones de la revisión exacta

En una extracción de Git de `5968228`, Vite 8.0.14 generó la compilación, la sintaxis JavaScript pasó y se comprobaron las 126 combinaciones de categoría, calidad y proporción y cinco casos de límites o entradas inválidas.

En Chromium, los cuatro carruseles crearon 12 nodos cada uno y la página no lanzó excepciones JavaScript en anchos de 1440, 768 y 390 píxeles. Tailwind, Font Awesome y Google Fonts fallaron con `ERR_TUNNEL_CONNECTION_FAILED`. Sin esos recursos, el ancho de desplazamiento fue de 1653, 1086 y 1086 píxeles, respectivamente. Hace falta verificar visualmente la portada con sus dependencias disponibles y resolver su degradación sin CDN.

La portada histórica incluye el mensaje «Sin Censura» y un control de perfil sin cuenta de servidor. La separación del estudio permite presentar el modo simulado y sus límites mediante controles propios. La validación de edad histórica y los planes de demostración no deben utilizarse como controles de seguridad ni como oferta comercial.

[Rama de recuperación en GitHub](https://github.com/saidicabello/gisrcorp/tree/recovery/legacy-project)
