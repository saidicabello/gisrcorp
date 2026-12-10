# Rendimiento de la portada y el estudio

## Revisiones y entorno

La auditoría de código toma `df0caf84c6d5f305ab70085c07aab56eb78ebf7b` como línea base de desarrollo y `c9687d180019e6b8aed1654db14458d7f1038bec` como referencia histórica de geometría y animación. Ambas revisiones comparten `5968228` como antepasado. La comparación cuantitativa se ejecutó en la portada `/`, servida desde la compilación de Vite con Node.js. El estudio `/studio/` forma parte de la revisión de código y la regresión funcional.

Chromium 156.0.8078.79 se ejecutó sin interfaz gráfica con ANGLE y SwiftShader por software. El entorno tenía una cuota de CPU equivalente a dos núcleos y carecía de `/dev/dri`. El perfil móvil emula un viewport de 390 × 844 px, densidad 2 y entrada táctil. El de escritorio usa 1440 × 900 px y densidad 1. Quedan por medir en equipos físicos la aceleración gráfica, la latencia táctil, la batería y la red móvil.

## Mediciones antes y después

Se tomó una muestra por escena y perfil en cada versión, con el nivel gráfico Medio en la versión optimizada. Las capturas corresponden al sistema de animación y al empaquetado integrados en `dc934b1`. Los últimos ajustes de arrastre, transiciones y accesibilidad se verificaron por separado. Para cada muestra, el navegador creó un contexto nuevo, cargó las fuentes locales, colocó la escena y esperó 1,2 s. Después registró cuatro segundos de callbacks `requestAnimationFrame` (rAF) y contadores de Chromium. La traza de pintura y rasterización se capturó en una ventana separada de 1,6 s. El p95 es el intervalo dentro del cual cayó el 95 % de los callbacks. La tasa de callbacks mide la cadencia de ejecución observada en el navegador.

| Perfil y escena en reposo | rAF/s base → candidata | p95 del intervalo en ms base → candidata | Animaciones activas base → candidata |
| --- | ---: | ---: | ---: |
| Móvil · inicio | 2,55 → 60,00 | 416,7 → 16,7 | 135 → 0 |
| Móvil · franja | 2,10 → 60,00 | 1033,2 → 16,7 | 142 → 4 |
| Móvil · generador | 1,96 → 60,00 | 1150,0 → 16,7 | 171 → 3 |
| Escritorio · inicio | 2,25 → 60,00 | 533,2 → 16,8 | 146 → 4 |
| Escritorio · franja | 2,04 → 60,00 | 850,0 → 16,7 | 138 → 4 |
| Escritorio · generador | 2,23 → 60,00 | 850,0 → 16,8 | 162 → 0 |

- **CPU.** En las seis ventanas, el proceso de renderizado pasó de 2,07–2,84 s a 0,08–0,25 s de CPU. El proceso que Chromium identifica como `gpu` pasó de 4,36–4,64 s a 0,03–0,89 s de CPU. En este entorno ese proceso usa SwiftShader.
- **Pintura y geometría.** Las trazas de base registraron entre 40 y 73 eventos `Paint` y entre 402 y 614 `RasterTask` por escena. Las trazas de la candidata registraron cero de ambos tipos dentro de la ventana observada. `LayoutCount` pasó de uno o dos a cero. Con bucles activos, la candidata registró 242 recálculos de estilo, frente a 10–12 en la base con una cadencia mucho menor. Los recálculos de la candidata sumaron 23–34 ms por muestra con bucles activos.
- **DOM y memoria.** Los elementos del documento bajaron de 726–750 a 583–636 y los listeners registrados por Chromium bajaron de 68–114 a 57–103. El heap JavaScript observado al final de la ventana subió de 1,71–2,36 MB a 2,52–3,37 MB. Son instantáneas sin recolección de basura forzada. El heap deja fuera las capas rasterizadas y la memoria de video.

La menor actividad de pintura y rasterización registrada coincide con la mayor cadencia en las seis escenas. La prueba cubre estados en reposo con las fuentes ya cargadas. FCP, LCP, latencia de interacción y transferencia de arranque requieren mediciones propias. La generación de archivos MP4 tiene su propio informe. [Benchmarks de FFmpeg](BENCHMARK_REPORT.md)

