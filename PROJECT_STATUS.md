# Estado de GISRCORP

## Fase actual

Demostración local verificada en `development/gisrcorp`. La rama parte de `5968228` e incluye el commit recuperado `aa3dbb7`. La primera entrega combina la base tecnológica con un flujo de video simulado para validar el producto, la contabilidad de créditos y la recuperación de trabajos sin servicios facturables.

## Desarrollo local

- Portada y componentes visuales heredados. Estudio independiente en `/studio/`. Tailwind, Font Awesome y las fuentes Fontsource se compilan desde dependencias locales.
- API de cuenta, aceptación de la política de demostración, acceso y recuperación locales, sesiones y rol administrativo con MFA. La verificación inicial muestra un enlace de desarrollo y la recuperación escribe en la bandeja privada local.
- Cotización, cola asíncrona, estados de trabajo, reserva y devolución de créditos y archivo privado asociado a la cuenta. FFmpeg crea cinco formatos MP4 H.264 de cinco segundos a 24 FPS. Se distinguen las salidas simuladas.
- Órdenes y callbacks de pago de demostración, paquetes de referencia y exportación CSV protegida de conciliación. Los importes son de prueba.
- Adaptadores de infraestructura para validación local de contratos, inventario de modelos y guía para staging y equipos propios. La aplicación arranca con el proveedor simulado.
- Revisión administrativa de solicitudes retenidas y cierre de reportes de prueba. El servidor registra quién toma la decisión y su motivo.
- Copias verificadas de SQLite y videos vigentes, restauradas en otro directorio con revocación de sesiones y enlaces de recuperación anteriores.

## Pruebas y resultados

La instalación limpia y la compilación terminaron correctamente. Pasaron 40 pruebas de Node.js y seis de Chromium, incluida la revisión adaptable de la portada y el estudio en cinco anchos. La portada actual sirve sus fuentes e iconos localmente. La evidencia está en el [informe de pruebas](TEST_REPORT.md), la [auditoría de recuperación](RECOVERY_AUDIT.md) y los [benchmarks](BENCHMARK_REPORT.md).

## Git

El commit local `5895f5f` incorpora el estudio, la API y el simulador. El commit `3973176` ajusta el panel flotante recuperado para pantallas pequeñas y prueba ambos tamaños. La aceptación queda registrada en el commit de estos informes. El repositorio remoto verificado apunta a `593fe2f` en `main` y a `5968228` en `recovery/legacy-project`.

## Pendientes y riesgos abiertos

| Hito pendiente | Dependencia |
| --- | --- |
| Inventario original, licencia comercial y workflow de video real | Consulta autorizada a RunPod y Hugging Face. Revisión de versiones y licencias. |
| Rendimiento, costos por segundo y selección de GPU | Presupuesto y tamaño de piloto aprobados. Registro de calidad, arranque, inferencia, tiempos y factura. |
| Correo y pagos externos de sandbox | Accesos de prueba y confirmación de la pasarela para el producto. |
| Moderación comercial, retención y protección de datos | Definición de políticas, pruebas de casos dudosos, validación de resultados, revisión humana, denuncias y apelaciones. |
| Operación en varias instancias, almacenamiento y restauración remotos | Persistencia compartida, pruebas de carga, copias y restauración verificadas en staging. |
| Puesta en marcha comercial | Entidad peruana, revisión legal y tributaria, términos y privacidad, autorización de publicación, cobros y cambios de infraestructura. |

## Próxima acción

Inventariar los recursos existentes de RunPod y Hugging Face con permisos de lectura. Después de verificar las licencias y acordar presupuesto y accesos, el piloto usará un único workflow versionado en un entorno de pruebas. La aplicación local y su código están disponibles para revisión. [Acciones del propietario](OWNER_ACTIONS.md)
