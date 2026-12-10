# Estado de GISRCORP

## Fase actual

Demostración verificada en `development/gisrcorp`, con la recuperación visual integrada y la portada optimizada. La rama parte de `5968228` e incluye el commit recuperado `aa3dbb7`. El estudio conserva el flujo de video simulado, los créditos y la recuperación de trabajos.

La rama local `development/restore-visual-assets`, derivada de `14f407b`, incorpora 24 imágenes de las galerías públicas y el logotipo a partir del ZIP del propietario. Las variantes restringidas conservan sus marcadores. [Inventario de restauración](ASSET_RESTORATION_REPORT.md)

## Desarrollo local

- Portada y componentes visuales heredados. Estudio independiente en `/studio/`. Tailwind, Font Awesome y las fuentes Fontsource se compilan desde dependencias locales.
- Las 51 posiciones de galería de `c9687d1` usan marcadores abstractos hasta disponer de recursos aprobados. Los ciclos verticales duran 38 s hacia arriba y la franja horizontal 45 s hacia la izquierda.
- La portada ofrece los niveles Bajo, Medio y Alto, respeta el movimiento reducido y pausa los bucles fuera de la vista y en pestañas inactivas.
- API de cuenta, aceptación de la política de demostración, acceso y recuperación locales, sesiones y rol administrativo con MFA. La verificación inicial muestra un enlace de desarrollo y la recuperación escribe en la bandeja privada local.
- Cotización, cola asíncrona, estados de trabajo, reserva y devolución de créditos y archivo privado asociado a la cuenta. FFmpeg crea cinco formatos MP4 H.264 de cinco segundos a 24 FPS. Se distinguen las salidas simuladas.
- Órdenes y callbacks de pago de demostración, paquetes de referencia y exportación CSV protegida de conciliación. Los importes son de prueba.
- Adaptadores de infraestructura para validación local de contratos, inventario de modelos y guía para staging y equipos propios. La aplicación arranca con el proveedor simulado.
- Revisión administrativa de solicitudes retenidas y cierre de reportes de prueba. El servidor registra quién toma la decisión y su motivo.
- Copias verificadas de SQLite y videos vigentes, restauradas en otro directorio con revocación de sesiones y enlaces de recuperación anteriores.

## Pruebas y resultados

Terminaron correctamente la compilación Vite, las 43 pruebas de Node.js y los diez casos de Chromium, incluido el caso de Explorar verificado por separado tras ajustar sus controles accesibles. En seis escenas de portada, Chromium con SwiftShader pasó de 1,96–2,55 a 60,00 callbacks de animación por segundo. El intervalo p95 pasó de 416,7–1150,0 ms a 16,7–16,8 ms. Los tres niveles gráficos se midieron también en el inicio móvil emulado. Queda pendiente medir equipos físicos. [Informe comparativo](PERFORMANCE_REPORT.md) · [Informe de pruebas](TEST_REPORT.md)

## Git

El commit `5895f5f` incorpora el estudio, la API y el simulador, y `df0caf8` documenta su aceptación. El commit `dc934b1` integra los metadatos de `recovery/visual-assets` en `c9687d1` y optimiza la portada. Las referencias verificadas de `main` y `recovery/legacy-project` son `593fe2f` y `5968228`. La configuración de desarrollo deshabilita el despliegue automático en Vercel.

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

Verificar la fluidez en la RTX 4060 y en el celular mediante la vista privada del puerto 3000. Inventariar los recursos existentes de RunPod y Hugging Face con permisos de lectura. Después de verificar licencias, presupuesto y accesos, el piloto usará un único workflow versionado en un entorno de pruebas. [Acciones del propietario](OWNER_ACTIONS.md)
