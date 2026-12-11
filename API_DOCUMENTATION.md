# API de GISRCORP

La API local utiliza el prefijo `/api/v1` y comparte origen con el estudio. Las fechas de negocio usan ISO 8601 en UTC. Los importes son enteros en céntimos de sol (`amountMinor`, `currency: "PEN"`). Los créditos también son enteros.

Las operaciones de escritura con cuerpo esperan `Content-Type: application/json`. En el navegador, las operaciones privadas usan una cookie `HttpOnly` con `SameSite=Strict`. El servidor valida el origen en las escrituras. Cuando el operador define un `APP_ORIGIN` HTTPS, la cookie también utiliza `Secure`. Los errores incluyen un código y un mensaje para el usuario.

```json
{
  "error": {
    "code": "auth_required",
    "message": "Inicia sesión para continuar."
  }
}
```

## Sesión y cuenta

| Método y ruta | Acceso | Entrada y respuesta |
| --- | --- | --- |
| `GET /health` | Público | `{status, mode}`. Estado de la API local. |
| `POST /auth/register` | Público | Recibe `email`, `password` y `acceptedPolicy: true`. Devuelve `201` y `{email, verificationPath}`. La URL es una función de la demo. |
| `POST /auth/verify` | Token de verificación | Recibe `token`. Devuelve `{user}`, establece la sesión y acredita 10 créditos promocionales una vez. |
| `POST /auth/verify/resend` | Contraseña válida de cuenta pendiente | Recibe `email` y `password`. Reemplaza el enlace de verificación local y devuelve `{email, verificationPath}`. |
| `POST /auth/login` | Público | Recibe `email` y `password`. Requiere `totp` para administradores. Devuelve `{user}` y establece la sesión. |
| `POST /auth/logout` | Sesión opcional | Revoca la sesión actual y devuelve `{signedOut: true}`. |
| `POST /auth/revoke` | Sesión | Revoca las demás sesiones y devuelve `{revoked: true}`. |
| `POST /auth/reset/request` | Público | Recibe `email`. Devuelve `202` con `{accepted: true}`. El mensaje se escribe en la bandeja privada local de una cuenta verificada. |
| `POST /auth/reset` | Token de recuperación | Recibe `token` y `password`. Devuelve `{reset: true}` y revoca sesiones previas. |
| `GET /account` | Sesión | Devuelve `{user, wallet}` de la cuenta autenticada. |
| `POST /privacy/requests` | Sesión | Recibe `action` con `access`, `correct` o `delete`. Devuelve `201` y `{request}` abierta para revisión. |

`user` incluye `id`, `email`, `verified` y `role` (`customer` o `administrator`). `wallet` incluye `available`, `reserved`, `purchased`, `promotional`, `consumed`, `refunded` y los últimos 100 movimientos en `ledger`. Los movimientos muestran su clase, referencia, importes de crédito, saldos posteriores y fecha. La contraseña tiene de 12 a 128 caracteres y ambos tipos de enlace caducan a los 45 minutos.

## Video y biblioteca

| Método y ruta | Acceso | Resultado |
| --- | --- | --- |
| `GET /config` | Público | Proporciones, duraciones, FPS, moneda, precio por segundo y modo de procesamiento. |
| `POST /quote` | Público | Recibe `aspect` y `seconds`. Devuelve `aspect`, `seconds`, dimensiones, FPS, créditos, importe y versión de precio. |
| `POST /jobs` | Sesión | Crea una solicitud y devuelve `201` con el trabajo. Requiere `Idempotency-Key` de 8 a 128 caracteres. |
| `GET /jobs` | Sesión | Devuelve `{jobs}` con hasta 100 trabajos recientes de la cuenta. |
| `GET /jobs/{id}` | Propietario del trabajo | Consulta estado, progreso y disponibilidad del archivo. |
| `POST /jobs/{id}/cancel` | Propietario del trabajo | Cancela trabajos en cola y devuelve la reserva de créditos. |
| `GET /jobs/{id}/media` | Propietario del trabajo | Entrega el MP4 privado. Acepta `Range` y `HEAD`. Con `?download=1` lo entrega como adjunto. |
| `DELETE /jobs/{id}` | Propietario del trabajo | Retira el resultado completado y lo programa para eliminación física. Conserva la trazabilidad financiera. |
| `POST /jobs/{id}/report` | Propietario del trabajo | Registra `reason` de 3 a 500 caracteres. Devuelve `201` y `{report}`. |

El cuerpo de creación admite `prompt` de 3 a 1500 caracteres, `aspect`, `seconds: 5` y `seed` opcional de 0 a 4 294 967 295. Las proporciones son `16:9`, `9:16`, `3:2`, `2:3` y `1:1`. El resultado es un MP4 H.264 sintético de 24 FPS marcado como DEMO. El proveedor local guarda la configuración, y genera el patrón visual a partir de la semilla y las dimensiones.

