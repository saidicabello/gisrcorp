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

## Variables de ejecución

El servidor lee las variables de su proceso. Usa el archivo de ejemplo para preparar los nombres y guarda los valores de cada entorno en su gestor de secretos. [Configuración de ejemplo](.env.example)

| Variable | Valor o uso |
| --- | --- |
| `DATA_DIR` | `.gisrcorp-data` con Node.js y `/var/lib/gisrcorp` en la imagen Docker. Contiene el directorio de trabajo privado, la bandeja local de recuperación y, para SQLite, la base de datos. Con almacenamiento local también conserva los videos. |
| `HOST` | `127.0.0.1` al ejecutar Node.js directamente. Docker usa `0.0.0.0` para aceptar conexiones dentro de la red del contenedor. |
| `PORT` | `3000` de forma predeterminada. En un servicio gestionado, respeta el puerto que ese servicio asigna. |
| `VITE_PORT` | `5173` de forma predeterminada en `npm run dev`. |
| `API_PORT` | `3001` de forma predeterminada para el enlace de Vite con el servidor en `npm run dev`. |
| `APP_ORIGIN` | Origen exacto del navegador, sin ruta ni barra final. Usa HTTPS en staging. La variable activa la cookie segura y la comprobación de origen en la API. |
| `DATABASE_URL` | Cadena de conexión de PostgreSQL. Al quedar vacía se usa SQLite. Guarda las credenciales como secreto. |
| `DATABASE_APPLY_MIGRATIONS`, `DATABASE_MIGRATION_URL` | Con `DATABASE_APPLY_MIGRATIONS=false`, el servicio web arranca con un rol de aplicación y las migraciones se ejecutan aparte con `DATABASE_MIGRATION_URL` y un rol con DDL. |
| `MEDIA_S3_ENDPOINT`, `MEDIA_S3_BUCKET`, `MEDIA_S3_ACCESS_KEY_ID`, `MEDIA_S3_SECRET_ACCESS_KEY` | Los cuatro valores habilitan el almacenamiento S3. `MEDIA_S3_ENDPOINT` es un origen HTTPS sin ruta ni credenciales. Deja el grupo vacío para usar archivos locales. |
| `MEDIA_S3_REGION` | Región de firma del Bucket S3. Su valor predeterminado es `auto`. |
| `MEDIA_RETENTION_DAYS` | Vigencia de los videos. Admite 1–365 días y usa 30 de forma predeterminada. |
| `VIDEO_PROVIDER` | `mock` de forma predeterminada. `runpod-pod` requiere PostgreSQL, Bucket S3 privado, `APP_ORIGIN` HTTPS y la pasarela autorizada. |
| `DEMO_WORKERS`, `VIDEO_WORKERS` | Concurrencia de generación. El simulador admite 1–4 y el modo RunPod 1–2. Usa un trabajo por GPU en el primer piloto. Ambos usan 1 de forma predeterminada. |
| `RUNPOD_GATEWAY_URL`, `RUNPOD_GATEWAY_TOKEN` | URL HTTPS de la pasarela y un token dedicado de al menos 32 caracteres seguros para URL. El mismo token se configura en la pasarela del Pod. |
| `VIDEO_JOB_TIMEOUT_MS` | Límite de trabajo en modo RunPod. Usa 1 200 000 ms de forma predeterminada y admite valores entre 10 000 y 1 800 000 ms. |
| `VIDEO_PRICE_CENTS_JSON` | Tabla de precios entera en céntimos de PEN, por ejemplo `{"5":200}`. Debe incluir cinco segundos y admite claves entre 5 y 30. Antes de habilitar una duración, comprueba que el gateway esté listo y la declare para las cinco proporciones que ofrece el estudio. |
| `DEMO_WEBHOOK_SECRET` | Secreto del webhook de pagos simulados de al menos 32 bytes. Si se omite, se genera una clave local temporal. Usa una clave persistente para pruebas que crucen reinicios. |
| `DEMO_REFUND_DAYS` | Ventana de solicitud de devolución de prueba. Admite 1–365 días y usa 30 de forma predeterminada. |
| `BILLING_DATA_KEY` | Clave de 32 bytes en base64url para cifrar los registros y documentos de Billing. La demo local puede generar `billing.key` en `DATA_DIR`. Configúrala mediante el gestor de secretos para los perfiles privados en otros modos o cuando varias réplicas comparten la base. |
| `MAIL_PROVIDER` | `mock` de forma predeterminada. El estudio de demostración usa siempre el proveedor simulado. `resend` está preparado para un entorno de operación autorizado. |
| `MAIL_TOKEN_KEY` | Clave de 32 bytes en base64url para cifrar enlaces en la cola. El simulador puede generar una clave local en `DATA_DIR`. Para Resend y réplicas que usan el mismo entorno, configura una clave común desde el gestor de secretos. |
| `MAIL_FROM`, `RESEND_API_KEY` | Remitente autorizado y clave de acceso futura. El simulador funciona sin estos valores. |

