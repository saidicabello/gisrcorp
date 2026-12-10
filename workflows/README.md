# Workflows de video

El proveedor local genera clips de prueba sintéticos con FFmpeg. Sus clips llevan la marca «DEMO» y se validan con FFprobe antes de entregarse. La generación con modelos queda pendiente de validar en un equipo autorizado.

El cliente de ComfyUI admite un grafo previamente aprobado por el operador. La aplicación local inicia con el proveedor de demostración. Las pruebas del gateway emplean un ComfyUI simulado y clips sintéticos de FFmpeg. [Guía del worker](../workers/runpod/README.md)

## Incorporar un workflow

1. Recupere la versión del workflow exportada en formato API. Registre el identificador, la versión de ComfyUI, las revisiones de los nodos, los modelos exactos, sus huellas de integridad y sus licencias individuales.
2. Compruebe la licencia comercial de cada componente y revise los nodos, las rutas y las operaciones de red que permite el grafo. Use un directorio de salida privado y un servidor de acceso restringido.
3. Declare los perfiles y los campos que el servicio puede variar en el descriptor del gateway. Cada campo permitido, incluido el prefijo de salida, apunta a una entrada existente del grafo.
4. Verifique el perfil comercial, los controles de moderación y el resultado multimedia en un entorno autorizado. Registre resolución y FPS de inferencia, resolución y FPS de salida, configuración de posprocesamiento y consumo de GPU.
5. Conecte un worker aprobado al cliente de ComfyUI en un RunPod GPU Pod cuando se autorice el piloto. Incluya recuperación por identificador remoto, validación multimedia completa, almacenamiento privado y revisión antes de publicar un resultado.

El gateway usa el historial y la cola de ComfyUI para recuperar trabajos. FFprobe verifica perfil y contenedor MP4 antes de transferir el resultado al almacenamiento privado. La aceptación visual y la moderación del contenido generado quedan para el piloto. [Rutas oficiales de ComfyUI](https://docs.comfy.org/development/comfyui-server/comms_routes)

El piloto usa el proveedor `runpod-pod` y el gateway autenticado. El adaptador histórico Serverless queda fuera de la configuración operativa. [Guía de integración](../DEPLOYMENT_GUIDE.md#preparar-runpod-y-comfyui)