El CSS compilado de portada pasó de 154 a 136 kB sin compresión. Su JavaScript inicial quedó en unos 39 kB. La confirmación de edad se carga al solicitarla y el navegador recibe solo los campos visuales del manifiesto. Son tamaños de los archivos compilados.

Las capturas completas incluyen los contadores, las ventanas y la configuración del renderizador. [Resultados brutos](docs/home-performance.json)

Para reproducir las muestras, sirve cada compilación por HTTP de loopback y ejecuta el script con la misma versión de Chromium. La opción `--revision` etiqueta el resultado. Usa el identificador del código compilado. [Script de medición](scripts/benchmark-ui.mjs)

```sh
node scripts/benchmark-ui.mjs --url http://127.0.0.1:3000/ --revision df0caf8 --output /tmp/gisrcorp-ui-df0caf8.json
```

Para repetir la comprobación de un nivel gráfico explícito en la portada móvil, añade `--profile mobile --scene home_idle --graphics low` o `--profile mobile --scene home_idle --graphics high`.

## Auditoría del código de referencia

| Área | Evidencia en `df0caf8` | Cómo comprobar su efecto |
| --- | --- | --- |
| Pintura del fondo de portada | La malla y la nebulosa ocupan la pantalla. La nebulosa anima `background-position` sobre varias capas y combina filtros con transformaciones. Ocho orbes suman desenfoques, sombras y animaciones, y los paneles de vidrio usan `backdrop-filter`. [Estilos de portada](src/style.css) | Compara trabajo de pintura y composición y tiempos de fotograma con la misma apariencia estática. Comprueba la ruta en reposo y el desplazamiento. |
| Partículas y temporizadores | `initGlobalMagicParticles` genera 34 partículas globales, 24 del hero y 18 de galerías al inicializar. Cada partícula inicial programa su sustitución. Se crean dos intervalos de reposición y 19 partículas al abrir el generador, sin coordinación por visibilidad en esa revisión. [Lógica de portada](src/main.js) | Cuenta nodos, efectos y temporizadores activos en el arranque, al cambiar de vista y en reposo. Separa el costo del fondo del costo de las galerías. |
| Pistas de galerías | Tres pistas verticales y una horizontal inicial, cada una con seis muestras y dos copias para cerrar el bucle. Son 48 elementos con degradados CSS. Cada pista vertical fuerza una altura de tarjeta en línea y declara su transformación como `will-change`. [Pistas verticales](src/features/verticalCarousels.js) · [Pista horizontal](src/features/horizontalStrip.js) | Comprueba continuidad de movimiento, costo de composición y pausa fuera del viewport sin cambiar las posiciones ni el orden de las muestras. |
| Galería Explorar | El primer lote crea hasta 16 tarjetas. `loadMoreSearchImages` crea diez por llamada y recicla el catálogo mediante el módulo del índice. El observador admite más lotes y el cierre conserva el DOM. [Lógica de portada](src/main.js) | Reproduce la secuencia de desplazamiento y retorno, y mide tarjetas, memoria y trabajo de layout. Al acotar la lista, conserva acceso al catálogo y capacidad de filtrado. |
| Generador y modal de modelos | El arrastre lee `offsetTop` y `offsetLeft` y cambia `top` y `left` por evento. El redimensionado escribe ancho y alto por evento. La inclinación de una tarjeta lee su rectángulo antes de cambiar la transformación. [Lógica de portada](src/main.js) | Comprueba latencia de arrastre y registro de layout, especialmente mientras se mueve el resto de la portada. |
| Carga de recursos | La portada importa la hoja completa de Font Awesome y dos familias variables desde Fontsource, además de los módulos de edad, transición y generador en su entrada inicial. El estudio ya tiene su propia entrada, fuentes del sistema e iconos inline. [Entrada de portada](src/main.js) · [Entrada de estudio](src/studio/main.js) · [Configuración Vite](vite.config.js) | Mide lo que el navegador solicita y parsea en cada ruta. Considera limitar subconjuntos de fuentes e iconos y diferir módulos exclusivos de interacciones manteniendo su aviso de licencia. |
| Actualización del estudio | El sondeo se programa cada 2,5 s cuando hay un trabajo pendiente en una pestaña visible y comparte una sola actualización en curso. Cada ciclo solicita cuenta y trabajos, y el inicio autenticado consulta la cuenta antes de lanzar esa actualización. La API devuelve hasta 100 trabajos y 100 movimientos recientes. Los renderizadores evitan sustituir listas idénticas mediante firmas. [Sondeo](src/studio/main.js) · [Render de listas](src/studio/view.js) · [Consultas locales](server/jobs.mjs) | Mide solicitudes, respuesta y actualización con varios historiales. Una actualización de trabajos y saldo resumido puede reservar el historial completo para la vista que lo usa. |
| Entrega de recursos | Los archivos con hash en `/assets/` ya tienen caché inmutable. El servidor estático de la revisión de referencia envía el archivo de origen por streaming sin negociación de compresión. La entrega de video privado por rangos usa `no-store` y el reproductor solicita metadatos cuando aparece un resultado. [Servidor HTTP](server/http.mjs) · [Vista de video](studio/index.html) | Compara transferencia fría y caliente. Una compresión de texto puede mantener separada la entrega de video privado y sus rangos. |

