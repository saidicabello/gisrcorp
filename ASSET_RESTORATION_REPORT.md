# Restauración de imágenes de GISRCorp

El propietario entregó `assets.zip` como fuente de los recursos para esta restauración. El ZIP contiene 90 archivos de imagen y tiene SHA-256 `9cc3951b237bc0205c1c51ec8ec80da3f9342669517c7e28be1863866445c74c`. El archivo adjunto y las 90 copias extraídas se conservaron íntegros.

Se restauraron **25 imágenes** en la rama `development/restore-visual-assets`, derivada de `development/gisrcorp` en `14f407b`. Son 24 posiciones públicas y el logotipo. Las mismas 24 muestras también aparecen en Explorar. Las 27 posiciones de las variantes restringidas conservan sus marcadores, de acuerdo con las condiciones del proyecto para medios restringidos.

## Orden y correspondencias

El [manifiesto recuperado](VISUAL_ASSETS.json) conserva las posiciones, proporciones, número de copias y referencias históricas. El [catálogo de restauración](src/data/restored-images.json) asocia cada marcador público con su archivo. Los nombres y proporciones de los recursos se conservaron.

| Posición | Paisajes | Anime | Realismo | Franja horizontal |
| --- | --- | --- | --- | --- |
| 01 | `paisaje-desert.jpg` | `anime-cherry-pink.jpg` | `realismo-anciano-biblioteca.jpg` | `sfw-anime-horizontal-3.jpg` |
| 02 | `paisaje-mountain-lake.jpg` | `anime-cyber-black.jpg` | `realismo-astronauta.jpg` | `sfw-anime-horizontal-4.jpg` |
| 03 | `paisaje-northern-lights.jpg` | `anime-gym-blonde.jpg` | `realismo-barco-lago.jpg` | `sfw-real-3.jpg` |
| 04 | `paisaje-waterfall.jpg` | `anime-kimono-silver.jpg` | `realismo-chica-lluvia.jpg` | `sfw-real-1.jpg` |
| 05 | `machu-picchu.jpg` | `anime-library-blue.jpg` | `realismo-chica-ventana.jpg` | `sfw-anime-horizontal-2.jpg` |
| 06 | `templo-chino.jpg` | `anime-rooftop-orange.jpg` | `realismo-lobo-nieve.jpg` | `sfw-real-2.jpg` |

El marcador `marca-01` usa `logo-oso-gisr.jpg`. El ZIP y el manifiesto carecen de una tabla histórica de nombres por posición. Se usaron los nombres, los temas de los marcadores y la revisión visual para las correspondencias, incluidas las dos últimas posiciones de Paisajes, las posiciones 03 y 04 de Anime y las seis posiciones de la franja horizontal. La franja conserva sus seis posiciones y su orden de marcadores.

Las copias JPEG de entrega usan los nombres originales. Conservan 1:1 en los carruseles verticales y 11:6 en las imágenes de la franja horizontal. Se incluyeron variantes de 640 × 640 px, 704 × 384 px y 144 × 144 px para el logotipo. Los 25 archivos de entrega ocupan 1,73 MB frente a 9,46 MB en los mismos originales. Los carruseles conservan el montaje al acercarse a la pantalla y las imágenes se cargan de forma diferida. La confirmación de edad sigue mostrando muestras abstractas en las variantes restringidas.

## Archivos sin uso

Los siguientes **65 archivos** permanecen en el ZIP y en la extracción original.

| Archivos | Cantidad | Motivo |
| --- | ---: | --- |
| `logo-oso-gisr.png` | 1 | Copia idéntica de `logo-oso-gisr.jpg`. Su contenido también es JPEG. |
| `sfw-anime-horizontal-1.jpg`, `sfw-real-4.jpg` | 2 | Candidatos de reserva para la franja de seis posiciones. |
| `nsfw-1.jpg` a `nsfw-38.jpg` | 38 | Material del grupo restringido. |
| `nsfw-anime-power-1.jpg`, `nsfw-anime-power-2.jpg` | 2 | Material del grupo restringido. |
| `nsfw-hyper-anime3d-1.jpg` a `nsfw-hyper-anime3d-6.jpg` | 6 | Material del grupo restringido. |
| `nsfw-hyper-kneeling.jpg`, `nsfw-hyper-leaning-headboard.jpg`, `nsfw-hyper-lying-back.jpg`, `nsfw-hyper-side-lying.jpg`, `nsfw-hyper-sideways-sitting.jpg`, `nsfw-hyper-sitting-edge.jpg`, `nsfw-hyper-sitting-floor.jpg` | 7 | Material del grupo restringido. |
| `nsfw-varied-black-allfours.jpg`, `nsfw-varied-blue-arch.jpg`, `nsfw-varied-brown-window.jpg`, `nsfw-varied-green-stomach.jpg`, `nsfw-varied-pink-babydoll.jpg`, `nsfw-varied-platinum-floor.jpg`, `nsfw-varied-purple-kneeling.jpg`, `nsfw-varied-red-chair.jpg`, `nsfw-varied-silver-kneeling.jpg` | 9 | Material del grupo restringido. |

## Verificación

Se cotejaron los 90 originales extraídos byte por byte con el ZIP. La compilación aislada emitió exactamente los 25 JPEG vinculados. Cada ruta devolvió HTTP 200 con el tipo `image/jpeg` y el archivo esperado. Pasaron 44 pruebas de Node.js y 10 de Chromium, incluidas las galerías, el logotipo, Explorar y los marcadores de las vistas restringidas.
