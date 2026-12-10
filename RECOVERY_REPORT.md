# Recuperación del proyecto GISRCorp

La copia independiente se preparó en `D:\GISRCorp\gisrcorp-recovered` en la rama local `recovery/legacy-project`. Combina la carpeta principal `gisrcorp` y los controles rescatados de `gisrcorp-backup-2026-06-02_19-10`. La base Git es `593fe2f`, la referencia local `origin/main` de `saidicabello/gisrcorp`. La preparación se hizo sin consultar el remoto, subir cambios ni publicar en Vercel.

## Archivos recuperados

| Archivos | Contenido |
| --- | --- |
| `index.html`, `src/style.css`, `src/main.js` | Portada, navegación, diseño y animaciones, paneles del generador, galería, encuestas, planes y modales. |
| `src/features/verticalCarousels.js`, `src/features/horizontalStrip.js`, `src/features/nsfwTransition.js`, `src/data/images.js` | Carruseles, transiciones y catálogo de demostración. Los colores y las etiquetas sustituyen las imágenes originales. |
| `src/features/age/` | Formulario, validación y recordatorio local de la confirmación de edad. |
| `src/features/generatorResolution.js` y sus controles en `index.html` y `src/main.js` | Presets LD, SD, HD, FHD, 2K y 4K, cálculo de dimensiones por proporción, aviso y validación de resolución, y límites históricos de pasos y lote. |
| `package.json`, `package-lock.json`, `.gitignore` | Compilación con Vite, bloqueo de dependencias y exclusiones de Git. |

La selección excluye las fotos SFW sin licencia comprobable, todas las imágenes explícitas o privadas, el logotipo rasterizado y las referencias remotas a fotos de ejemplo. La copia conserva el diseño con fondos CSS y un monograma. Se omitieron la plantilla inicial de Vite, duplicados, respaldos de archivos, dependencias instaladas, compilaciones y la configuración local que permitía todos los hosts de desarrollo. El CSS utiliza Tailwind, Font Awesome y fuentes web por CDN, como en la base original.

## Funcionalidades existentes

- Portada, carruseles verticales y horizontales, transiciones entre categorías, confirmación local de edad y vista Explorar con búsqueda de muestras y carga progresiva.
- Panel fijo y panel flotante arrastrable y redimensionable, selección de modelos de muestra, prompts, pasos, CFG, resolución, formato, compresión, semilla y lotes. Los presets históricos se integraron en el panel fijo y se conservó el control manual de dimensiones. El límite gratuito es de 102 000 píxeles, 25 pasos y lote de uno. Las otras categorías conservan los máximos históricos de 50 y 80 pasos.
- Encuesta de demostración con conteos iniciales y votos en el navegador. La interfaz recuperada prescinde del campo de correo.
- Precios mensuales y anuales, compra simulada y fórmula de coste por imagen. Los flujos se identifican como simulaciones y prescinden de datos bancarios.

## Funcionalidades pendientes

- Generación de imágenes y video, procesamiento de solicitudes, entrega de resultados y manejo de trabajos fallidos. El botón del panel fijo solo valida dimensiones y muestra el estado local.
- Autenticación, perfil y sesión de servidor, verificación por correo, créditos persistentes, cobros y suscripciones reales. La encuesta compartida sigue pendiente si se decide ofrecerla.
- Moderación y autorización de servidor, acceso privado a contenido restringido y políticas efectivas de privacidad, retención y borrado.

## Integraciones pendientes y servicios considerados

| Servicio | Evidencia y situación |
| --- | --- |
| RunPod | Sin cliente, endpoint configurado ni seguimiento de trabajos en la copia. |
| ComfyUI | Sin conexión de API ni workflows exportados recuperables. |
| Hugging Face | Sin cliente, repositorios enlazados ni API de inferencia en el código local. |
| Vercel | La nota histórica del 28 de mayo de 2026 indicaba dominio propio y despliegue automático desde GitHub. El estado actual y la revisión publicada quedan sin verificar. La rama no incluye configuración ni funciones de Vercel. |
| Supabase | La nota histórica registraba una cuenta y contemplaba autenticación y base de datos. La integración queda pendiente. |
| Resend | La nota histórica registraba una cuenta y contemplaba correo de verificación. La integración queda pendiente. |
| PayPal | Aparece como referencia visual en la maqueta. El flujo de planes y créditos sigue siendo una simulación local. |

## Diferencias respecto a GitHub

La comparación usa la referencia local `origin/main` en `593fe2f`. La rama recuperada reemplaza la página inicial por la aplicación local más completa, añade módulos de carruseles y edad, reintegra los controles históricos del generador y elimina del árbol de la rama los recursos de plantilla sin uso. El commit base permanece en el historial común. La referencia `main` del repositorio original no se editó.

## Seguridad y privacidad

- El sitio original servía las imágenes restringidas desde una ruta pública. La rama recuperada excluye esas imágenes y sus URLs. Las transiciones siguen pasando por el formulario de edad y muestran fondos abstractos de prueba. La confirmación de 24 horas es local y puede manipularse desde el navegador. Cualquier almacenamiento restringido futuro requiere autorización de servidor y medios privados.
- Los límites del generador y los bloqueos de planes se aplican en el cliente. Un servicio real requiere validación y autorización independientes antes de aceptar prompts, ejecutar trabajos o cobrar.
- El formulario de edad guarda únicamente una marca de tiempo de confirmación. La encuesta guarda conteos y no solicita identificadores. Se retiraron identificadores de testimonios sin procedencia verificada, el número de tarjeta de ejemplo y las llamadas a fotos de terceros.
- La hoja de estilos y el HTML aún dependen de recursos de CDN y scripts en línea del sitio original. La dependencia de terceros y su compatibilidad con una política de seguridad de contenido quedan pendientes de revisión para producción.
- El escaneo por patrones de los archivos preparados para Git y la revisión de nombres de archivo no detectaron posibles secretos. Se comprobaron claves privadas, tokens, credenciales incrustadas, archivos de entorno y recursos gráficos. Se utilizaron reglas de exclusión para reducir incorporaciones accidentales.

## Verificación

Compilación local con Vite en un directorio temporal mediante las dependencias ya instaladas. Comprobación de sintaxis de JavaScript y de las 126 combinaciones de categoría, calidad y relación de aspecto, incluidos casos límite y entradas inválidas. La revisión no incluyó una prueba visual en navegador ni llamadas a proveedores.
