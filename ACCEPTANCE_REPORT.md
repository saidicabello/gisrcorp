# Informe de aceptación de la entrega local

GISRCORP dispone de una aplicación local de demostración en `development/gisrcorp`, creada desde `5968228`. La rama incluye el historial recuperado con `aa3dbb7` y mantiene separadas la portada histórica de demostración y la experiencia de video en `/studio/`.

La aceptación local incluye la instalación desde el lock, la compilación, 40 pruebas automatizadas de Node.js y seis recorridos en Chromium. La interfaz se comprobó en cinco anchos de pantalla. El flujo de video en Chromium pasó desde crear una cuenta hasta reproducir, descargar y retirar un MP4 privado.

| Hito | Resultado de esta entrega |
| --- | --- |
| Recuperación y base técnica local | Comprobadas con Git, instalación npm, compilación Vite y ejecución de la API Node.js con SQLite. |
| Video simulado de extremo a extremo | Una persona puede crear y verificar una cuenta local, confirmar una solicitud, consultar el progreso y descargar el MP4 privado. FFmpeg genera clips sintéticos de cinco segundos a 24 FPS en cinco relaciones de aspecto. El clip indica que es una demostración. |
| Créditos y cola | La reserva, el consumo y las devoluciones son transaccionales. Se probaron reintentos, leases, recuperación tras reiniciar, rechazo de duplicados y límites de cola. |
| Privacidad y moderación local | La API aísla historias y archivos por cuenta, retira medios vencidos o eliminados y registra solicitudes de privacidad. El filtro preliminar retiene o rechaza algunas solicitudes, con revisión administrativa y registro de reportes. |
| Recarga y conciliación de prueba | Las órdenes y confirmaciones firmadas del simulador se probaron con precios versionados, acreditación idempotente y exportación CSV administrativa. |
| Recuperación local | Se probó un respaldo de SQLite con un MP4 real de demostración y su restauración en un directorio nuevo con revocación de sesiones. |
| RunPod, ComfyUI y biblioteca Hugging Face | Hay adaptadores con pruebas de contrato simuladas, una herramienta de inventario de metadatos y un diagnóstico local para equipos propios. El endpoint GPU, el workflow, los modelos, las licencias y el inventario privado requieren validación. |
| Pasarela externa y SUNAT | Activación posterior a confirmar la empresa, el proveedor, las credenciales de sandbox, el tratamiento tributario y la autorización. Los reportes de la demo expresan importes simulados. |
| Staging y producción | Las instrucciones, los controles de configuración y el flujo de integración continua están preparados. La configuración de Git en esta rama deshabilita el despliegue en Vercel. La prueba de staging, los cambios de infraestructura y cualquier lanzamiento requieren autorización. |

## Alcance que queda para una versión comercial

El producto aún requiere correo de verificación real, pasarela externa, gestión de reembolsos y contracargos, comprobantes, roles operativos diferenciados, proceso de atención de privacidad y políticas aprobadas. La ejecución de IA requiere un workflow y un modelo licenciados, moderación de referencias y resultados, almacenamiento privado compartido y un piloto autorizado. El presupuesto, el costo por segundo de video y el rendimiento de una GPU se estimarán con resultados de ese piloto.

Consulta el [informe de pruebas](TEST_REPORT.md), los [datos medidos con FFmpeg](BENCHMARK_REPORT.md) y las [intervenciones del propietario](OWNER_ACTIONS.md).
