# Inventario de modelos y workflows

| Recurso | Observación | Estado de admisión |
| --- | --- | --- |
| `saidi123zxc/mis-modelos-comfy` | Biblioteca acumulada de ComfyUI referenciada por el propietario. El volumen aproximado informado es 1,46 TB y alrededor de 200 archivos o componentes. La consulta pública de metadatos recibió HTTP 403 del túnel del entorno. | Inventario, revisión y licencias individuales pendientes. [Biblioteca](https://huggingface.co/saidi123zxc/mis-modelos-comfy/tree/main) |
| `Lightricks/LTX-2.3-nvfp4` | Candidato para clips de cinco segundos. La URL de metadatos de la ficha devolvió HTTP 403 del túnel. Disponibilidad, peso, revisión, licencia, VRAM, compatibilidad y presencia en la biblioteca quedan por confirmar. | Candidato de estudio. [Ficha del candidato](https://huggingface.co/Lightricks/LTX-2.3-nvfp4) |
| Proveedor FFmpeg | Compone clips de demostración con degradados y una marca de agua fija. Formato MP4 H.264 de cinco segundos a 24 FPS. | Habilitado para desarrollo y pruebas locales. [Código del proveedor](server/providers/mock.mjs) |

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
