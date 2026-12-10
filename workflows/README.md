# Workflows de video

El proveedor local genera clips de prueba sintéticos con FFmpeg. Sus clips llevan la marca «DEMO» y se validan con FFprobe antes de entregarse. La generación con modelos queda pendiente de validar en un equipo autorizado.

El cliente de ComfyUI admite un grafo previamente aprobado por el operador. La aplicación local usa exclusivamente el proveedor de demostración. Las pruebas de los clientes externos utilizan respuestas de ejemplo e incluyen un nodo ficticio de prueba.

## Incorporar un workflow

1. Recupere la versión del workflow exportada en formato API. Registre el identificador, la versión de ComfyUI, las revisiones de los nodos, los modelos exactos, sus huellas de integridad y sus licencias individuales.
2. Compruebe la licencia comercial de cada componente y revise los nodos, las rutas y las operaciones de red que permite el grafo. Use un directorio de salida privado y un servidor de acceso restringido.
3. Declare los campos que el servicio puede variar en el descriptor de `server/providers/workflow.mjs`. Los únicos campos disponibles son texto, dimensiones, fotogramas, FPS y semilla. Cada campo apunta a una entrada existente del grafo.
4. Verifique el perfil comercial, los controles de moderación y el resultado multimedia en un entorno autorizado. Registre resolución y FPS de inferencia, resolución y FPS de salida, configuración de posprocesamiento y consumo de GPU.
5. Conecte un worker aprobado al cliente de ComfyUI en un RunPod GPU Pod cuando se autorice el piloto. Incluya recuperación por identificador remoto, validación multimedia completa, almacenamiento privado y revisión antes de publicar un resultado.

ComfyUI admite envío de prompts, historial, consulta de cola y consulta de estadísticas. La cancelación del cliente elimina solicitudes pendientes por identificador. La lectura de archivos limita tamaño, ubicación y tipo y comprueba la cabecera MP4. La validación completa del contenido sigue siendo responsabilidad del futuro worker. [Rutas oficiales de ComfyUI](https://docs.comfy.org/development/comfyui-server/comms_routes) · [Código del servidor](https://github.com/Comfy-Org/ComfyUI/blob/master/server.py)

El adaptador histórico `server/providers/runpod.mjs` corresponde a Serverless y queda fuera del plan de integración. El piloto de GPU Pods reutilizará el cliente de ComfyUI y validará su conexión privada, recuperación de estado y límites. [Guía de integración](../DEPLOYMENT_GUIDE.md#preparar-runpod-y-comfyui)
