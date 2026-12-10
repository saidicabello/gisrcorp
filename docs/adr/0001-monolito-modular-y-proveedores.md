# ADR 0001 · Monolito modular y proveedores de procesamiento

**Estado** · Adoptada para el desarrollo local.

## Contexto

El commit `aa3dbb7` recupera una experiencia Vite con galería, transiciones y controles de generación. El video es el primer producto comercial previsto. Aún se necesitan permisos y pruebas para habilitar correo, hardware, almacenamiento y pagos externos. El entorno local permite demostrar el recorrido con datos y medios sintéticos y con costo externo cero.

## Decisión

- Mantener Vite y JavaScript para conservar la portada y compartir una instalación. Ofrecer la experiencia de video en `/studio/`, con su propia presentación y acceso a la API de origen único.
- Usar un servidor Node.js modular. Autenticación, pagos, créditos, trabajos y entrega de archivos tienen límites de responsabilidad explícitos. La API versionada acepta y consulta trabajos cortos, y el procesamiento ocurre en una cola persistente fuera de cada solicitud HTTP.
- Usar SQLite nativo en desarrollo, con transacciones para reservas, consumos, devoluciones y acreditaciones. Usar un directorio fuera de los archivos públicos para los videos. La primera configuración tiene un proceso de aplicación y un procesador de trabajos local.
- Exponer a la cola un contrato de proveedor capaz de producir un resultado verificado. La demostración usa FFmpeg, y las integraciones de ComfyUI, RunPod y futuros equipos se validarán detrás de ese contrato.
- Usar configuraciones de generación admitidas por el servidor y separar el precio comercial estimado de cualquier costo de inferencia medido. No admitir workflows definidos por clientes.

## Consecuencias

La primera instalación requiere Node.js y FFmpeg y conserva los datos en disco. SQLite y el almacenamiento local permiten comprobar durabilidad y aislamiento en un equipo. Un despliegue con instancias efímeras o múltiples réplicas requiere una base de datos y un almacenamiento compartidos, además de coordinación durable de los trabajadores. La publicación en Vercel requiere evaluar este diseño y separar la inferencia asíncrona de la capa web.

Se consideraron React, Next.js y una cola Redis independiente. La primera entrega mantiene el código recuperado y reduce infraestructura. Una nueva ADR documentará cualquier cambio si la carga, el despliegue o las pruebas de recuperación lo justifican.
