# Worker de video en un RunPod A40

El gateway conecta el backend de Railway con un Pod de GPU. Railway usa el proxy HTTPS de RunPod para el puerto HTTP 3100 y autentica cada solicitud con un token privado. ComfyUI escucha en `127.0.0.1:8188` dentro del Pod. Publica únicamente el puerto HTTP del gateway mediante el proxy, y deja los puertos TCP directos y ComfyUI sin publicar.

## Preparación sin descargar pesos

1. Selecciona el Pod A40, una imagen Linux x86-64 con controlador compatible con CUDA 12.8 y almacenamiento persistente montado en `/workspace`. Registra el digest de la imagen y el límite de gasto autorizados antes del piloto.
2. Prepara Python 3.12, Node.js 24, uv 0.13.9, Git, FFprobe y las utilidades de Bash. Usa software de sus fuentes oficiales.
3. Copia el código autorizado al Pod. Desde el repositorio ejecuta `workers/runpod/install.sh`. El instalador fija ComfyUI v0.48.0 al commit `96489a738aa2b10cf8505d63348543d5d9e0595a`, PyTorch 2.9.1 con CUDA 12.8 y torchvision 0.24.1. Instala con el lock completo de Python y verifica sus hashes. Preserva cualquier instalación existente cuya revisión difiera.
4. Coloca en `/workspace/gisrcorp/models` solamente los pesos aprobados para el piloto y comprueba licencia, origen, revisión y SHA-256. Los scripts carecen de descargas automáticas de modelos. La configuración base deshabilita nodos personalizados. Si el workflow depende de ellos, prepara una revisión y un lock específicos de esos nodos antes de habilitarlos.

## Descriptor de workflow

Guarda el grafo API aprobado y sus parámetros en `/workspace/gisrcorp/workflow.json`. El descriptor contiene:

| Campo | Contenido |
| --- | --- |
| `id`, `version` | Identificador y revisión aprobados. |
| `graph` | Grafo real de ComfyUI exportado en formato API. |
| `profiles` | Lista de objetos con `width`, `height`, `fps: 24` y `seconds` entero de 5 a 30. Declara cada combinación única de tamaño y duración validada en el Pod. Las dimensiones corresponden al catálogo HD de 16:9, 9:16, 4:3, 3:4 y 1:1. La tarifa inicial expone cinco segundos. Para ofrecer otra duración, configura su precio y valida y declara sus perfiles en el Pod. |
| `bindings` | Mapa explícito de los parámetros admitidos a pares `[idDeNodo, nombreDeEntrada]`. `prompt` y `outputPrefix` son obligatorios. `frames` es obligatorio con varias duraciones y envía `24 × seconds` fotogramas al grafo. También se admiten `width`, `height`, `fps` y `seed`. |
| `output` | Objeto con `node` y `field`. El campo de historial debe ser `videos` o `gifs` y contener un único MP4. |

El gateway determina el prefijo de salida de cada trabajo a partir de su identificador. El nodo de salida debe guardar el MP4 H.264 en el directorio de salida de ComfyUI y reportar esa ubicación en el historial. Se comprueban dimensiones, FPS, duración, número de cuadros y formato antes de publicar un resultado. Los perfiles de demostración son una referencia de producto. Aprobar un perfil real requiere la prueba de inferencia del modelo elegido.

## Configuración y comprobación

- **RunPod.** Configura `RUNPOD_GATEWAY_TOKEN` como secreto del Pod. Usa un valor aleatorio de al menos 32 caracteres seguros para URL. Configura `GISRCORP_POD_WORKFLOW_SHA256` con el SHA-256 exacto del descriptor aprobado y ejecuta `workers/runpod/start.sh`. `GISRCORP_POD_ROOT` y `GISRCORP_POD_PORT` permiten elegir la ruta del volumen y el puerto dentro del contrato.
- **Railway.** Configura `RUNPOD_GATEWAY_URL` con el origen HTTPS del proxy del gateway y configura el mismo token mediante el gestor de secretos. Conserva el modo simulado durante las pruebas que preceden a la activación real.
- **Control de salud.** `GET /v1/health` exige la cabecera Bearer. Devuelve `ready` solo cuando ComfyUI informa un dispositivo CUDA, además de la revisión del workflow y sus perfiles en el formato `1280x720@5s`. La salud del API es independiente del resultado del piloto de inferencia.

## Recuperación y entrega

1. Railway registra el mismo identificador de generación en todos sus reintentos. El gateway conserva la solicitud y la huella en SQLite sobre el volumen.
2. Tras un reinicio o una respuesta perdida, el gateway compara historial, cola y resultados recuperables antes de volver a enviar una solicitud. Utiliza el mismo identificador, espera la ventana de reconciliación y limita el reenvío. Cada gateway procesa un trabajo de GPU a la vez.
3. Railway descarga el MP4 de forma autenticada, comprueba tamaño y SHA-256 y lo envía al almacenamiento privado. Solo envía el ACK después de verificar el objeto durable y aceptar el trabajo.
4. El gateway exige que la huella recibida coincida con el video original. Conserva los archivos locales hasta ese ACK y admite repetirlo si se perdió la primera respuesta. Mantén el volumen montado durante un incidente de transferencia o un reinicio del Pod.

La prueba de contrato local es `node --test tests/runpod-gpu.test.mjs`. Usa un ComfyUI simulado y FFmpeg para crear un MP4 sintético. La instalación real, el catálogo de pesos, la prueba en A40 y la conexión a Railway quedan sujetas a la autorización y disponibilidad del entorno.

El piloto conecta un gateway a un Pod A40. Incorporar un segundo Pod requerirá una identidad y un volumen propios, un mecanismo de asignación y una prueba de recuperación entre Pods.

[ComfyUI v0.48.0](https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.48.0) · [Versiones de PyTorch](https://pytorch.org/get-started/previous-versions/) · [Puertos y red de RunPod](https://docs.runpod.io/pods/configuration/expose-ports)
