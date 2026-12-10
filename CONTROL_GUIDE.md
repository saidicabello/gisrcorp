# GISRCORP Control

El portal privado vive en `/control/`. Una cuenta comercial no puede abrir el panel ni consultar su API. El acceso administrativo requiere pertenencia explícita a Control, correo verificado, contraseña y TOTP o un código de recuperación de un solo uso. El rol administrador del Estudio por sí solo no da permisos de Control.

## Operación privada

- El propietario tiene acceso general. Puede asignar los roles contador, técnico, soporte y moderador a administradores verificados con MFA. La interfaz no permite transferir ni retirar el rol propietario.
- Contador consulta finanzas, costo, tributación y comprobantes, registra asientos ordinarios y prepara conciliaciones. Las reversiones, reembolsos monetarios, contracargos, reconocimiento, ajustes, parámetros tributarios, cuentas contables y permisos requieren al propietario y un TOTP nuevo.
- Técnico registra y consulta costos y ve los estados de infraestructura. Soporte ve indicadores de cuentas comerciales sin correo ni contenido privado. Moderación consulta trabajos pendientes sin leer los prompts.
- Las sesiones administrativas duran dos horas en el servidor. El propietario puede revocar una sesión o todas. La auditoría de Control registra accesos exitosos y rechazados, cambios y exportaciones, con actor cuando está identificado. Tras tres intentos rechazados para una cuenta de Control verificada en 15 minutos, se encola un aviso por cuenta y día. La entrega se simula durante esta fase.
- Usa un código TOTP fresco al confirmar una operación sensible. Si acabas de iniciar sesión o confirmar otra acción, espera al siguiente código del autenticador.

La primera cuenta se prepara desde una terminal de confianza. El archivo de entrega debe estar fuera del checkout y se crea con permisos 0600. Transfiérelo solo mediante un canal privado.

```sh
node scripts/control-admin.mjs bootstrap propietario@example.test /ruta/privada/alta-control.txt
node scripts/control-admin.mjs recovery UUID /ruta/privada/nueva-recuperacion.txt
```

Los secretos TOTP nuevos se cifran con AES-256-GCM ligados a la cuenta. El primer inicio con TOTP migra un secreto anterior. Define `ADMIN_TOTP_KEY` con 32 bytes en base64url para réplicas. En una instancia local se genera `DATA_DIR/admin-totp.key`. Se necesita la misma clave para autenticar al restaurar. Resguárdala cifrada por separado, junto con los demás secretos operativos. El respaldo normal conserva los datos cifrados y revoca las sesiones en la copia. Los códigos de emergencia se almacenan como huellas y la rotación invalida los anteriores.

## Motor contable

Cada fila del libro contiene un importe entero positivo, una moneda y dos cuentas distintas. El mismo importe se carga y abona, con referencia, actor, fecha y origen. Este modelo de pares permite publicar movimientos balanceados sin depender de un cierre posterior. Los informes conservan PEN y USD separados. Para gastos USD se puede identificar el tipo de cambio manual en millonésimas, con fecha y fuente. El sistema no consulta tipos de cambio ni mezcla monedas en totales.

La recarga nueva registra la cuenta por cobrar a la pasarela contra la obligación por créditos. Conserva la acreditación del saldo, el voucher y el correo en la misma transacción. Los saldos operativos siguen en la cartera y el libro de créditos previo. Las recargas históricas sin asiento se detectan en conciliación y no se reconstruyen automáticamente.

El reconocimiento es una operación del propietario vinculada a una recarga. No se utiliza la cotización de un video como ingreso cobrado ni se presupone una equivalencia entre créditos y dinero. Los reembolsos monetarios y contracargos son registros internos, sin envío a una pasarela. Los movimientos compensatorios conservan el asiento original y el motivo. Las recargas se corrigen mediante sus operaciones autorizadas, con lo que se conserva el vínculo al pago y al voucher. El catálogo permite añadir cuentas. Los asientos de integración corresponden a partidas simples de dos cuentas.

Los gastos admiten proveedor, categoría, referencia, medio, fecha, descripción, origen y documento privado PDF de hasta 2 MiB. El dato estimado queda identificado y se excluye del resumen predeterminado. Los documentos se respaldan en la base privada. El CSV de extractos usa `fecha,referencia,importe_menor`, hasta 100 filas por lote y una moneda por lote. La previsualización calcula una huella. Confirmar valida la huella, detecta diferencias y no genera asientos automáticamente.

## Impuestos, costos y límites

- Las reglas preliminares se versionan por fecha. Se selecciona base de anticipos o ingresos reconocidos dentro de cada vigencia. La simulación admite tasa, tratamiento, inclusión en precio y ajustes. Un ajuste negativo exige un PDF justificativo. Valida con un contador peruano anticipos, asignación de créditos consumidos, transiciones entre criterios, créditos fiscales, contracargos, redondeos, conversiones y fechas antes de usar los reportes oficialmente.
- Los costos se alimentan con registros estimados, medidos o facturados. Se separan tiempo activo e inactivo, almacenamiento, comisiones y asignaciones. El margen utiliza el importe pagado informado para ese trabajo. El punto de equilibrio es una estimación a partir de los costos asignados y del margen medio positivo disponible. Hace falta acordar un método contable de imputación antes de usarlo comercialmente.
- El resumen presenta serie diaria. El libro pagina de 30 en 30. Algunos listados tienen límites operativos de 100, 200 o 1 000 registros. La API CSV/XLSX permite acotar fechas y moneda. Los filtros de categoría y origen aplican al libro y sus totales. Falta extender la paginación y los filtros a todas las secciones, incorporar series semanales y anuales agregadas, y ampliar el detalle del historial por cliente.
- Pendientes de una siguiente autorización incluyen automatizar la medición de infraestructura, conectar entregas reales de correo, conciliar bancos por integración, activar pasarelas y definir el proveedor de facturación electrónica. Esta fase produce reportes internos y estimaciones con datos sintéticos.

[API](API_DOCUMENTATION.md) · [Recuperación](POSTGRESQL.md) · [Pruebas](TEST_REPORT.md)
