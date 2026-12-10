# Benchmarks de video

## Medición local ejecutada

Se ejecutó una corrida por formato con la semilla 7 y un solo trabajo a la vez. Se midió el tiempo de `createMockProvider().render()` con un reloj monotónico, incluida la composición y codificación con FFmpeg, la verificación con FFprobe y la escritura en disco temporal. Entorno de desarrollo x86_64, AMD EPYC 9V74, cuota de CPU equivalente a dos núcleos, Node.js 24.22.3 y FFmpeg 7.1.5.

| Formato | Dimensiones | Tiempo local (ms) | Tamaño (bytes) | FFprobe |
| --- | --- | --- | --- | --- |
| 16:9 | 1280 × 720 | 5 765 | 1 813 839 | Conforme |
| 9:16 | 720 × 1280 | 5 345 | 1 785 306 | Conforme |
| 3:2 | 1080 × 720 | 5 037 | 1 718 680 | Conforme |
| 2:3 | 720 × 1080 | 5 010 | 1 688 402 | Conforme |
| 1:1 | 960 × 960 | 5 312 | 1 794 025 | Conforme |

La validación comprobó MP4 H.264, `yuv420p`, cinco segundos, 24 FPS, 120 fotogramas, las dimensiones esperadas y el título `GISRCORP DEMO`. Esta corrida mide generación de clips sintéticos en CPU en un entorno de desarrollo. No representa inferencia de IA, latencia de entrega bajo carga ni capacidad adquirible de una GPU.

Para repetir una corrida, usa el [script de benchmark](server/providers/benchmark-mock.mjs). Emite JSON con tiempo de composición, codificación y validación y tamaño por archivo, y limpia sus salidas temporales. Puedes incluir como argumentos dimensiones admitidas, por ejemplo `1280x720 720x1280`. El script configura su propia semilla de prueba. Un análisis de estabilidad requiere repeticiones y percentiles.

```sh
node server/providers/benchmark-mock.mjs
```

## Plan de medición de GPU

Tras aprobar un presupuesto, fija oferta, región, GPU, VRAM, modelo y revisión del workflow. Prepara prompts sintéticos y resultados esperados. Realiza series con caché fría y caliente, trabajo individual y una concurrencia aprobada. Prueba las cinco proporciones y limita duración y FPS a configuraciones admitidas del modelo.

Registra por trabajo descarga, carga, espera, inferencia, codificación, moderación, subida y latencia total. Registra pico de VRAM, utilización, segundos facturados, volumen de datos, costo por clip y por segundo entregado, fallos y tareas completadas por hora. Separa FPS nativos de interpolación y dimensiones nativas de reescalado. Repite para comprobar estabilidad temporal, movimiento, calidad percibida y consistencia entre formatos. Incluye una prueba de parada, reconexión y recuperación de trabajos.

Compara precios y resultados con [el informe de costos](GPU_COSTS.md). El acceso y el límite de una corrida con GPU requieren [autorización](OWNER_ACTIONS.md).