Los estados son `queued`, `processing`, `validating`, `completed`, `failed`, `cancelled`, `rejected` e `in_review`. Una solicitud filtrada puede regresar en revisión o rechazada sin reservar créditos. Una repetición con la misma clave y parámetros recupera la solicitud original. Si cambia la solicitud con la misma clave, el servidor responde `409`. Las consultas de recursos ajenos devuelven `404`.

## Recargas locales

| Método y ruta | Acceso | Resultado |
| --- | --- | --- |
| `GET /packages` | Público | En demostración devuelve `{packages,methods}` con versiones y métodos simulados. |
| `POST /payments` | Sesión | Recibe `packageId`, `method` opcional y `Idempotency-Key`. El servidor fija importe y créditos. |
| `GET /payments` | Sesión | Hasta 100 órdenes propias con su estado y vencimiento. |
| `GET /payments/{id}` | Propietario de la orden | Condiciones de la orden, eventos, referencia contable y estado del voucher. |
| `POST /payments/{id}/session` | Propietario de la orden | Inicia o recupera la sesión de pago persistente. |
| `POST /payments/{id}/simulate` | Propietario de la orden | Admite `outcome` con `approved`, `rejected`, `insufficient_funds`, `security`, `authentication`, `authorize`, `pending`, `cancelled`, `expired`, `disconnect` o `recover`. El cuerpo vacío mantiene la aprobación de la demo previa. |
| `POST /payments/{id}/refresh` | Propietario de la orden | Recupera una captura persistida en el simulador y la verifica antes de confirmar. |
| `POST /payments/{id}/refund-request` | Propietario de la orden | Recibe `amountMinor`, `reason` y un UUID en `Idempotency-Key`. Registra una solicitud sin devolver fondos. |
| `POST /payments/webhook/demo` | Proveedor de demostración | JSON firmado en `X-Gisrcorp-Signature` con HMAC-SHA256 hexadecimal. Admite el campo `adapter` para la pasarela alterna. |

El webhook recibe `id`, `orderId`, `transactionId`, `merchantId` igual a `gisrcorp-demo` o `gisrcorp-demo-alternative`, `amountMinor`, `currency: "PEN"`, `timestamp` en segundos Unix y `status` igual a `approved` o `rejected`. El servidor valida firma, comercio, método mediante la sesión, moneda, importe, vigencia, consistencia y unicidad. La demo admite únicamente los métodos `demo-card`, `demo-wallet` y `demo-transfer`.

### Payments en Control

- `GET /control/payment-engine`, `GET /control/payment-activity` y `GET /control/payment-providers` requieren permiso de libro. Los filtros del motor son `period`, `from`, `to`, `group`, `currency`, `provider`, `method`, `status`, `client`, `q` y `page`.
- `GET /control/export/payment-engine?format=csv` y `format=xlsx` aceptan los mismos filtros de órdenes.
- `POST /control/payment-fees`, `/control/payment-settlement/{id}`, `/control/payment-dispute/{id}` y `/control/payment-review/{id}` solo operan en demostración y exigen permiso de aprobación, TOTP nuevo y sesión vigente. La disputa exige UUID en `Idempotency-Key`. La revisión admite `decision` igual a `approve` o `reject`, `reason` y `evidenceId` opcional. [Políticas y conciliación](PAYMENTS_GUIDE.md)

## Vouchers internos y correos de demostración

| Método y ruta | Acceso | Resultado |
| --- | --- | --- |
| `GET /vouchers` | Sesión | Devuelve `{vouchers, next}` con hasta 20 recargas aprobadas. `?before={next}` obtiene las anteriores. Cada registro incluye número, fecha UTC, concepto, importe, moneda, referencia y estado. |
| `GET /vouchers/{id}` | Propietario del voucher | Descarga el PDF original en forma de adjunto y con caché privada deshabilitada. Admite `HEAD`. |
| `GET /mail/demo` | Sesión en la demo | Devuelve `{mail}` con hasta 40 mensajes propios, estado, intentos, fechas y último error. |
| `GET /mail/demo/{id}` | Propietario del mensaje en la demo | Devuelve el contenido de la plantilla y, si corresponde, el enlace activo o el identificador del voucher adjunto. |

El voucher se emite con la confirmación de la recarga. El historial también genera el PDF para las recargas históricas aprobadas, sin encolar nuevos correos para ellas. El voucher es un documento interno sin validez tributaria. Las devoluciones notificadas corresponden a créditos de una generación cancelada o fallida.

