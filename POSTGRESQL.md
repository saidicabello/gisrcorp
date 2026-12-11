# PostgreSQL

GISRCORP usa SQLite cuando `DATABASE_URL` está vacía y PostgreSQL cuando se configura esa variable. La primera migración crea un esquema `gisrcorp` nuevo. Una base SQLite existente conserva sus cuentas, saldos y trabajos localmente. El cambio de conexión requiere una migración de datos acordada y verificada si se quieren trasladar esos registros.

La aplicación comparte la lógica de identidad, créditos, pagos de demostración, cola y autorización de medios en ambas bases. PostgreSQL usa transacciones `READ COMMITTED` con un bloqueo asesor de escritura para serializar las operaciones transaccionales de la aplicación. La cola valida la propiedad de cada intento y los índices únicos impiden reiterar una reserva o liquidar dos veces el mismo trabajo. El bloqueo conserva el comportamiento de SQLite al ejecutar varias instancias de la API o del worker. Conviene medir su contención con carga real antes de elevar la concurrencia.

## Inicialización y permisos

Usa una base dedicada con PostgreSQL 17 o una versión comprobada en tu entorno. Configura TLS con verificación de certificado y nombre del servidor cuando la conexión cruza la red local. Mantén `DATABASE_URL` y la credencial de migración en el gestor de secretos del entorno o en archivos de permisos restringidos.

1. Crea la base y dos roles de inicio de sesión con el administrador de PostgreSQL. Usa un rol propietario para migraciones y un rol separado para la API y el worker. Asigna secretos por el mecanismo de tu proveedor o con el comando interactivo `\password` de `psql`.

   ```sql
   CREATE ROLE gisrcorp_migrator LOGIN NOINHERIT;
   CREATE ROLE gisrcorp_app LOGIN NOINHERIT;
   CREATE DATABASE gisrcorp OWNER gisrcorp_migrator;
   REVOKE ALL ON DATABASE gisrcorp FROM PUBLIC;
   GRANT CONNECT ON DATABASE gisrcorp TO gisrcorp_app;
   ```

2. Inyecta la conexión del rol migrador en `DATABASE_MIGRATION_URL` y ejecuta la migración desde la raíz del repositorio.

   ```sh
   node scripts/migrate-postgres.mjs
   ```

3. En la base `gisrcorp`, con el rol migrador, concede al servicio acceso a las tablas y secuencias que utiliza.

   ```sql
   GRANT USAGE ON SCHEMA gisrcorp TO gisrcorp_app;
   GRANT SELECT ON ALL TABLES IN SCHEMA gisrcorp TO gisrcorp_app;
   GRANT USAGE ON ALL SEQUENCES IN SCHEMA gisrcorp TO gisrcorp_app;
   GRANT INSERT, UPDATE ON gisrcorp.users, gisrcorp.wallets, gisrcorp.generation_jobs,
     gisrcorp.generation_attempts, gisrcorp.job_reports, gisrcorp.payment_orders,
     gisrcorp.transactional_mail TO gisrcorp_app;
   GRANT INSERT, UPDATE, DELETE ON gisrcorp.auth_tokens, gisrcorp.user_sessions,
     gisrcorp.auth_rate_windows TO gisrcorp_app;
   GRANT INSERT ON gisrcorp.policy_acceptances, gisrcorp.privacy_requests, gisrcorp.security_audit,
     gisrcorp.credit_ledger, gisrcorp.job_moderation_decisions, gisrcorp.job_moderation_actions,
     gisrcorp.payment_package_prices, gisrcorp.payment_transactions,
     gisrcorp.payment_webhook_events, gisrcorp.payment_vouchers TO gisrcorp_app;
   ```

4. Arranca la API y el worker con la conexión del rol de aplicación en `DATABASE_URL` y `DATABASE_APPLY_MIGRATIONS=false`. Este modo comprueba la versión y las huellas de migraciones al iniciar. Si hay migraciones pendientes, ejecuta primero el paso 2 con el rol migrador y revisa los permisos de cualquier tabla nueva.

## Permisos adicionales de GISRCORP Control

Después de migrar, concede al rol de aplicación lectura sobre el esquema y escritura mínima para Control. Conserva `control_entries` y `control_audit` sin permisos de actualización o eliminación para el servicio.