El Bucket debe admitir acceso S3 por ruta, escritura condicional, lectura, rangos y borrado. La API autoriza al propietario de cada video y emite una URL firmada para ese objeto que vence en 90 segundos. Antes de confirmar el resultado, el servidor verifica el SHA-256 por lectura completa de la copia guardada. Las credenciales permanecen en la API. [Adaptador S3](server/media-storage.mjs) · [Configuración del servidor](server/runtime-config.mjs)

## Contenedor y healthcheck

```sh
docker build -t gisrcorp:local .
docker run --rm -p 127.0.0.1:3000:3000 -v gisrcorp-local:/var/lib/gisrcorp gisrcorp:local
```

El `Dockerfile` construye la interfaz y ejecuta Node.js con un usuario sin privilegios. Incluye FFmpeg, FFprobe y las fuentes necesarias para los videos de demostración. El contenedor y Railway usan `GET /api/v1/health/ready`, que comprueba la conexión a la base de datos. Verifica el Bucket y la pasarela de GPU por separado antes de aceptar trabajos reales. [Dockerfile](Dockerfile) · [Configuración Railway](railway.toml)

Si la compilación local usa un proxy con una autoridad certificadora propia, pasa su certificado de confianza como secreto efímero de BuildKit con `docker build --secret id=build_ca,src=/ruta/ca.pem -t gisrcorp:local .`. El certificado sirve para la instalación de dependencias en el build. La imagen final usa el almacén de confianza del sistema.

## Copia, restauración y reversión local

1. Detén el proceso local para tomar una copia consistente. Usa un destino nuevo, privado y externo al directorio de datos.
2. Restaura en otro directorio nuevo. La copia incluye SQLite, los videos vigentes y un manifiesto con huellas de integridad. Al restaurar se revocan las sesiones y los enlaces de restablecimiento existentes. Abre la instancia restaurada en otro puerto y comprueba que la cuenta de prueba, el saldo, el historial y la descarga reflejan el instante respaldado.
3. Conserva la referencia de Git y la versión de Node.js de cada copia. Para ensayar una reversión de aplicación, compila esa referencia en un checkout separado y usa una copia compatible de `DATA_DIR`. Valida el inicio de sesión, el saldo y las exportaciones antes de cambiar un entorno compartido.

```sh
DATA_DIR=/ruta/datos npm run backup -- /ruta/copia-nueva
npm run restore -- /ruta/copia-nueva /ruta/datos-restaurados-nuevos
DATA_DIR=/ruta/datos-restaurados-nuevos PORT=3001 npm start
```

Estos comandos respaldan SQLite y los videos del sistema de archivos local. Habilitar `DATABASE_URL` inicializa otro catálogo y configurar las variables S3 selecciona otro sistema de archivos multimedia. Los datos de SQLite y los videos locales requieren sus propias operaciones de migración para trasladarlos. Para PostgreSQL y S3, respalda y restaura la base y sus objetos privados como un conjunto, con el servicio detenido o sin escrituras y en destinos separados. [Migraciones y respaldo PostgreSQL](POSTGRESQL.md)

## Probar vouchers y correos simulados

1. Entra a `/studio/`, inicia sesión con una cuenta de demostración y abre **Créditos**. Crea un pedido de prueba y elige **Simular aprobación**.
2. Descarga el PDF en **Vouchers internos**. En **Correos de demostración**, abre la confirmación. El documento adjunto coincide con el PDF del historial. Usa **Actualizar** si aparece en cola.
3. Los correos de verificación y restablecimiento se conservan como previsualizaciones de cuenta. Los enlaces son de un solo uso y caducan. El buzón local del operador conserva el archivo de recuperación de la demo para una cuenta verificada.