Los estados de correo registran espera, intento en curso, envío simulado, aceptación del proveedor, error final, enlace cerrado u omisión. La aceptación de Resend corresponde a su respuesta API y queda por validar con una cuenta autorizada.

## Administración

| Método y ruta | Entrada y resultado |
| --- | --- |
| `GET /admin/overview` | Indicadores agregados de trabajos, saldos, recargas de prueba y solicitudes de privacidad. |
| `GET /admin/moderation` | Devuelve `{pending, reports}`. |
| `POST /admin/moderation/jobs/{id}` | Recibe `decision: "reject"` y `reason`. Mantiene el trabajo fuera del procesamiento y guarda la decisión. |
| `POST /admin/moderation/reports/{id}` | Recibe `reason` y cierra el reporte con auditoría. |
| `PATCH /admin/packages/{id}` | Recibe `credits`, `amountMinor`, `reason` y un `totp` nuevo. Devuelve `{package}` con nueva versión de precio. |
| `GET /admin/payments/reconciliation.csv` | Descarga un CSV de conciliación de demostración sin correos de clientes. |

La cuenta administrativa se crea desde una terminal autorizada. La sesión de administración requiere contraseña y TOTP. Los accesos administrativos y las decisiones registran el actor y la fecha.

## GISRCORP Control

Las rutas bajo `/api/v1/control` exigen la sesión y el permiso explícito de Control, salvo la operación pública de autenticación `POST /login`. El servidor rechaza a los clientes comerciales. Toda mutación financiera requiere un `totp` fresco. El PDF justificativo usa `X-Control-TOTP` y `application/pdf`. Los filtros de período se interpretan en America/Lima. Se admiten `period=day|week|month|year|custom`, `from`, `to`, `currency`, `source` y `category`.

| Rutas | Uso |
| --- | --- |
| `GET /me`, `POST /logout` | Identidad, permisos y cierre de sesión. |
| `GET /summary`, `GET /payments`, `GET /reconciliation` | Agregados, órdenes y conciliación bancaria o de recargas. |
| `GET /journal?page=1`, `POST /journal`, `POST /reverse/{id}` | Libro, alta idempotente con `Idempotency-Key` y compensación auditada. |
| `GET /accounts`, `POST /accounts` | Catálogo y alta por el propietario. |
| `POST /imports/preview`, `POST /imports/confirm` | Previsualizar y confirmar CSV mediante huella. |
| `GET /voucher/{id}`, `GET /document/{id}`, `POST /document/{id}` | PDF privado de voucher y justificante. |
| `GET /costs`, `POST /costs` | Métricas y registro de costos por trabajo. |
| `GET /tax`, `POST /tax/rules`, `POST /tax/adjustments` | Parámetros y estimaciones preliminares. |
| `GET /members`, `POST /members`, `GET /sessions`, `POST /sessions/revoke`, `GET /audit` | Permisos, sesiones y auditoría. |
| `GET /clients`, `GET /vouchers`, `GET /infrastructure`, `GET /settings`, `GET /moderation` | Vistas internas permitidas por rol. |
| `GET /export/{reporte}?format=csv\|xlsx` | Adjuntos internos con fecha, filtros y moneda. |

[Operación y contabilidad](CONTROL_GUIDE.md)

### Consultas visuales de Control 2.1

- `GET /finance-metrics` comparte los criterios del libro y devuelve la cascada financiera, desgloses por cuenta y series agregadas. `group=day|week|month|year` determina la granularidad en America/Lima. `kind` y `q` también se aplican a las exportaciones del libro.
- `GET /clients?page=1` lleva filtros `activity`, `verified` y `q`. `GET /clients/{id}?page=1&tab=payments` consulta recargas, créditos, generaciones o solicitudes mediante las pestañas `payments`, `credits`, `jobs`, `requests`.
- `GET /payments?page=1` y `GET /vouchers?page=1` devuelven páginas y totales. `GET /payments/{id}` consulta una operación. `GET /voucher/{id}?view=inline` presenta un PDF privado al lector del cliente.
- `GET /costs?basis=estimated|measured|invoiced` limita comparaciones y exportaciones a la fuente solicitada.
- `GET /audit?page=1` devuelve auditoría paginada y agregaciones por período. `POST /tax/calendar` añade un recordatorio del propietario con TOTP vigente.


## Billing

Billing utiliza el mismo origen y la misma sesión privada. Los documentos y perfiles de cliente se autorizan por propietario. La simulación funciona en el modo mock. El sistema de emisión externo no se activa desde la API.

