# Consolidación comercial de GISRCORP

## Auditoría inicial

Base `9690dd7` de `development/gisrcorp`. La rama remota coincidía con el checkout. Ya había tres cambios locales de documentación sobre la validación anterior de PostgreSQL. Se conservaron por separado. La auditoría revisó los puntos de entrada de Studio, Control y Payments, la cartera y sus movimientos, la autenticación y los perfiles de Control, la cola con leases, los adaptadores, las once migraciones históricas y los scripts de staging y recuperación. La ejecución inicial de `npm test` aprobó 75 casos y omitió el caso que requiere PostgreSQL.

| Hallazgo | Resolución |
| --- | --- |
| Studio y Control consultaban configuraciones distintas para un mismo video | `/config`, `/quote` y `/control/settings` reutilizan la política elegida al iniciar el servidor. |
| La cartera agregada no distinguía procedencia, prioridad o vencimientos | Lotes y asignaciones transaccionales con un movimiento agregado compatible para el historial, las referencias de pago y los asientos. |
| La cola impedía duplicaciones mediante leases, pero carecía de prioridad financiada | El tipo se deriva de la reserva validada. La racha por proveedor es persistente y la selección respeta el turno por cuenta. |
| Un rol empresarial podía conservar el acceso global de Studio por el rol general `administrator` | Studio consulta una capacidad efectiva. Un rol empresarial recibe solo sus facultades. El operador de Studio queda limitado a operaciones. |
| Los gráficos podían mostrar valores de categoría como índices | Los ejes de categorías usan las etiquetas que recibió el componente, incluso en gráficos horizontales. |
| El arranque de Railway exige que las huellas de migración coincidan | Las migraciones 001 a 011 conservan sus huellas. La 012 prepara cartera, costos y personal. La 013 versiona la visibilidad y las condiciones de las ofertas. |

## Activación de la simulación

Usa `COMMERCIAL_DEMO_V2=true` con `VIDEO_PROVIDER=mock` en una base de demo propia. Para probar desde el checkout con SQLite y una base nueva:

```sh
npm run build
COMMERCIAL_DEMO_V2=true VIDEO_PROVIDER=mock DATA_DIR=.gisrcorp-data/commercial-demo PORT=3000 npm start
```