Los hallazgos de esta tabla identifican trabajo que el código solicita. Una animación de transformación puede resolverse en composición, y el costo de filtros, sombras o capas depende de cómo Chromium rasterice cada superficie. El perfil de ejecución distingue las causas que aparecen en la medición.

La portada optimizada usa fondos estáticos y reduce los resplandores en Bajo. Se retiraron los desenfoques de pantalla y de paneles, los temporizadores de partículas y la inclinación que medía el layout por cada movimiento del puntero. El arrastre del panel flotante calcula sus límites al iniciar el gesto y actualiza una transformación por fotograma. Explorar alcanza las 24 posiciones públicas sin repetir tarjetas al seguir desplazándose.

## Referencia de recuperación visual

El manifiesto histórico describe seis posiciones y dos repeticiones de cada pista inicial, 15 posiciones para la variante restringida y 12 para Plus. La candidata incorpora las 51 posiciones como muestras abstractas y mantiene la cuadrícula adaptable. Oculta las copias del bucle a los lectores de pantalla. El manifiesto registra cero recursos gráficos aprobados. [Referencia histórica](https://github.com/saidicabello/gisrcorp/blob/c9687d180019e6b8aed1654db14458d7f1038bec/VISUAL_ASSETS.json) · [Manifiesto local](VISUAL_ASSETS.json)

## Calidad gráfica y movimiento accesible

El selector conserva el nivel por navegador. El nivel automático usa Bajo cuando el navegador indica ahorro de datos, hasta 4 GB de memoria o hasta cuatro hilos lógicos. En los demás casos usa Medio. Bajo simplifica fondos y muestras, y las transiciones decorativas se resuelven de inmediato. Medio conserva el fondo estático más elaborado. Alto añade hasta seis partículas dentro del área visible del hero.

En el inicio móvil, Bajo, Medio y Alto registraron 60,00 rAF/s y p95 de 16,7 ms. Bajo y Medio registraron cero animaciones activas en esa escena. Alto registró seis animaciones de partículas. El tiempo de CPU del proceso de renderizado fue 0,10 s en Bajo, 0,08 s en Medio y 0,18 s en Alto. Cada nivel tuvo una muestra.

Las pistas de galerías se montan al acercarse al viewport. Los bucles de 38 s en vertical y 45 s en horizontal se pausan fuera de vista y cuando se oculta la pestaña. La preferencia `prefers-reduced-motion` prevalece sobre el selector, ofrece desplazamiento manual por teclado y oculta las copias del bucle. [Política gráfica](src/features/graphics.js) · [Pruebas Chromium](tests/browser/graphics.spec.js)

## Criterio de regresión

Comprueba la portada y el estudio en escritorio y ancho móvil, navegación, búsqueda, apertura del generador, controles de tema e idioma y reproducción privada del video de prueba. Comprueba el movimiento decorativo en estado visible y oculto y con `prefers-reduced-motion`. Conserva la sesión, la cola y la descarga privadas en los escenarios de rendimiento.
