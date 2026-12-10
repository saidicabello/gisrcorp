# Instalación, recuperación y despliegue

## Instalación local

Instala Node.js 24 o posterior, npm, FFmpeg con `libx264` y `drawtext`, `ffprobe` y las fuentes DejaVu Sans y DejaVu Sans Mono. En Ubuntu, los paquetes `ffmpeg` y `fonts-dejavu-core` son los que usa la integración continua. Comprueba las herramientas con `node --version`, `npm --version`, `ffmpeg -version` y `ffprobe -version`.

```sh
npm ci
npm test
npm run build
npm start
```

El servidor está disponible en [el estudio local](http://localhost:3000/studio/). Para desarrollo interactivo, ejecuta `npm run dev` y usa la URL que indica Vite. La interfaz y la API se consumen desde un mismo origen. La copia local inicializa SQLite y produce clips simulados con FFmpeg.

| Variable | Valor o uso |
| --- | --- |
| `DATA_DIR` | `.gisrcorp-data` de forma predeterminada. Contiene la base de datos, los archivos privados y la bandeja local de correo. Usa un directorio persistente y diferente por entorno. |
| `HOST` | `127.0.0.1` de forma predeterminada. Un servidor web autorizado puede usar otro valor, con los controles de red de su entorno. |
| `PORT` | `3000` de forma predeterminada para el servidor Node.js. |
| `VITE_PORT` | `5173` de forma predeterminada en `npm run dev`. |
| `API_PORT` | `3001` de forma predeterminada para el enlace de Vite con el servidor en `npm run dev`. |
| `MEDIA_RETENTION_DAYS` | `30` días de forma predeterminada. Admite enteros entre 1 y 365 para la vigencia de los videos locales. |
| `DEMO_WORKERS` | Un trabajo de video simultáneo de forma predeterminada. Admite enteros entre 1 y 4 para ajustar la simulación a la CPU disponible. |
| `APP_ORIGIN` | Origen exacto del navegador cuando se configura. Con HTTPS se marca la cookie de sesión como segura. Usa el esquema, el nombre y el puerto esperados por el navegador. |
| `DEMO_WEBHOOK_SECRET` | Secreto del webhook de pagos de demostración de al menos 32 bytes. Si se omite, el servidor puede usar una clave local temporal. Mantén el valor fuera de Git y del frontend. |

## Copia, restauración y reversión local

1. Detén el proceso local para tomar una copia consistente. Usa un destino nuevo, privado y externo al directorio de datos.
2. Restaura en otro directorio nuevo. La copia incluye SQLite, los videos vigentes y un manifiesto con huellas de integridad. Al restaurar se revocan las sesiones y los enlaces de restablecimiento existentes. Abre la instancia restaurada en otro puerto y comprueba que la cuenta de prueba, el saldo, el historial y la descarga reflejan el instante respaldado.
3. Conserva la referencia de Git y la versión de Node.js de cada copia. Para ensayar una reversión de aplicación, compila esa referencia en un checkout separado y usa una copia compatible de `DATA_DIR`. Valida el inicio de sesión, el saldo y las exportaciones antes de cambiar un entorno compartido.

```sh
DATA_DIR=/ruta/datos npm run backup -- /ruta/copia-nueva
npm run restore -- /ruta/copia-nueva /ruta/datos-restaurados-nuevos
DATA_DIR=/ruta/datos-restaurados-nuevos PORT=3001 npm start
```

En staging y producción, protege los respaldos con cifrado y acceso restringido, define frecuencia y retención, y realiza restauraciones periódicas. Documenta cualquier migración de esquema, su compatibilidad y la recuperación ensayada antes de aplicarla.

## Preparar staging

1. Solicita autorización para la ubicación, el presupuesto y el acceso del entorno. Comprueba rama de producción, reglas de despliegue y plan de Vercel o proveedor elegido en su panel. Usa un entorno independiente del dominio público y datos sintéticos.
2. Mantén la web y el worker de inferencia desacoplados. Monta la API de origen único o configura el proxy. Para varias réplicas o funciones efímeras, migra la persistencia a una base de datos compartida, el medio a almacenamiento privado y la coordinación a un trabajador con leases persistentes. Validar esa transición es parte de staging.
3. Habilita HTTPS, secretos por entorno, registros operativos sin material privado, alertas de disponibilidad y presupuesto y comprobaciones de restauración. Prueba deliberadamente el efecto de una GPU desconectada y de reinicios del worker con solicitudes activas.
4. Configura acceso privado o firmado al almacenamiento, validación de resultados y retención conforme a la política aprobada. Ejecuta las pruebas de aislamiento, pagos de sandbox externo, moderación y recuperación.

La configuración de esta rama deshabilita despliegues automáticos de Git en Vercel. Cualquier cambio requiere [autorización](OWNER_ACTIONS.md). La aplicación local con SQLite en disco y worker de larga vida requiere un servicio con un sistema de archivos persistente. Evalúa esos requisitos antes de usar Vercel para la capa web. [Documentación de despliegues Git en Vercel](https://vercel.com/docs/git/vercel-for-github)

## Preparar RunPod y ComfyUI

1. Recupera la configuración de Pods y volúmenes, el workflow API y las versiones de ComfyUI y sus nodos. Usa los datos de lectura indicados en [acciones del propietario](OWNER_ACTIONS.md#acceso-mínimo-para-recuperar-la-configuración-previa).
2. Inventaría el repositorio de Hugging Face por metadatos. Fija la revisión Git, selecciona solo las rutas de pesos y dependencias que exige el workflow, y verifica tamaño, licencia, VRAM e integridad antes de descargar. Prevé caché en el volumen existente si es compatible. [Inventario de modelos](MODEL_INVENTORY.md)
3. Prepara el worker de video para ComfyUI en un GPU Pod, con un canal privado autenticado y sin exponer ComfyUI directamente a Internet. Conserva el proveedor simulado para pruebas. Valida recuperación por identificador, cancelación y entrega privada en la cola existente. El diseño debe poder incorporar un segundo GPU Pod y, en el futuro, un HP RTX Spark opcional.
4. Cotiza una corrida con una GPU. Antes de ejecutarla, obtén autorización para el Pod, el uso de almacenamiento, el tiempo y el tope total. Valida primero un clip HD de cinco segundos, luego las cinco relaciones de aspecto y duraciones de hasta 30 segundos. Registra dimensiones de inferencia y de salida, tiempo, costo y resultado de moderación. [Benchmarks](BENCHMARK_REPORT.md)
5. Configura precios por duración con importes enteros en céntimos y fija la cotización al reservar créditos. La referencia comercial es 200 céntimos por cinco segundos. La extensión futura requiere un trabajo vinculado al video original, verificación de propiedad y una cotización y un cargo independientes.

[RunPod GPU Pods](https://docs.runpod.io/pods/overview) · [Rutas de ComfyUI](https://docs.comfy.org/development/comfyui-server/comms_routes)

## Incorporar un equipo propio con RTX Spark

Cuando exista el equipo, registra arquitectura del sistema, versiones de drivers, CUDA, Python, PyTorch, ComfyUI y memoria disponible para inferencia. Verifica disponibilidad de ruedas y nodos para Windows ARM64, y valida compatibilidad local con un workflow seguro antes de admitir clientes.

El agente local incluye una prueba en seco y un diagnóstico de disponibilidad de ComfyUI y memoria de GPU. El registro en la plataforma, la autenticación entre equipos, los heartbeats, la recuperación de trabajos y la entrega privada siguen pendientes. La plataforma conservará la misma API y el mismo sistema de créditos al incorporar esos trabajadores. [Guía del agente para equipo propio](docs/OWNED_GPU_AGENT.md)
