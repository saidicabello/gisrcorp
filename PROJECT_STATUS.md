# Estado de GISRCORP

## Fase actual

Demostración verificada en `development/gisrcorp`, con la recuperación visual integrada y la portada optimizada. La rama parte de `5968228` e incluye el commit recuperado `aa3dbb7`. El estudio conserva el flujo de video simulado, los créditos y la recuperación de trabajos.

La restauración visual y la optimización del rendimiento están aprobadas. `development/gisrcorp` es la base principal de desarrollo e incorpora `e633db1` mediante avance rápido. La portada incluye 24 imágenes restauradas y el logotipo. Los recursos gráficos pendientes se revisarán al final del proyecto. [Inventario de restauración](ASSET_RESTORATION_REPORT.md)

## Desarrollo local

- Portada y componentes visuales heredados. Estudio independiente en `/studio/`. Tailwind, Font Awesome y las fuentes Fontsource se compilan desde dependencias locales.
- Se conservan las 51 posiciones de galería de `c9687d1`, incluidas las 27 posiciones restringidas con marcadores. Los ciclos verticales duran 38 s hacia arriba y la franja horizontal 45 s hacia la izquierda.
- La portada ofrece los niveles Bajo, Medio y Alto, respeta el movimiento reducido y pausa los bucles fuera de la vista y en pestañas inactivas.
- API de cuenta, aceptación de la política de demostración, acceso y recuperación locales, sesiones y rol administrativo con MFA. La verificación inicial muestra un enlace de desarrollo y la recuperación escribe en la bandeja privada local.
- Cotización, cola asíncrona, estados de trabajo, reserva y devolución de créditos y archivo privado asociado a la cuenta. FFmpeg crea cinco formatos MP4 H.264 de cinco segundos a 24 FPS. Se distinguen las salidas simuladas.
- Órdenes y callbacks de pago de demostración, paquetes de referencia y exportación CSV protegida de conciliación. Los importes son de prueba.
- Adaptadores de infraestructura para validación local de contratos, inventario de modelos y guía para staging y equipos propios. La aplicación arranca con el proveedor simulado.
- Revisión administrativa de solicitudes retenidas y cierre de reportes de prueba. El servidor registra quién toma la decisión y su motivo.
- Copias verificadas de SQLite y videos vigentes, restauradas en otro directorio con revocación de sesiones y enlaces de recuperación anteriores.

## Pruebas y resultados

La restauración `e633db1` pasó la compilación Vite, 44 pruebas de Node.js y 10 de Chromium. Tras integrarla, se verificó que el código y los recursos son idénticos a los de esa revisión y se ejecutaron pruebas focalizadas de galerías y presets. En seis escenas de portada, Chromium con SwiftShader pasó de 1,96–2,55 a 60,00 callbacks de animación por segundo. El intervalo p95 pasó de 416,7–1150,0 ms a 16,7–16,8 ms. Los tres niveles gráficos se midieron también en el inicio móvil emulado. Queda pendiente medir equipos físicos. [Informe comparativo](PERFORMANCE_REPORT.md) · [Informe de pruebas](TEST_REPORT.md)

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

Inventariar la configuración anterior de RunPod y el repositorio de Hugging Face en modo lectura. Con ese inventario se elegirá un workflow reproducible y se cotizará un piloto en un GPU Pod. El arranque del Pod y cualquier gasto requieren autorización posterior. [Guía de integración](DEPLOYMENT_GUIDE.md#preparar-runpod-y-comfyui) · [Accesos del propietario](OWNER_ACTIONS.md)

## Decisiones vigentes para la integración real

- Generación de video exclusivamente. RunPod GPU Pods como única modalidad alojada, con una GPU inicial y un máximo de dos GPU simultáneas.
- Salida HD en 3:4, 4:3, 9:16, 16:9 y 1:1. Se validarán las dimensiones y restricciones del workflow antes del piloto.
- Referencia de S/2 por cinco segundos. Duraciones de hasta 30 segundos con precios configurables. La extensión de un video existente queda para una etapa futura, con cotización y cobro separados.
- HP RTX Spark como worker futuro opcional. Inventario por metadatos y descarga selectiva de modelos desde `saidi123zxc/mis-modelos-comfy`.
- La demo conserva su configuración actual. El perfil y la tarifa nuevos se aplicarán en el trabajo de integración real.
