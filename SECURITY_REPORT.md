# Seguridad y privacidad

La versión local permite trabajar con datos sintéticos en un solo equipo. Su alcance operativo y las pruebas ejecutadas se registran en [el estado](PROJECT_STATUS.md) y [el informe de pruebas](TEST_REPORT.md).

`npm audit --json` terminó con código de salida 0 y cero avisos de vulnerabilidad en las dependencias declaradas del proyecto. El lock actualizado instala Vite 8.4.2. La revisión de amenazas y los controles del entorno desplegado se registran por separado en esta guía.

## Límites de confianza

| Entrada o activo | Diseño de desarrollo | Validación pendiente para operación comercial |
| --- | --- | --- |
| Cuenta, contraseña y sesión | Autenticación y autorización en el servidor, cookie del mismo origen, derivación de contraseña con `scrypt` y MFA para administración. El alta devuelve un enlace único de verificación de prueba y la bandeja privada almacena enlaces de recuperación. | Entrega por correo al titular, revisión de revocación y recuperación, controles de riesgo y auditoría de cuentas privilegiadas. |
| Infraestructura GPU | Los controles del estudio definen parámetros admitidos. Los clips de prueba proceden de un proveedor local. | Revisar workflows y nodos por revisión, canal privado, credenciales por servidor, límites de red, identidad y aislamiento del trabajador. |
| Trabajos y créditos | La API valida propiedad de los recursos, costo, saldo y transiciones en el servidor. Los datos financieros usan unidades enteras. | Ejecutar pruebas de carga y concurrencia en staging y revisar las operaciones de compensación comercial. |
| Solicitudes y medios | Preselección de texto en el flujo local, clips sintéticos acotados y archivos de salida en un directorio privado. | Moderación de referencias y resultados con revisión humana, denuncia y apelación. Probar validación de contenido, cifrado, caducidad y borrado. |
| Pagos | El sandbox local usa órdenes y callbacks de prueba. | Validar identidad del comercio, firma y verificación oficial ante pasarela, conciliación, reembolsos, contracargos y gestión de incidentes. |
| Dependencias y contenido público | Inventario de licencias, fuentes e iconos empaquetados y política de contenido de origen propio. La portada permite manejadores de eventos HTML heredados mediante `script-src-attr`. | Auditar política de contenido, protección de datos y accesibilidad con la configuración desplegada. |

## Condiciones abiertas

- Las reglas de moderación local limitan una demostración de texto. Se requiere evaluación específica de falsos positivos y negativos, casos ambiguos, resultados sospechosos, política versionada y canales de revisión. La confirmación de edad histórica de la portada se guarda en el navegador.
- Los respaldos pueden contener hashes de contraseña, secretos TOTP administrativos, marcas de sesión, datos financieros de prueba, correos y archivos de video. Usa almacenamiento de respaldo privado y cifras o cuentas sintéticas. La cola local retiene archivos por 30 días de forma predeterminada. Confirma el periodo comercial y qué metadatos quedan registrados tras el borrado de un video.
- El lanzamiento requiere una revisión de amenazas, auditoría de controles en el entorno desplegado y pruebas de restauración. Revisa transporte entre API, base de datos, pasarela y GPU, y los límites de acceso a los registros.
- Los materiales del proyecto tienen distintos titulares y licencias. Revisa la procedencia de cada recurso y de cada modelo antes de aprobarlo para generación comercial. [Inventario de licencias](LICENSE_INVENTORY.md)
