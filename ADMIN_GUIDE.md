# Administración local

## Cuenta administrativa de prueba

Ejecuta este comando en el mismo entorno y con el mismo `DATA_DIR` que usa la aplicación.

```sh
npm run admin:create -- responsable@example.test
```

La herramienta pide la contraseña de forma interactiva. Usa un autenticador TOTP con la URI de aprovisionamiento que muestra el terminal. Custodia esa URI como un secreto porque permite generar códigos de acceso. El inicio de sesión administrativo requiere el segundo factor.

## Lectura operativa y financiera

Inicia sesión en [el estudio local](http://localhost:3000/studio/) con esa cuenta para revisar el panel. El resumen operativo y financiero usa la API protegida. Las cifras surgen de trabajos, monederos y órdenes de prueba. Interpreta por separado los importes en PEN, los créditos disponibles, los créditos reservados y los consumos de demostración.

El panel permite exportar una conciliación CSV de demostración. Registra un motivo para los cambios de precio y créditos de cada paquete. Un cambio crea una versión nueva y conserva el precio registrado en órdenes anteriores. En moderación, puedes rechazar una solicitud retenida o cerrar un reporte y registrar el motivo. Las solicitudes de privacidad se reciben para revisión administrativa.

La cola admite clips simulados en formatos predefinidos. Ante un fallo, comprueba la disponibilidad de `ffmpeg` y `ffprobe`, el espacio libre y el estado del directorio de datos, y revisa el trabajo y su movimiento de créditos antes de volver a intentar. Efectúa cualquier ajuste futuro mediante movimientos compensatorios auditables.

## Incidentes vinculados a datos o pagos

Detén la admisión del entorno afectado si hay riesgo de datos o saldos inválidos. Conserva la referencia de Git, la hora UTC y los identificadores técnicos de la operación. Si tomas una copia, protégela y usa una segunda copia para las pruebas. Contrasta órdenes, movimientos de saldo y trabajos mediante identificadores antes de concluir que hubo un cobro o una devolución. Usa la [guía de recuperación](DEPLOYMENT_GUIDE.md) y registra solo los datos necesarios.

Los importes de sandbox son simulados. La conciliación oficial de una futura pasarela, impuestos, reembolsos y comprobantes SUNAT requieren los datos y las validaciones indicados en [las acciones del propietario](OWNER_ACTIONS.md).