Los vouchers se guardan en la base privada junto con sus referencias de pago. Se incluyen con la copia de SQLite o PostgreSQL. La cola almacena los enlaces cifrados y retira su contenido al consumirlos, renovarlos o vencer. Los reintentos ambiguos se cierran dentro de la ventana de idempotencia de Resend. [Contrato de la API](API_DOCUMENTATION.md#vouchers-internos-y-correos-de-demostración) · [Respaldo de PostgreSQL](POSTGRESQL.md#respaldo-y-restauración)

## Preparar staging en Railway

Railway Trial es la primera opción del propietario para un entorno de pruebas con la web y la API, PostgreSQL y un Bucket privado. La preparación actual comprende el código y la configuración del repositorio. La primera publicación y la creación de servicios quedan sujetas a autorización. Antes de usar Trial, confirma en el panel la elegibilidad, la cuota, el costo y la disponibilidad del Bucket. [Evidencia de proveedores](PROVIDER_POLICY_REVIEW.md)

1. Después de autorizar el entorno, selecciona la rama de desarrollo y el `Dockerfile` de este repositorio. Usa un origen HTTPS de staging y datos sintéticos. Inicia con `VIDEO_PROVIDER=mock` y sin publicar en el dominio comercial.
2. Vincula el servidor a PostgreSQL privado y entrega el secreto de ejecución de menor privilegio. Ejecuta `node scripts/migrate-postgres.mjs` antes del arranque con la conexión del rol migrador en `DATABASE_MIGRATION_URL`. Comprueba `/api/v1/health/ready` desde el ambiente destino. [Migraciones PostgreSQL](POSTGRESQL.md)
3. Configura el Bucket privado y verifica que la descarga anónima falle. Prueba la verificación por SHA-256, la reproducción por rangos, los enlaces de descarga con vencimiento, la caducidad y la restauración desde un respaldo de prueba. El modo simulado permite ensayar esto antes de conectar la GPU.
4. Comprueba el aislamiento de cuentas y la moderación. La entrega de correo y la conciliación externa se prueban con datos sintéticos cuando se autoricen sus sandboxes. El modo RunPod deshabilita el registro, la emisión y validación de enlaces de verificación, el restablecimiento de contraseña y el checkout de la demostración. [Guía de administración](ADMIN_GUIDE.md)

Para un piloto privado autorizado crea una cuenta administrativa desde una terminal con `npm run admin:create -- piloto@example.test` y configura su segundo factor. Inicia sesión y usa el UUID de cuenta que devuelve `/api/v1/account`. Desde una terminal autorizada, con `DATABASE_URL` de la base PostgreSQL de pruebas, acredita saldo sintético mediante el script de administración. Repite la misma referencia si necesitas reintentar la operación.

```sh
node scripts/grant-pilot-credits.mjs "$GISRCORP_PILOT_USER_ID" 5 autorizacion-de-prueba
```

Si el Trial carece de un Bucket adecuado, la interfaz admite un servicio compatible con S3 por separado. PostgreSQL también puede alojarse en un servicio gestionado accesible desde la aplicación. El contenedor es utilizable en otro servicio autorizado que admita Node.js de larga duración, HTTPS y conexión privada a sus servicios de datos. La rama mantiene desactivados los despliegues automáticos a Vercel y su dominio se conserva como infraestructura existente. [Acciones del propietario](OWNER_ACTIONS.md) · [Infraestructura existente](EXISTING_INFRASTRUCTURE.md)

## Preparar RunPod y ComfyUI

1. Usa un GPU Pod nuevo cuando se autorice y haya fondos. La opción inicial indicada es una NVIDIA A40 de 48 GB en `CA-MTL-1`, cuya disponibilidad queda por confirmar. Las referencias del propietario son US$0,59 por hora de GPU y US$42 al mes de volumen. Confirma tarifa, región y tope en la cuenta antes de aprovisionar. Si la A40 no está disponible, cotiza otra región o GPU compatible con el perfil y el costo medido. [Costos](GPU_COSTS.md)
2. Inventaría Hugging Face por metadatos y fija la revisión. La consulta está bloqueada en este entorno. Usa un token fino de solo lectura si el repositorio lo requiere o una exportación redactada de los metadatos. Verifica licencia, tamaño, VRAM e integridad de las rutas usadas por el workflow antes de descargar. [Inventario de modelos](MODEL_INVENTORY.md)
3. Prepara el worker de ComfyUI con disco de trabajo persistente y una pasarela HTTPS autenticada. ComfyUI escucha dentro del Pod y la aplicación usa exclusivamente la pasarela. El worker mantiene el resultado hasta que la API verifica la copia durable. Valida reinicio, recuperación por identificador y entrega privada antes de habilitar `VIDEO_PROVIDER=runpod-pod`. [Guía del worker RunPod](workers/runpod/README.md)
4. Empieza con un clip HD de cinco segundos a 24 FPS y un solo trabajo concurrente. Registra dimensiones de inferencia y de entrega, tiempo, VRAM, costo y resultado de moderación. Prueba las cinco relaciones de aspecto y valida cada duración antes de añadirla al descriptor y a la política de precios. El gateway admite perfiles de hasta 30 segundos. [Benchmarks](BENCHMARK_REPORT.md)
5. La referencia comercial inicial es S/2,00 por cinco segundos. La cotización guarda el importe en céntimos al reservar los créditos. El modo RunPod deshabilita los cobros simulados. La posibilidad de extender un video requiere una nueva solicitud vinculada, control de propiedad y cotización y cargo propios.

[RunPod GPU Pods](https://docs.runpod.io/pods/overview) · [Rutas de ComfyUI](https://docs.comfy.org/development/comfyui-server/comms_routes)

## Incorporar un equipo propio con RTX Spark

Cuando exista el equipo, registra arquitectura del sistema, versiones de drivers, CUDA, Python, PyTorch, ComfyUI y memoria disponible para inferencia. Verifica disponibilidad de ruedas y nodos para Windows ARM64, y valida compatibilidad local con un workflow seguro antes de admitir clientes.

El agente local incluye una prueba en seco y un diagnóstico de disponibilidad de ComfyUI y memoria de GPU. El registro en la plataforma, la autenticación entre equipos, los heartbeats, la recuperación de trabajos y la entrega privada siguen pendientes. La plataforma conservará la misma API y el mismo sistema de créditos al incorporar esos trabajadores. [Guía del agente para equipo propio](docs/OWNED_GPU_AGENT.md)


## Probar GISRCORP Payments en privado

Arranca la compilación actual con `VIDEO_PROVIDER=mock`, `MAIL_PROVIDER=mock`, un `DATA_DIR` exclusivo de datos sintéticos y el `APP_ORIGIN` HTTPS exacto del portal. Para una vista privada de Cloud, usa el puerto 3000 y el enlace autenticado del entorno. Verifica `/api/v1/health/ready`, `/studio/` y `/control/`. Mantén las claves de acceso de la demo en archivos privados externos al repositorio.

En PostgreSQL aplica primero la migración 009 y las concesiones de Payments. Antes de cambiar de versión, conserva una copia de la base y su material de cifrado separado. Tras restaurar, verifica una captura simulada pendiente, un voucher existente y una exportación del libro. El adaptador sandbox de Mercado Pago se probó con un transporte local y se mantiene fuera de la configuración de ejecución. [Guía de Payments](PAYMENTS_GUIDE.md) · [Permisos y recuperación](POSTGRESQL.md)


## Operación privada de Billing

Aplica la migración 010 y sus permisos. Para la demo usa el proveedor de video y el correo simulados y una base con datos sintéticos. En el propietario de Control configura un emisor de propósito demo, regla vigente, UIT ficticia y una serie por tipo. La UI ofrece comprobantes cuando hay un emisor habilitado para simulación con moneda PEN y series. El modo de emisión real permanece bloqueado.

El respaldo debe abarcar la base cifrada y una copia separada de `billing.key` o de la versión de secreto de `BILLING_DATA_KEY`. Restáuralos en un entorno aislado, verifica el hash de un PDF y XML histórico y recupera una orden pendiente con el mismo correlativo. La pérdida de la clave impide leer perfiles, documentos y solicitudes, por lo que debes proteger y probar la recuperación de la misma clave. [Guía](BILLING_GUIDE.md) · [PostgreSQL](POSTGRESQL.md)