```sql
GRANT SELECT ON ALL TABLES IN SCHEMA gisrcorp TO gisrcorp_app;
GRANT INSERT ON gisrcorp.control_accounts, gisrcorp.control_entries, gisrcorp.control_audit,
  gisrcorp.control_documents, gisrcorp.control_imports, gisrcorp.control_bank_rows,
  gisrcorp.control_tax_rules, gisrcorp.control_tax_adjustments, gisrcorp.control_costs, gisrcorp.control_tax_calendar TO gisrcorp_app;
GRANT INSERT, UPDATE, DELETE ON gisrcorp.control_members TO gisrcorp_app;
GRANT INSERT, DELETE ON gisrcorp.control_recovery TO gisrcorp_app;
```

La copia del esquema incluye roles, libro, auditoría, vouchers y documentos. Conserva `ADMIN_TOTP_KEY` cifrada fuera del respaldo de base. [Recuperación administrativa](CONTROL_GUIDE.md#operación-privada)

## Permisos de Payments

Aplica la migración 009. El rol de instancia necesita lectura y escritura mínima en sesiones y revisiones, e inserción en los registros que conservan su historial.

```sql
GRANT SELECT ON ALL TABLES IN SCHEMA gisrcorp TO gisrcorp_app;
GRANT INSERT, UPDATE ON gisrcorp.payment_checkout_sessions, gisrcorp.payment_adjustments TO gisrcorp_app;
GRANT INSERT ON gisrcorp.payment_delivery_log, gisrcorp.payment_fee_rules,
  gisrcorp.payment_fee_quotes, gisrcorp.payment_settlements TO gisrcorp_app;
```

## Permisos de Billing

Aplica la migración 010 con el propietario del esquema. Concede acceso al rol del servicio según estas operaciones. Los artefactos, versiones y eventos se conservan sin permisos de actualización ni borrado para ese rol.

```sql
GRANT SELECT ON ALL TABLES IN SCHEMA gisrcorp TO gisrcorp_app;
GRANT INSERT, UPDATE ON gisrcorp.billing_issuers, gisrcorp.billing_series, gisrcorp.billing_documents,
  gisrcorp.billing_requests, gisrcorp.billing_obligations TO gisrcorp_app;
GRANT INSERT ON gisrcorp.billing_issuer_versions, gisrcorp.billing_rules, gisrcorp.billing_uit,
  gisrcorp.billing_buyer_profiles, gisrcorp.billing_choices, gisrcorp.billing_artifacts, gisrcorp.billing_events,
  gisrcorp.billing_expenses, gisrcorp.billing_tax_movements TO gisrcorp_app;
```

La base contiene metadatos e importes y conserva cifrados perfiles, datos del adquirente, solicitudes y archivos de prueba. Respalda `BILLING_DATA_KEY` por separado y usa el mismo secreto para restaurar y para todas las instancias del entorno. Verifica accesos de documento y hashes después de restaurar.

## Inicialización en Railway staging

La app declara `DATABASE_APPLY_MIGRATIONS=false` y usa una URI privada del rol `gisrcorp_app` con un pool de cuatro conexiones. El propietario aplica el SQL generado en la terminal privada del servicio Postgres. `node scripts/railway-staging.mjs sql` contiene la secuencia de migraciones, huellas, bloqueo de inicialización y concesiones del rol. El SQL verifica y registra la versión 011 de inventario audiovisual. El comando de predespliegue de la app queda vacío. [Secuencia exacta](RAILWAY_STAGING.md#preparar-postgresql-antes-del-primer-deploy)

## Respaldo y restauración

Programa una ventana de mantenimiento para un punto de recuperación que incluya la base y los videos. Detén las escrituras de la API y el worker, toma un inventario de objetos privados y respalda sus versiones o una copia cifrada. Si alguna generación todavía está en curso en un proveedor, registra su estado y verifica la cola antes de volver a abrir el servicio.

Configura los perfiles `gisrcorp-backup` y `gisrcorp-restore` de libpq con `PGSERVICE`, la CA y credenciales restringidas. El perfil de lectura necesita `USAGE` sobre el esquema y `SELECT` sobre sus tablas y secuencias. El perfil de restauración corresponde al propietario de una base vacía destinada a la recuperación.

```sh
umask 077
PGSERVICE=gisrcorp-backup pg_dump --schema=gisrcorp --format=custom \
  --no-owner --no-privileges --file=gisrcorp-pg.backup
pg_restore --list gisrcorp-pg.backup
PGSERVICE=gisrcorp-restore pg_restore --dbname='service=gisrcorp-restore' \
  --exit-on-error --single-transaction --no-owner --no-privileges gisrcorp-pg.backup
```

Prueba primero la recuperación en una base vacía y aislada con una versión de las herramientas PostgreSQL compatible. Restaura el almacenamiento privado en un destino aislado. El respaldo de PostgreSQL contiene metadatos de trabajo. Respalda por separado los objetos S3 o el directorio local de medios. Cifra y restringe los respaldos porque pueden contener datos personales y elementos de autenticación.

Antes de conectar la API a la copia restaurada:

- Aplica las concesiones del rol de aplicación a la base restaurada. Confirma que coincide la huella en `gisrcorp.schema_migrations`.
- En la copia, revoca sesiones y enlaces de autenticación anteriores según el procedimiento de recuperación del incidente. Con el rol propietario, `TRUNCATE gisrcorp.user_sessions, gisrcorp.auth_tokens` invalida las sesiones y los enlaces en esa copia. Tras aplicar las migraciones, retira los enlaces cifrados del correo restaurado y genera enlaces nuevos cuando corresponda.

  ```sql
  UPDATE gisrcorp.transactional_mail SET token_box = NULL, lease_id = NULL, lease_until = NULL,
    status = CASE WHEN status IN ('queued', 'sending') THEN 'expired' ELSE status END
    WHERE token_box IS NOT NULL;
  ```
- Compara recuentos, sumas de saldos, créditos reservados y estados de generación con la copia de origen. Verifica resultados privados con cuentas de prueba distintas y confirma que la cola recupera intentos interrumpidos.
- Comprueba la descarga de un voucher restaurado. Sus bytes y el registro de correo forman parte de la copia privada de PostgreSQL. Las claves de cifrado de enlaces se gestionan por separado.
- Guarda el respaldo anterior, los secretos y el punto de recuperación hasta validar la aplicación. Cambia las conexiones de producción después de esa validación y de la autorización de operación.

## Pruebas de integración

Ejecuta la prueba contra una base PostgreSQL local y aislada. La variable `GISRCORP_TEST_DATABASE_URL` debe apuntar a una cuenta con permisos para inicializar el esquema. La prueba crea datos sintéticos.

```sh
node --test tests/postgres.integration.mjs
```

Se comprobó en PostgreSQL 17 la aplicación del esquema, el arranque en modo de verificación, la idempotencia entre dos conexiones, la liquidación de créditos, la reversión de una transacción y el rechazo de acceso de otra cuenta. Un respaldo con `pg_dump` se restauró con `pg_restore` en otra base vacía y conservó las marcas de migración, los saldos, los trabajos completados y el historial de créditos. El rol restringido pudo operar la cola en esa copia y se verificó que carece de permiso para alterar el historial de créditos o de migraciones. La validación de un proveedor gestionado y de su continuidad ante fallos queda pendiente del entorno autorizado.

## Migraciones de la consolidación comercial

`012_commercial_wallet.sql` y `013_commercial_offers.sql` amplían el esquema con lotes, asignaciones, períodos de membresía, costos, permisos de personal y versiones de ofertas. Al iniciar con la opción de demo comercial se crea una marca persistente y se incorporan los saldos previos Standard, en la misma transacción. La escritura de PostgreSQL conserva su bloqueo transaccional, además de las restricciones de saldo y unicidad. Los movimientos anteriores, pagos, documentos y resultados permanecen en sus tablas de origen.

Se probó PostgreSQL 18.7 de Debian x86_64, incluida la actualización desde 11 migraciones a 13, la operación con `gisrcorp_app`, una copia con `pg_dump` y la restauración en otra base usando `pg_restore`. El rol operativo continúa sin DDL. Vuelve a aplicar el script de permisos después de una restauración con `--no-privileges`. Mantén el arranque de Railway con `DATABASE_APPLY_MIGRATIONS=false`. [Procedimiento de Railway](RAILWAY_STAGING.md#actualización-de-la-consolidación-comercial)