| Ruta | Uso |
| --- | --- |
| `GET /billing/options` | Tipos de prueba disponibles según el emisor y sus series. |
| `GET/POST /billing/profiles` | Lista privada y alta de un perfil de facturación. Para factura incluye nombre fiscal y RUC validado localmente. |
| `POST /payments` | Acepta `billing: {kind, profileId}` o datos explícitos del adquirente. La boleta de prueba admite `{kind: "receipt"}`. El servidor conserva la selección en la orden y comprueba la idempotencia. |
| `GET /billing/documents` | Historial privado con tipo, estado, correlativo, base, impuesto y total. |
| `GET/HEAD /billing/documents/{id}/{pdf\|xml}` | Archivo privado con ETag SHA-256. `?view=inline` admite vista PDF. |
| `POST /billing/documents/{id}/correction` | Solicitud de revisión con `reason` e `Idempotency-Key` UUID. |
| `GET /control/billing-config` y `/control/billing-config/{id}` | Configuración y versiones privadas del emisor. |
| `GET /control/billing-document/{id}` | Metadatos, eventos y solicitudes. Las rutas `/pdf` y `/xml` requieren permiso documental. |
| `GET /control/billing-documents`, `/control/billing-tax`, `/control/billing-expenses` | Reportes por emisor opcional, fecha, moneda y página; el listado fiscal acepta estado. |
| `GET /control/billing-export/{sales\|purchases\|tax\|balances}` | Informes internos con `format=csv` o `xlsx`. |
| `POST /control/billing-calculate` | Escenario RMT en céntimos, con permiso de tributación. |

Los cambios de perfil, cierre, series, reglas, UIT, clasificación de gastos, referencias, calendario, notas y reintentos requieren permiso de aprobación y un `totp` nuevo. Las rutas son `/control/billing-config`, `/billing-close/{id}`, `/billing-series`, `/billing-rule`, `/billing-uit`, `/billing-expenses`, `/billing-movements`, `/billing-obligations`, `/billing-obligation-close/{id}`, `/billing-note/{id}`, `/billing-retry/{id}` y `/billing-correction-close/{id}` bajo Control. Las notas requieren UUID de idempotencia. [Guía de Billing](BILLING_GUIDE.md)


## Infraestructura de staging

En staging, `GET /api/v1/health` devuelve el estado mínimo del proceso. `GET /api/v1/health/ready` devuelve 200 si PostgreSQL y el Bucket privado responden al chequeo autenticado o 503 si uno falla. Los resultados de conexión se conservan hasta 30 segundos para evitar sondeos caros. Las demás rutas y recursos requieren el acceso HTTP de staging, además de la sesión o permisos de aplicación que correspondan. `GET /control/infrastructure` requiere el permiso de infraestructura y expone mediciones del proceso, conexión, migraciones, estado de los proveedores y objetos comprobados. [Guía de staging](RAILWAY_STAGING.md)

## Consolidación comercial simulada

En `COMMERCIAL_DEMO_V2=true`, `GET /api/v1/config` incluye la versión, los formatos, los planes, los tipos de crédito y las tarifas de simulación. `POST /api/v1/quote` admite `creditType` (`standard` o `priority`), `aspect`, `seconds`, `allowFuture`, `futureDay`, `allowPurchased` y `sourceJobId`. Para una extensión solicita sesión y añade la duración original, adicional y total. Con sesión, `allocation` muestra los orígenes autorizados y `allocationDigest` identifica la selección. `POST /api/v1/jobs` admite los mismos campos, además de `prompt`, `seed` y `expectedAllocation`. Un cambio de lote devuelve 409 `ALLOCATION_CHANGED`. El identificador de idempotencia sigue siendo obligatorio para crear una generación. `GET /api/v1/jobs/:id` muestra sus asignaciones al titular.

`GET /api/v1/account` incluye los saldos tipados y la membresía vigente, con su calendario. `GET /api/v1/packages` devuelve las ofertas de simulación disponibles con sus créditos, vigencia y versión. `POST /api/v1/payments` usa el mismo `packageId` para recargas y membresías. Las compras nuevas registran sus condiciones y la confirmación del simulador acredita u otorga el período una sola vez. Un nuevo pedido de membresía pendiente o no elegible devuelve 409.

El propietario puede consultar `GET /api/v1/control/commercial-costs` y registrar una versión mediante `POST` con TOTP. `GET /api/v1/control/commercial-offer/:id` muestra el historial. `POST` en esa ruta versiona una oferta simulada con `amountMinor`, `reason`, `active`, `credits` para recargas o `plan` para condiciones de membresía, y `totp`. Los importes utilizan unidades menores y las tasas puntos básicos. `GET /api/v1/control/members?email=…` busca cuentas con el permiso de Seguridad. `GET /api/v1/account` devuelve `user.studioRole` como capacidad efectiva, mientras que los endpoints administrativos validan permisos por separado.

[Configuración comercial y alcance](COMMERCIAL_CONSOLIDATION.md)
