# Costos de inferencia de video

El modo de demostración genera clips en la CPU disponible localmente. En esta etapa no se contrató GPU, almacenamiento externo ni transferencia. Los resultados del entorno local no estiman el costo de inferencia de un modelo de video.

## Variables para cotizar

| Variable | Unidad y fuente |
| --- | --- |
| GPU y precio de cómputo | Modelo, VRAM, modalidad RunPod, moneda y tarifa vigente de la instancia o worker. |
| Tiempo de reloj y tiempo facturado | Segundos de descarga, arranque, carga, inferencia, acabado e inactividad. Verifica redondeos y tiempo mínimo con la factura o contrato. |
| Almacenamiento y transferencia | GB-mes y tráfico utilizado con tarifa de la región. Asigna almacenamiento de caché por periodo y volumen entregado. |
| Operación | Moderación, procesamiento, comisión fija y porcentual, transferencias, reintentos, devoluciones y soporte. |
| Ingreso y margen | Precio pagado por clip tras descuentos, comisión, reembolsos y ajustes. La base contable, los impuestos y el tipo de cambio requieren validación del contador. |

Para un escenario, divide la suma de costos atribuibles del periodo entre los clips completados o los segundos entregados. Aplica un criterio uniforme a arranques, reintentos e inactividad aunque no hayan generado un clip. Usa unidades enteras mínimas o un cálculo decimal al convertir importes. Calcula margen como ingreso neto atribuible menos costo de prestación. Mantén aparte el saldo de créditos pendientes y el dinero cobrado.

La referencia comercial vigente es S/2 por un video de cinco segundos. Prevé precios configurables hasta 30 segundos y una tarifa independiente para extensiones futuras. El margen depende del costo medido, los reintentos, la inactividad y las comisiones. La demo conserva su tarifa de prueba.

## Costos del GPU Pod

| Modalidad | Costos que deben verificarse | Criterio de prueba |
| --- | --- | --- |
| RunPod Pods | Precio por hora, almacenamiento asociado, transferencia y tiempo encendido sin trabajos. | Medir una sesión con caché fría y otra con caché caliente. Incluir la parada y costos que continúan cuando el pod se detiene. |
| Equipo propio futuro | Compra, depreciación, electricidad, transmisión, mantenimiento, disponibilidad y atención de incidentes. | Medir consumo del sistema, rendimiento sostenido y tiempos de recuperación con el hardware real. |

Confirma la tarifa vigente del Pod y los cargos asociados antes de plantear el tope del piloto de una GPU. Un operador debe controlar presupuesto por periodo, GPU simultáneas y tiempo de inactividad antes de habilitar el procesamiento facturable. [Documentación de precios y facturación de Pods](https://docs.runpod.io/pods/pricing-and-billing) · [Autorización pendiente](OWNER_ACTIONS.md)
