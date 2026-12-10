# Inventario de modelos y workflows

| Recurso | Observación | Estado de admisión |
| --- | --- | --- |
| `saidi123zxc/mis-modelos-comfy` | Biblioteca de ComfyUI indicada por el propietario. El tamaño aproximado informado es 1,46 TB y unos 200 archivos o componentes. La consulta pública de metadatos recibió HTTP 403 del túnel del entorno antes de llegar a Hugging Face. | Inventario, revisión y licencias individuales pendientes. El resultado del túnel deja sin determinar la visibilidad del repositorio. [Biblioteca](https://huggingface.co/saidi123zxc/mis-modelos-comfy/tree/main) |
| `Lightricks/LTX-2.3-nvfp4` | Candidato para clips de cinco segundos. La consulta de metadatos del repositorio exacto recibió el mismo 403. El catálogo oficial de Lightricks documenta la familia 2.3 y sus variantes `dev` y `distilled` de 22B, con Gemma 3 por separado. La ficha exacta sigue siendo necesaria para comprobar revisión, tamaño, licencia, GPU compatible y artefactos de NVFP4. | Candidato pendiente de confirmar. La presencia en la biblioteca del propietario queda sin verificar. [Ficha NVFP4](https://huggingface.co/Lightricks/LTX-2.3-nvfp4) · [Catálogo oficial 2.3](https://github.com/Lightricks/LTX-2/blob/c3a7efb18256cba2d76cc32f5b47811d7c9ad642/MODELS-LTX-2.3.md) |
| `Wan-AI/Wan2.2-TI2V-5B` | El autor declara 24 FPS y resolución de inferencia 1280 × 704 o 704 × 1280. Documenta una GPU de al menos 24 GB de VRAM con parte del modelo en memoria de CPU y anuncia Apache 2.0 para los modelos. | Primer candidato para un piloto autorizado por contar con requisitos y licencia documentados. Quedan por cotejar los artefactos fijados, el workflow, las demás relaciones de aspecto, la calidad de salida y el costo real. [Guía del autor](https://github.com/Wan-Video/Wan2.2/blob/1ea34ff48f87168174e12956e200b1d908b1c5ff/README.md) · [Apache 2.0](https://github.com/Wan-Video/Wan2.2/blob/1ea34ff48f87168174e12956e200b1d908b1c5ff/LICENSE.txt) |
| Proveedor FFmpeg | Compone clips de demostración con degradados y una marca de agua fija. Formato MP4 H.264 de cinco segundos a 24 FPS. | Habilitado para desarrollo y pruebas locales. [Código del proveedor](server/providers/mock.mjs) |

## Licencia y límites de una primera prueba

Lightricks documenta workflows de una y dos etapas para LTX-2.3 en ComfyUI. Para los checkpoints 2.3 que enumera, la LTX-2 Community License exige licencia comercial de pago para entidades con al menos US$10 millones de ingresos anuales agregados. También exige una licencia separada para productos o servicios que compitan directamente con los de Lightricks o estén diseñados para sustituirlos. Aplica además condiciones de uso y de identificación de contenido generado. Hay que confirmar su aplicación a GISRCORP y al artefacto NVFP4 concreto antes de elegirlo para uso comercial. El encoder Gemma se rige por condiciones propias. [Licencia de la familia LTX-2](https://github.com/Lightricks/LTX-2/blob/c3a7efb18256cba2d76cc32f5b47811d7c9ad642/LICENSE-2) · [Workflows de ComfyUI](https://github.com/Lightricks/ComfyUI-LTXVideo/blob/ced6bad92b82f90028e1e1fd5a37527302550fc5/README.md)

Para comparar los modelos usa primero el mismo conjunto sintético de prompts, un clip de cinco segundos y la salida comercial MP4 H.264 a 24 FPS. Registra resolución nativa y de entrega por separado. Por ejemplo, la salida de Wan de 1280 × 704 requiere adaptar el encuadre para entregar 1280 × 720. Comprueba duración, fotogramas, coherencia temporal, VRAM, inferencia, tiempos facturables, fallos y moderación. Los requisitos publicados por el autor sirven para dimensionar una prueba. Las cotizaciones dependen de hardware, región y proveedor. [Plan de medición](BENCHMARK_REPORT.md) · [Condiciones de proveedores](PROVIDER_POLICY_REVIEW.md)

La consulta al Hub se limitó a metadatos públicos. Durante esta revisión no se descargaron pesos, no se usaron credenciales y queda pendiente la medición de inferencia.

## Procedimiento de inventario

1. Usa el adaptador de metadatos de Hugging Face con permiso de lectura limitado al repositorio cuando sea necesario. Recorre páginas y fija una revisión antes de reproducir el inventario. Evita descargar los pesos durante esta etapa.
2. Para cada candidato registra ruta y nombre, tamaño, tipo de archivo, familia, arquitectura, variante, cuantización, revisión, upstream original, dependencias, VRAM, workflows compatibles y prueba efectuada. Usa SHA u OID de almacenamiento cuando estén disponibles y registra la licencia original y la decisión sobre uso comercial.
3. Vincula el modelo y el workflow a una revisión verificable. Revisa los nodos y su código, prefiriendo pesos en `safetensors`, y exige procedencia verificable de modelos base, derivados, LoRA, VAE, encoders y otros componentes. Reserva espacio solo para la revisión autorizada. El presupuesto inicial mantiene el almacenamiento facturable en cero y cualquier compra de más de 100 GB requiere justificación y aprobación.
4. Selecciona un workflow con resultados aceptables y programa una corrida pequeña autorizada. Usa las dimensiones admitidas, registra resolución y FPS de inferencia y de salida, y evalúa estabilidad temporal, movimiento, costo y fallos. El registro de workflows aprobados debe identificar modelo, nodos, parámetros, revisión de código y resultado de moderación.

El [cliente de metadatos](server/providers/hugging-face.mjs) ofrece `getModel` y `listFiles` con revisión explícita opcional. Sus resultados deben completarse con las fichas de origen y el [registro de workflows](workflows/README.md). [Referencia de la API de Hugging Face Hub](https://huggingface.co/docs/hub/api) · [Guía de benchmarks](BENCHMARK_REPORT.md) · [Licencias](LICENSE_INVENTORY.md)

Para inventariar un repositorio público cuando el acceso de red esté disponible, ejecuta el CLI de lectura. El resultado contiene metadatos del árbol y la revisión fijada por el cliente.

```sh
node server/providers/inventory-hub.mjs --public saidi123zxc/mis-modelos-comfy main
```

Para un repositorio privado usa `--private` con `GISRCORP_HF_READ_TOKEN` suministrado al proceso desde un almacén de secretos. Guarda el inventario resultante en un directorio privado si contiene rutas no públicas.

Cuando se autorice el piloto y se hayan comprobado los artefactos, indica al CLI la revisión fijada y cada ruta aprobada. Conserva los archivos en un directorio de preparación hasta cotejar su tamaño y SHA-256 con el manifiesto. Luego copia cada peso a la ruta exacta que espera el workflow en ComfyUI.

```sh
hf download saidi123zxc/mis-modelos-comfy <archivo-aprobado> <dependencia-aprobada> \
  --revision <commit-fijado> --local-dir /workspace/gisrcorp/model-staging
```