`DATA_DIR` contiene datos privados. Usa una ruta ignorada por Git o fuera del checkout. Una vez activada la cartera nueva, la base conserva la marca de activación y requiere seguir operando con el mismo modo. Escoge una base de prueba para explorar la activación. La guía de Railway explica la secuencia autorizada para un entorno existente. [Actualización y reversión](RAILWAY_STAGING.md#actualización-de-la-consolidación-comercial)

## Catálogo de demostración

- HD a 24 FPS. 16:9 a 1280 × 720, 9:16 a 720 × 1280, 3:4 a 720 × 960, 4:3 a 960 × 720 y 1:1 a 720 × 720. Los resultados históricos con 2:3 y 3:2 siguen disponibles para su titular dentro de su retención.
- Duraciones de 5, 10, 15, 20, 25 y 30 segundos. Consumos respectivos de 2, 5, 9, 14, 20 y 27 créditos. Referencia nominal Standard de S/1 por crédito y Priority de S/1.50. Las extensiones simuladas agregan un crédito al costo del tramo adicional y admiten hasta 60 segundos totales. Requieren la misma proporción y una fuente verificable del titular. FFmpeg concatena un tramo de prueba y conserva el archivo original.
- Siete recargas Standard y seis Priority. Los créditos de las recargas nuevas carecen de vencimiento. Cada precio y estado de oferta tiene una versión y un motivo auditado. Las órdenes creadas conservan sus importes y condiciones al pagar, incluso si la oferta cambió.
- Free, Plus, Pro, Creator y Studio. La activación de un plan pagado requiere una orden confirmada por el simulador. Control puede editar el precio, la asignación diaria por tipo, el límite de cola, la retención y los beneficios declarados. Los descuentos y el soporte preferencial se guardan como condiciones de simulación para evaluar el costo de la propuesta. El checkout mantiene el precio publicado y el soporte conserva su flujo existente.

## Cartera, calendario y cola

Los saldos agregados existentes pasan a Standard heredados al activar la cartera. La apertura conserva cantidad e historial. Como los saldos preexistentes eran fungibles, el saldo de apertura carece de atribución a compras concretas. Una reserva preexistente se liquida con el código anterior y cualquier crédito devuelto queda etiquetado como heredado. Las devoluciones monetarias de membresías o compras anteriores a la apertura requieren revisión. Una devolución de una recarga nueva descuenta únicamente el lote de esa orden, si tiene saldo suficiente.

El período de cada día dura 24 horas desde la activación y utiliza UTC para el cálculo. Studio muestra horas de Lima. La reserva consume primero el día activo. El usuario puede autorizar días futuros y elegir uno específico o dejar que se seleccione el próximo. Con autorización de la persona usuaria se pueden combinar créditos ajenos a la membresía del mismo tipo. El GET de cuenta presenta el saldo disponible por tipo y el saldo futuro por separado. La huella de cotización permite rechazar una reserva cuya asignación difiere de la aprobada en Studio.

Los días futuros se registran una sola vez. Los créditos sin reservar de días anteriores caducan al consultar, sin depender de cron. Una reserva aceptada se mantiene mientras se procesa. Si se libera luego de vencer el lote, la operación conserva su historial y concede una ventana de reintento de 24 horas. El importe y el consumo del trabajo se guardan en la generación. La cola usa tres turnos Priority antes de dar preferencia a Standard, salvo antigüedad. Los trabajos activos continúan hasta su liquidación. Los planes regulan el número de solicitudes simultáneamente pendientes por usuario. El límite global y la recuperación tras fallos reutilizan la cola existente.

La renovación anticipada exige que los días activos y futuros ya estén agotados y sin reservas de ese período. La confirmación cierra el período anterior y abre otros 30 días. La compra normal comienza una vez confirmado el pago. El simulador bloquea órdenes de membresía pendientes duplicadas. El límite, retención y asignaciones se leen de las condiciones contratadas. La retención se guarda por trabajo al aceptarlo, por lo que la renovación, el cambio de versión y el vencimiento del plan conservan el plazo de videos anteriores.

## Rentabilidad y capacidad

Control calcula el costo del uso completo de cada oferta. Exige tiempos de preparación e inferencia por proporción, duración y operación. El cálculo usa el peor costo por crédito entre los escenarios permitidos, contempla reintentos y baja utilización, añade almacenamiento, transferencia, procesamiento, infraestructura, soporte, beneficios y contingencia. Registra cada versión de costos con su procedencia. Los importes usan céntimos y aritmética entera. El ingreso neto descuenta el impuesto incluido, la comisión porcentual y fija, y la provisión por reembolsos y contracargos. El margen divide el resultado por el ingreso neto. El informe calcula el precio mínimo y un límite conservador de descuento. Un escenario incompleto o estimado falta por validar. El costo base de GPU se introduce en USD y se convierte con un tipo de cambio registrado. La comisión introducida debe representar la deducción total del procesador.

La capacidad declarada corresponde a los segundos de disponibilidad por GPU en 30 días, antes de descontar la utilización del escenario. Las obligaciones incluyen los saldos utilizables, futuros y reservados. La capacidad es una estimación y considera que los clientes pueden adelantar sus beneficios. El informe permite al propietario pausar una oferta **de prueba** desde su ficha. En esta fase la venta real queda bloqueada, incluso con un escenario favorable. Sin telemetría real tampoco se informa un tiempo de espera contractual.

## Permisos y operación

El propietario mantiene Control, Studio y la aprobación con TOTP. Soporte conserva la ficha del cliente bajo permisos de backend. Contabilidad, Infraestructura y Moderación conservan sus ámbitos privados. El operador de Studio tiene acceso al resumen operativo y moderación, con conciliación, precios y libros restringidos. El propietario puede buscar cuentas por correo, asignar o retirar roles de las cuentas verificadas con MFA y consultar la auditoría. El cambio de un cargo existente o su revocación invalida las sesiones anteriores. Las cuentas sin cargo pierden acceso global una vez inicializado el propietario de Control. Antes de esa inicialización se conserva el administrador local de demostración.

Las nuevas cuentas de personal se preparan con el procedimiento privado existente de alta administrativa con TOTP y luego se asignan desde Control. Los procedimientos de recuperación del propietario permanecen en la [guía de staging](RAILWAY_STAGING.md). Para retirar una cuenta administrativa de ejemplo, confírmala por correo en Seguridad, conserva el propietario y aplica **Sin rol** a la cuenta de ejemplo. Verifica con esa cuenta que Control y `/api/v1/admin/overview` rechazan el acceso. El historial y la cuenta permanecen disponibles para auditoría.

## Alcance pendiente y decisiones del propietario

- Validar en la GPU autorizada dimensiones, tiempos, fallos, costos y continuidad de extensión por cada workflow. La extensión demostrada usa concatenación mock. El resultado y la relación con su fuente quedan registrados.
- Aprobar configuración económica, presupuesto promocional y capacidad real antes de habilitar ventas. La protección calcula el riesgo de ofertas en los escenarios definidos. La aplicación mantiene las ventas reales bloqueadas.
- Quedan pendientes la edición directa de tarifas de generación y resoluciones desde Control, los cupones y descuentos aplicados al checkout, las invitaciones de personal con enlace de alta, la gestión de renovación automática, los upgrades prorrateados y reportes detallados de consumo por campaña o beneficio. El cambio a un plan distinto se admite al renovar cuando el período anterior es elegible.
- La contabilidad conserva la obligación por créditos al confirmar el cobro. El reconocimiento por membresía, la caducidad y las devoluciones complejas requieren criterios validados. La emisión fiscal continúa en simulación.
- La comprobación de recuperación restauró PostgreSQL por separado y usó un directorio de prueba para claves y datos privados. La política del Bucket real, su recuperación integral y las mediciones de RunPod quedan para el entorno autorizado.

[API y permisos](API_DOCUMENTATION.md#consolidación-comercial-simulada) · [Pruebas](TEST_REPORT.md#consolidación-comercial) · [Procedimiento de Railway](RAILWAY_STAGING.md#actualización-de-la-consolidación-comercial)
