# GISRCORP en Railway staging · Fase 5

## Estado y alcance

El propietario reportó un proyecto **GISRCORP** en Trial con USD 5 iniciales y 30 días. En **staging** reportó **Postgres** en línea, **postgres-volume**, **contained-tray** y **gisrcorp** en Virginia con una réplica, 2 vCPU y 1 GB, conectado a `development/gisrcorp`. Conserva `production` para una autorización posterior. La cuenta, las cuotas, la versión de la base y las referencias del Bucket deben verificarse en el panel.

| Entorno | Datos | Acceso y proveedores |
| --- | --- | --- |
| Desarrollo local | SQLite predeterminado y archivos privados locales | Loopback, video y correo simulados, datos sintéticos. |
| Demo privada de Codex | SQLite y archivos privados de la demo | Portal autenticado de Codex, sesiones de la app y TOTP. |
| Railway staging | PostgreSQL y Bucket S3 separados del futuro entorno comercial | Acceso privado HTTPS, autenticación de staging y de la app. Video, pagos, correo y Billing simulados. |
| Railway production futuro | Infraestructura y claves independientes | Lanzamiento, dominios y proveedores requieren preparación y autorización posteriores. |

### Verificaciones en el panel antes de autorizar un despliegue

1. Abre [Railway](https://railway.com/) y entra en **GISRCORP → staging** desde el selector de entornos. Confirma que no estás editando **production**. En el panel de uso o facturación, revisa el saldo, los días y límites del Trial, y los precios de cómputo, almacenamiento y transferencia que Railway te muestra. El servicio en ejecución y el almacenamiento pueden consumir saldo aunque uses simuladores.
2. Pulsa **Postgres**. Revisa **Settings** para confirmar la imagen y el volumen, y **Variables** para identificar el nombre de la base y el host privado. La consulta del paso de migración confirma la versión real. La versión de referencia probada es PostgreSQL 17.
3. Pulsa **contained-tray**. Abre su vista de credenciales o variables y comprueba el endpoint, el nombre real del Bucket, región e identificadores disponibles. El nombre del recurso en el tablero y el nombre enviado como `Bucket` pueden diferir. Mantén privado el acceso al Bucket.
4. Pulsa **gisrcorp → Settings**. Revisa el repositorio y la rama, una réplica y el límite de recursos. Mantén desactivados los despliegues automáticos y sin dominio público. En **Variables → Raw Editor** corrige el borrador con la tabla de abajo. En este punto conserva los cambios sin aplicar.
5. Define el **origen HTTPS privado real** donde el navegador accederá a staging, mediante un acceso privado aprobado. La app comprueba ese origen en escrituras y usa cookies seguras. Para un arranque técnico aislado sin interfaz navegable, sirve un valor reservado como `https://staging.invalid`. Ese valor debe sustituirse por el origen efectivo antes de probar desde un navegador. Un nombre `railway.internal` se usa entre servicios y no es por sí solo un enlace móvil. Deja sin configurar dominios, proxy TCP público y `gisrcorp.com`.

## Variables de gisrcorp

| Variable | Valor para staging |
| --- | --- |
| `GISRCORP_ENV` | `staging`. El entorno declarado por Railway debe llamarse exactamente `staging`. |
| `HOST` | `0.0.0.0` por defecto en la imagen. Si el acceso privado exige IPv6, usa `::` después de verificar la red. |
| `PORT` | Deja que Railway lo inyecte. El contenedor usa 3000 localmente. |
| `APP_ORIGIN` | Origen HTTPS privado exacto, sin ruta ni barra final. |
| `DATABASE_URL` | URI privada del rol `gisrcorp_app`. Ejemplo de estructura `postgresql://gisrcorp_app:CONTRASEÑA@HOST_PRIVADO:5432/NOMBRE_BD`. Usa los valores internos verificados. Elimina la referencia directa a `${{Postgres.DATABASE_URL}}` si usa el rol propietario. |
| `DATABASE_APPLY_MIGRATIONS` | `false`. |
| `DATABASE_POOL_MAX` | `4`. Admite de 2 a 4 conexiones en staging. |
| `MEDIA_S3_ENDPOINT` | Origen HTTPS base, sin ruta, credenciales ni nombre del Bucket antepuesto. Candidato `${{contained-tray.ENDPOINT}}`. |
| `MEDIA_S3_BUCKET` | Nombre real del Bucket. Candidato `${{contained-tray.BUCKET}}`. |
| `MEDIA_S3_ACCESS_KEY_ID` | Credencial restringida al Bucket. Candidato `${{contained-tray.ACCESS_KEY_ID}}`. |
| `MEDIA_S3_SECRET_ACCESS_KEY` | Secreto del Bucket. Candidato `${{contained-tray.SECRET_ACCESS_KEY}}`. |
| `MEDIA_S3_REGION` | Región exacta mostrada por el Bucket. Candidato `${{contained-tray.REGION}}`. Si la consola muestra `auto`, conserva ese valor. |
| `MEDIA_S3_ADDRESSING` | `virtual` en el plan de Railway. Firma `https://BUCKET.ENDPOINT/results/v1/…`. Usa `path` solo si el servicio exige el estilo `https://ENDPOINT/BUCKET/results/v1/…` y verifica ambos lados. |
| `MEDIA_RETENTION_DAYS` | `30`. Excluye comprobantes fiscales, vouchers, XML y justificantes. |
| `VIDEO_PROVIDER`, `MAIL_PROVIDER` | Ambos `mock`. |
| `DEMO_WORKERS` | `1`. Usar una sola réplica durante el Trial. |
| `ADMIN_TOTP_KEY`, `BILLING_DATA_KEY`, `MAIL_TOKEN_KEY`, `DEMO_WEBHOOK_SECRET`, `STAGING_ACCESS_TOKEN` | Cinco secretos diferentes, persistentes, de 32 bytes codificados en base64url. |
| `DATA_DIR` | Predeterminado del contenedor, `/var/lib/gisrcorp`. Guarda temporales de video y no contiene el estado principal de staging. |

Comprueba cada referencia en el selector de referencias de Railway contra el recurso **contained-tray**. Si alguna variable usa un nombre diferente, usa el nombre que Railway ofrece. Si el recurso no ofrece referencias, copia los valores desde su vista de conexión al almacenamiento privado de variables del servicio. Las cinco referencias mostradas son candidatas aportadas por el propietario. El proxy de este entorno bloqueó la documentación oficial y la conexión al servicio, así que quedan por verificar en la cuenta. Un valor con una referencia sin resolver impide el arranque.

Deja fuera de **gisrcorp** `DATABASE_MIGRATION_URL`, `RUNPOD_GATEWAY_URL`, `RUNPOD_GATEWAY_TOKEN`, `RESEND_API_KEY` y `MAIL_FROM`. El proceso valida perfiles y secretos antes de conectar y rechaza un rol de aplicación administrativo o con capacidad DDL. Las rutas de salud devuelven un estado mínimo. Las otras rutas, incluidos HTML y recursos, requieren la contraseña de staging y conservan la sesión por cuenta y MFA.

## Generar e instalar secretos

En una computadora con Node.js 24, desde el repositorio ejecuta lo siguiente.

```sh
umask 077
node scripts/railway-staging.mjs secrets "$HOME/gisrcorp-staging.private.env"
```

Abre ese archivo de permisos privados en una ubicación segura. Copia las cinco claves de aplicación a **GISRCORP → staging → gisrcorp → Variables**. Guarda la contraseña rotulada `STAGING_DB_PASSWORD` en tu gestor. Úsala para establecer la contraseña del rol de base y construir la URI de `DATABASE_URL`. El archivo fuente queda fuera del repositorio y el comando se niega a sobrescribirlo. No compartas el archivo, capturas del Raw Editor, valores de conexión ni TOTP. Conserva `ADMIN_TOTP_KEY`, `BILLING_DATA_KEY` y `MAIL_TOKEN_KEY` aparte del respaldo cifrado. Cambiarlas en un redespliegue inutilizaría los datos que protegen.

La autenticación HTTP de la vista privada usa **staging** como usuario y el valor de `STAGING_ACCESS_TOKEN` como contraseña. Después se entra con una cuenta sintética de la aplicación. Un operador autorizado puede crear el primer administrador desde una terminal privada de la app con `node scripts/control-admin.mjs bootstrap CORREO_SINTETICO /tmp/gisrcorp-control-acceso-privado`. Lee ese archivo únicamente en la sesión privada y guarda el TOTP y los códigos en un gestor. Usa claves y cuentas distintas en la futura infraestructura comercial.

## Preparar PostgreSQL antes del primer Deploy

Se usará una **migración manual desde una sesión privada del servicio Postgres**, con el rol propietario de esa base. Deja vacío el comando de predespliegue de la app. Así, el contenedor web opera con el rol limitado y sin la credencial de migración.

Después de la autorización para actuar en staging, realiza lo siguiente desde una computadora o con un operador que tenga acceso privado a la terminal Railway. El panel y las variables pueden prepararse desde el celular.

1. En tu copia del commit de fase 5, genera el paquete SQL. El contenido lleva exclusivamente DDL y permisos, y contiene las huellas de las migraciones.

   ```sh
   node scripts/railway-staging.mjs sql > /tmp/gisrcorp-staging.sql
   node scripts/railway-staging.mjs payload
   ```

2. En **GISRCORP → staging → Postgres**, abre la terminal privada del proveedor si está disponible. Si el panel ofrece instrucciones para Railway CLI, selecciona el proyecto, entorno y servicio **Postgres** e inicia una sesión privada, por ejemplo `railway ssh --service Postgres --environment staging`. Verifica el nombre mostrado antes de escribir. No habilites un proxy TCP público para este paso. En el servicio Postgres comprueba que están disponibles `psql`, `gzip` y `base64`. Si la terminal permite transferir el archivo por un canal privado, ejecútalo con `psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f ARCHIVO_SQL`. Si solo permite texto, sustituye `PAQUETE` por la línea que imprimió `payload`.

   ```sh
   printf '%s' 'PAQUETE' | base64 -d | gzip -d |
     psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"
   ```

   El script crea o verifica el esquema, toma un bloqueo, aplica las migraciones desconocidas en orden, comprueba las huellas y concede permisos específicos al rol operativo. Al terminar muestra la versión de PostgreSQL, el total aplicado y la última versión esperada `011_media_observability.sql`. Si la versión de PostgreSQL difiere de 17, verifica el entorno antes de continuar.
3. En esa misma terminal privada crea o establece la contraseña del rol con la instrucción interactiva. Escribe el valor generado dos veces. Evita introducirlo como argumento de SQL o shell.

   ```sh
   psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB"
   ```

   ```text
   \password gisrcorp_app
   \q
   ```

4. Confirma el hostname interno, puerto y base, y configura la URI de esa cuenta en el servicio **gisrcorp**. Si Railway exige configuración TLS específica de PostgreSQL, valida su CA y el hostname antes de conectar. Cuando el operador dispone de conectividad privada y Node, la alternativa equivalente es `node scripts/migrate-postgres.mjs` con `DATABASE_MIGRATION_URL` limitado a su sesión administrativa, seguido por el SQL de permisos. El arranque de la app comprueba todas las huellas con el rol limitado y detecta versiones desconocidas o pendientes. [PostgreSQL](POSTGRESQL.md)

## Bucket y primer despliegue controlado

La reserva de créditos y el proceso de simulación producen un MP4 temporal. El adaptador envía el objeto privado con MIME `video/mp4`, hace una escritura condicional y verifica tamaño, MIME, metadatos y SHA-256 al leerlo de nuevo en streaming. El servidor comprueba al dueño antes de redirigir a una URL firmada con vigencia de 90 segundos. La portada, el libro y los documentos PDF/XML conservan sus rutas. Los documentos privados se guardan en PostgreSQL y el borrado de objetos se limita a videos. Cuando se autorice RunPod, el worker borrará su copia después de la confirmación emitida tras verificar el Bucket y confirmar la transacción de créditos.

Cuando se autorice el primer despliegue y se hayan completado los pasos de claves, SQL y acceso privado:

1. En **staging → gisrcorp**, revisa **Variables** y **Settings → Networking**. Confirma los valores resueltos y la ausencia de un dominio público. Revisa el commit que va a construir. Pulsa **Deploy** una sola vez.
2. La build usa `docker build -t gisrcorp:staging .` y la imagen arranca con `node server/index.mjs`. El proceso escucha el puerto asignado y Railway consulta `GET /api/v1/health/ready` durante la ventana configurada de 120 segundos. El estado listo exige una consulta de base y un `HeadBucket` autenticado. `GET /api/v1/health` verifica el proceso. Mantén privados diagnósticos, URLs firmadas y trazas.
3. Desde la red o el portal privado autorizado, confirma el desafío de staging. Después entra como cliente y propietario, revisa MFA, haz una recarga y genera un video simulado. Comprueba el PDF/XML, débitos y partida doble, la descarga del titular, y el rechazo de una segunda cuenta. En **Control → Infraestructura** verifica versión, migraciones y latencias. Reinicia la app solo con autorización y repite las lecturas. Revisa el consumo facturado y cuota en el panel Railway. El indicador de objetos mide bytes verificados de la app. La cuota y la última copia confirmada requieren información del proveedor u operador.

### Recuperación y rollback

Antes de cambiar catálogo, esquema, permisos o versión, conserva un respaldo privado con `pg_dump --schema=gisrcorp --format=custom --no-owner --no-privileges` y una copia independiente de los secretos. Conserva asimismo los objetos privados o sus versiones para el punto de recuperación. Prueba `pg_restore` en una base aislada, aplica los permisos y compara cuentas, movimientos, asientos, comprobantes, hashes, y la lectura de videos vigentes. Conserva el archivo cifrado fuera del contenedor. [Respaldo PostgreSQL](POSTGRESQL.md#respaldo-y-restauración)

Si falla el arranque, revisa la configuración de variables, permisos, migraciones y S3 mientras mantienes el servicio privado. Con esquema compatible, selecciona el despliegue previo en **gisrcorp → Deployments** y usa la acción de volver a desplegar o rollback que muestre el panel. Si el código anterior rechaza huellas de migraciones nuevas, recupera primero una pareja compatible de app y copia en destino aislado. No se realiza una reversión destructiva automática de la base. Mantén las copias antes de cambiar la URL de la base y comprueba cartera de créditos, sesiones, documentos y retención tras cada recuperación.

## Evidencia y bloqueos

La preparación se verificó con PostgreSQL 17 local, el SDK oficial AWS con un transporte S3 emulado y la vista privada de Codex. La versión, región, cuota, credenciales y conectividad de Railway quedan pendientes de comprobación en la cuenta. Para la validación futura se necesita acceso autorizado al proyecto y entorno **staging**, terminal privada de **Postgres**, configuración del Bucket y un origen privado HTTPS aprobado. Las páginas oficiales devolvieron HTTP 403 del proxy de este entorno. [Buckets](https://docs.railway.com/guides/storage-buckets) · [PostgreSQL](https://docs.railway.com/guides/postgresql) · [Red privada](https://docs.railway.com/guides/private-networking) · [Salud](https://docs.railway.com/guides/healthchecks) · [Predespliegue](https://docs.railway.com/guides/pre-deploy-command)

## Actualización de la consolidación comercial

Ejecuta estos pasos solo en una ventana autorizada de staging y confirma que Railway sigue con despliegues automáticos desactivados. El propietario confirmó PostgreSQL 18.7 y 11 migraciones antes de esta fase. Esta versión requiere las 13 migraciones. Para ensayar el nuevo catálogo sin afectar la demo vigente, utiliza primero una restauración independiente con datos sintéticos o debidamente protegidos.

1. Registra el commit desplegado y conserva las referencias y secretos vigentes en sus mecanismos privados. Detén nuevas escrituras durante la ventana y genera un respaldo verificado del esquema a través de la terminal privada. Conserva por separado los documentos, claves de cifrado y la política de recuperación del Bucket. Usa el procedimiento de [respaldo PostgreSQL](POSTGRESQL.md#respaldo-y-restauración) con el rol y los accesos autorizados.
2. En un checkout del commit de consolidación, genera el paquete. Copia la línea del segundo archivo a la terminal privada usando el bloque siguiente o utiliza el archivo de terminal generado para esta entrega.

   ```sh
   node scripts/railway-staging.mjs sql > gisrcorp-staging-013.sql
   node scripts/railway-staging.mjs payload > gisrcorp-staging-013.base64
   ```

   ```bash
   (
     set -euo pipefail
     base64 -d <<'GISRCORP_STAGING_013' | gzip -dc | psql -X -v ON_ERROR_STOP=1 -d railway
   PEGA_AQUÍ_LA_LÍNEA_DE_gisrcorp-staging-013.base64
   GISRCORP_STAGING_013
   )
   ```

   El script aplica solo las migraciones faltantes, verifica las huellas y actualiza las concesiones del rol operativo. El resultado esperado es `13` y `013_commercial_offers.sql`. Copia el bloque completo sin espacios delante del delimitador al usarlo en Bash. La terminal debe conectarse con el rol autorizado para migrar. Mantén el acceso público desactivado.
3. En el servicio de aplicación conserva `DATABASE_APPLY_MIGRATIONS=false`, `VIDEO_PROVIDER=mock`, el correo simulado, la protección de staging y el Bucket privado. Añade `COMMERCIAL_DEMO_V2=true` solo si se autoriza activar la cartera nueva en esa base. El primer arranque con la opción crea la marca persistente y clasifica los saldos previos. Desplegar las migraciones admite mantener el modo anterior hasta que se active la opción.
4. Ejecuta manualmente el despliegue del commit aprobado. Comprueba `/api/v1/health/ready`, las 13 migraciones en Infraestructura, el acceso separado de propietario y cliente y una compra simulada con descarga de voucher. Para la cartera nueva verifica un cliente previo, un crédito Priority y el calendario de un plan aceptado. Revisa alertas y registro de errores sin exponer claves.

### Reversión comprobable

Si el SQL falla antes del `COMMIT`, PostgreSQL revierte el bloque y conserva el esquema previo. Después del `COMMIT`, el arranque del commit de 11 migraciones rechazará las huellas nuevas. No elimines huellas ni tablas para forzar el arranque. Si ya hubo escrituras, la opción que preserva los datos es corregir el binario y desplegar una versión compatible con las 13 migraciones. Tras activar la cartera, conserva su bandera durante esa recuperación.

Si el propietario decide volver al commit anterior, restaura la copia previa en **otra base privada**, vuelve a aplicar las concesiones correspondientes con el script del commit anterior y verifica el arranque contra esa copia. Con autorización, cambia las referencias de la aplicación a esa base y despliega manualmente el commit anterior. Conserva intacta la base posterior y reconcilia las escrituras efectuadas después del respaldo. La restauración probada en esta fase usó otra base de PostgreSQL 18.7 y comparó lotes, reservas, calendario, órdenes, vouchers y generaciones. El Bucket necesita su propia prueba de recuperación.
