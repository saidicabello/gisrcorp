# Preparar un equipo GPU propio

El agente diagnostica una instalación local de ComfyUI desde Node.js 24. Solo consulta las estadísticas del servidor en la dirección de loopback. El informe es JSON de esquema 1 e incluye la arquitectura del proceso, el estado de la conexión y los tipos de dispositivo y memoria que informa ComfyUI. El estado `reachable` confirma que la API responde. La inferencia de video requiere una prueba aparte.

## Prueba en seco

```powershell
node server/providers/local-agent.mjs --dry-run
```

La prueba en seco muestra el formato del informe y no realiza conexiones. El agente puede recibir un identificador operativo único mediante `GISRCORP_GPU_AGENT_ID`. El valor predeterminado es `gpu-local`.

## Diagnóstico de ComfyUI

```powershell
$env:GISRCORP_GPU_AGENT_ID = 'gpu-lima'
$env:GISRCORP_COMFYUI_URL = 'http://127.0.0.1:8188'
node server/providers/local-agent.mjs --probe
```

Usa `GISRCORP_COMFYUI_TOKEN` solo si tu proxy local requiere autenticación de lectura. Configúralo en el entorno privado que inicia el proceso. El agente no imprime credenciales ni los detalles de máquina que devuelve ComfyUI. El comando devuelve un código distinto de cero para un fallo de diagnóstico o de configuración.

## Validación cuando llegue el equipo HP RTX Spark

1. Confirma el producto y su arquitectura con el fabricante. Registra el sistema operativo, el controlador de GPU y el entorno de Python admitido.
2. Verifica la compatibilidad de Windows ARM64, Node, CUDA, PyTorch, ComfyUI y los nodos concretos del workflow. Ejecuta primero la prueba en seco.
3. Arranca ComfyUI en loopback y ejecuta el diagnóstico. Comprueba que el dispositivo y la memoria concuerdan con el inventario del equipo.
4. Una vez autorizada la configuración, prueba el workflow exacto y mide memoria, tiempo y estabilidad. Registra versión y licencia de los modelos según la guía de workflows.
5. Para integrar un planificador futuro, utiliza la salida de `observeLocalGpu` como observación de salud. El registro, autenticación entre máquinas, aceptación de trabajos, leases y entrega privada deben verificarse por separado antes de permitir asignaciones.

La prueba con un RTX Spark y la compatibilidad real de sus controladores y dependencias quedan pendientes hasta disponer del equipo. [Guía de despliegue](../DEPLOYMENT_GUIDE.md) · [Guía de workflows](../workflows/README.md)
