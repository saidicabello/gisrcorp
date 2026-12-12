# Estado de GISRCORP

## Fase actual

Demostración verificada en `development/gisrcorp`, con la recuperación visual integrada y la portada optimizada. La rama parte de `5968228` e incluye el commit recuperado `aa3dbb7`. El estudio conserva el flujo de video simulado, los créditos y la recuperación de trabajos.

La restauración visual y la optimización del rendimiento están aprobadas. `development/gisrcorp` es la base principal de desarrollo e incorpora `e633db1` mediante avance rápido. La portada incluye 24 imágenes restauradas y el logotipo. Los recursos gráficos pendientes se revisarán al final del proyecto. [Inventario de restauración](ASSET_RESTORATION_REPORT.md)

## Diseño visual V2 · Rama independiente

`design/gisrcorp-visual-v2` integra la portada cinematográfica, los controles gráficos de Studio, la navegación comercial por vistas, el calendario rediseñado, la biblioteca y el tratamiento empresarial de Control. El catálogo y los datos siguen viniendo de los servicios existentes. Las comprobaciones se ejecutaron localmente con datos sintéticos. [Propuesta e inventario](VISUAL_V2_REVIEW.md) · [Validación](TEST_REPORT.md#rediseño-visual-v2)

## Consolidación comercial

Se integró un catálogo compartido para Studio y Control, con cartera Standard y Priority por lotes, recargas, membresías de 30 días, reservas por procedencia, consumo anticipado, renovación voluntaria, cola con prioridad y extensión simulada. Control versiona ofertas y costos con TOTP y separa facultades empresariales del acceso global de Studio. La cartera nueva se habilita explícitamente con `COMMERCIAL_DEMO_V2=true` y el proveedor mock. Las ventas reales permanecen bloqueadas.

Se ensayaron las migraciones 012 y 013 desde la base anterior en PostgreSQL 18.7 y se restauró una copia en una base independiente. Queda pendiente la activación en Railway, así como las mediciones de GPU y las decisiones comerciales indicadas en el informe. [Alcance](COMMERCIAL_CONSOLIDATION.md) · [Pruebas](TEST_REPORT.md#consolidación-comercial) · [Actualización](RAILWAY_STAGING.md#actualización-de-la-consolidación-comercial)

## Fase 5 · Railway staging

El Dockerfile de Railway transfiere los archivos de ejecución con `COPY --from` y usa instrucciones compatibles con la restricción de montajes reportada. La imagen se verificó en un entorno local aislado. El propietario confirmó las 11 migraciones aplicadas en PostgreSQL 18.7, el rol operativo configurado y 20 variables registradas en staging. [Prueba focalizada](TEST_REPORT.md#compatibilidad-del-dockerfile-con-railway)

El perfil de staging exige PostgreSQL privado con rol limitado, migraciones verificadas, acceso HTTPS protegido, secretos persistentes y simuladores. El Bucket admite direccionamiento virtual y por ruta. Control muestra latencias y estado de conexión medidos, uso de memoria del proceso, migraciones, cola y bytes de videos verificados. Las métricas del proveedor y la última copia quedan en estado no disponible hasta contar con evidencia.

Se probó PostgreSQL 17 local con S3 emulado, restauración de una copia y preservación de comprobantes al reemplazar el directorio local. El propietario indicó que desactivó los despliegues automáticos. El primer despliegue queda pendiente de autorización y de verificar durante el arranque la conexión privada y las referencias de staging. [Guía de Railway](RAILWAY_STAGING.md) · [Pruebas](TEST_REPORT.md#fase-5--railway-staging)

## Fase 4 · GISRCORP Billing

Facturación de prueba integrada al Estudio, Payments y Control. Se implementaron perfiles fiscales cifrados e independientes, versiones, series, correlativos, reglas RMT, UIT, cola y documentos PDF/XML internos, notas vinculadas, solicitudes de corrección, gastos, calendario y reportes. La vista privada preserva la demo previa y añade 18 documentos sintéticos. La migración 010 conserva las órdenes, vouchers y asientos históricos.

La situación del propietario sigue registrada como una decisión pendiente de formalizar. El software mantiene bloqueada la emisión real. Las fuentes SUNAT y oficiales no pudieron abrirse por el proxy de la sesión. La autoridad, el contador y el canal elegido deberán verificar acogimiento, tasas, momento de emisión, firma, catálogos, CDR y registros exigidos. [Guía de Billing](BILLING_GUIDE.md) · [Matriz de fuentes](BILLING_SOURCES.md)

## Fase 3 · GISRCORP Payments

El Estudio ofrece checkout simulado con los seis paquetes existentes y tres métodos ficticios. Payments conserva la cotización del servidor, verifica el ciclo de pago y confirma cartera, asiento, voucher, correo en cola y auditoría en una sola transacción. Control integra órdenes, estados, gráficos, eventos, conciliación, devoluciones y configuración de comisiones en Finanzas. La migración 009 amplía SQLite y PostgreSQL sin reasignar operaciones históricas.

Mercado Pago cuenta con un adaptador de consulta y checkout alojado de sandbox probado con respuestas locales y deshabilitado en ejecución. Culqi, Izipay y Niubiz figuran como candidatos desconectados. La demo privada contiene pagos sintéticos de varios meses. Pendientes la autorización y afiliación del propietario, las credenciales de prueba, los webhooks oficiales, las condiciones comerciales y la validación contable. [Guía de Payments](PAYMENTS_GUIDE.md) · [Pruebas](TEST_REPORT.md#fase-3--gisrcorp-payments)

## Fase 2.1 · Finanzas y visualización de Control

El panel privado conserva las once secciones y la identidad de GISRCORP. Añade gráficos interactivos, navegación plegable, consultas paginadas, fichas de clientes, escenarios de rentabilidad, calendario interno y lectura privada de vouchers. Las series y los indicadores proceden de consultas por período. La migración aditiva `008_control_insights` añade índices y el calendario.

La revisión reprodujo los importes observados. El libro distingue gasto estimado, gasto efectivo y caja. Los S/1.20 de comisión dejan una diferencia en Pasarelas por liquidar frente al abono registrado en la demo anterior. Los asientos originales se conservaron. Se rotaron las credenciales temporales expuestas y se revocaron sus sesiones y enlaces. [Verificación financiera](CONTROL_FINANCE_CHECK.md) · [Guía de Control](CONTROL_GUIDE.md)

## Fase financiera 2 · GISRCORP Control

Portal separado con autenticación y permisos en el servidor. Se implementaron el libro en partida doble, conciliación de recargas y extractos CSV, documentos privados, reportes CSV/XLSX, costos por trabajo y estimación tributaria versionada. En el entorno privado se usan datos sintéticos. Los componentes financieros de clientes permanecen en el Estudio.

Migraciones aditivas `004_control_ledger`, `005_control_access` , `006_control_operations` y `007_control_security_mail`. El catálogo y la imputación de ingresos, costos y tributos requieren revisión contable antes de su uso oficial. La guía registra las limitaciones de reportes y conexiones externas. [Guía de Control](CONTROL_GUIDE.md)

## Fase financiera 1

- La confirmación de una recarga emite un voucher PDF interno con el logotipo original. El documento se guarda en la base privada, queda vinculado a una única transacción y se descarga desde **Créditos → Vouchers internos**. Incluye un aviso de que carece de validez tributaria.
- La cola registra verificación, recuperación, recarga, devolución de créditos y generación terminada. El correo de recarga adjunta los mismos bytes del voucher. La demo permite revisar la bandeja de la cuenta, con estados, intentos y último error.
- Los correos de cuenta, salvo la previsualización local de verificación, requieren un destinatario verificado. El adaptador para Resend se probó con respuestas simuladas. La aceptación y la entrega real quedan pendientes de una integración autorizada.
- Se comprobaron SQLite y PostgreSQL 17 locales, la restauración del PDF y los controles de acceso. Pasaron las pruebas focalizadas de la API y el navegador. La vista previa usa datos sintéticos y el proveedor simulado. [Guía de la demo](DEPLOYMENT_GUIDE.md#probar-vouchers-y-correos-simulados) · [Informe de pruebas](TEST_REPORT.md#fase-financiera-1)

## Infraestructura preparada el 10 de diciembre de 2026

| Componente | Implementación y verificación | Pendiente en infraestructura real |
| --- | --- | --- |
| Web y API en Railway | Docker con frontend y API en el mismo origen, proceso sin privilegios, puerto configurable y verificación de estado dependiente de la base. La imagen arrancó y sirvió la portada, el estudio y la API en un contenedor local. | Confirmar acceso al Trial, cuotas, políticas, costos y autorización para publicar. [Guía de despliegue](DEPLOYMENT_GUIDE.md) |
| Base de datos | PostgreSQL opcional y SQLite local. La implementación conserva cuentas, MFA, sesiones, créditos, pagos de prueba, moderación y cola. Se verificaron concurrencia, liquidación, permisos y restauración en PostgreSQL 17 local. | Ensayar restauración conjunta con el Bucket en staging. Definir una transferencia de datos si se necesitan registros de una base SQLite existente. [PostgreSQL y respaldos](POSTGRESQL.md) |
| Medios privados | Adaptador compatible con S3, enlaces temporales tras verificar sesión y propiedad, publicación idempotente, relectura con SHA-256, confirmación posterior al Pod y limpieza con retención configurable. Verificado con almacenamiento simulado y firmas generadas localmente. | Probar operaciones, reproducción, descargas con el Pod detenido y restauración en un Railway Bucket autorizado. |
| RunPod y ComfyUI | Instalador con revisión y dependencias fijadas, gateway HTTPS autenticado con ComfyUI en loopback y estado persistente en `/workspace`. Las pruebas locales cubrieron desconexión, reanudación, validación de MP4 y confirmación repetible. | Autorizar un piloto en A40, comprobar disponibilidad en `CA-MTL-1` y fijar imagen, workflow y pesos compatibles. [Guía del worker](workers/runpod/README.md) |
| Hugging Face | Consultas de metadatos preparadas y revisión documental de Wan2.2-TI2V-5B y LTX 2.3. El proxy impidió consultar el repositorio del propietario. | Obtener inventario y revisión, comprobar artefactos, licencias y requisitos, y descargar únicamente los pesos aprobados. [Inventario](MODEL_INVENTORY.md) |

El producto comercial cotiza video HD a 24 FPS en 3:4, 4:3, 9:16, 16:9 y 1:1. La tabla inicia con S/2 por cinco segundos y admite precios por duración hasta 30 segundos. Cada combinación que se habilite requiere un perfil verificado del workflow. El modo piloto admite cuentas existentes y alta administrativa con MFA, con saldo sintético acreditado desde la terminal. El registro, la recuperación con correo y los pagos comerciales siguen pendientes. La simulación conserva sus cuentas, catálogo y pagos de prueba.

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
| Inventario original, licencia comercial y workflow de video real | Metadatos del repositorio de Hugging Face y revisión de procedencia y licencias. La instalación de RunPod será limpia. |
| Rendimiento y costos por segundo en A40 | Recarga y tope de gasto autorizados. Confirmar oferta, registrar calidad, arranque, inferencia, tiempos y factura. |
| Entrega real de correo y pagos externos de sandbox | Autorización para conectar un remitente de Resend y confirmación de la pasarela de prueba. |
| Moderación comercial, retención y protección de datos | Definición de políticas, pruebas de casos dudosos, validación de resultados, revisión humana, denuncias y apelaciones. |
| Operación de Railway, PostgreSQL y Bucket | Confirmación del Trial y de la API S3, pruebas de carga, copias y restauración conjunta en staging. |
| Puesta en marcha comercial | Entidad peruana, revisión legal y tributaria, términos y privacidad, autorización de publicación, cobros y cambios de infraestructura. |

## Próxima acción

Obtener una exportación de metadatos de Hugging Face o acceso de lectura limitado si el repositorio es privado. En paralelo, confirmar la elegibilidad del Trial de Railway. Cuando se recargue RunPod se podrá cotizar el piloto y solicitar autorización. [Guía de integración](DEPLOYMENT_GUIDE.md#preparar-runpod-y-comfyui) · [Accesos del propietario](OWNER_ACTIONS.md) · [Políticas de proveedores](PROVIDER_POLICY_REVIEW.md)

## Decisiones vigentes para la integración real

- Generación de video exclusivamente. RunPod GPU Pods como única modalidad alojada, con una GPU inicial y un máximo de dos GPU simultáneas.
- Salida HD en 3:4, 4:3, 9:16, 16:9 y 1:1. Se validarán las dimensiones y restricciones del workflow antes del piloto.
- Referencia de S/2 por cinco segundos. Duraciones de hasta 30 segundos con precios configurables. La extensión de un video existente queda para una etapa futura, con cotización y cobro separados.
- HP RTX Spark como worker futuro opcional. Inventario por metadatos y descarga selectiva de modelos desde `saidi123zxc/mis-modelos-comfy`.
- Railway Trial es la opción preferida para web, API, PostgreSQL y Bucket. Vercel queda como alternativa opcional, Hostinger queda descartado y el dominio sigue en Porkbun.
- El Pod inicial candidato combina A40 de 48 GB, 50 GB de RAM, 9 vCPU, disco de contenedor de 50 GB y Network Volume tradicional High-performance de 300 GB en `/workspace`. El saldo, la disponibilidad y la tarifa quedan pendientes de confirmar.
