# Intervenciones del propietario

El desarrollo y las pruebas locales tienen un presupuesto externo autorizado de S/0. Railway Trial es la primera opción para staging y RunPod para un primer piloto de GPU. Las cuotas, las tarifas de cuenta y la disponibilidad de recursos quedan por confirmar. Una autorización para revisar el panel permite consultar los valores. La creación de servicios, el despliegue y la ejecución facturable se aprueban aparte. [Evidencia de proveedores](PROVIDER_POLICY_REVIEW.md)

| Intervención | Para qué | Permiso mínimo y gasto | Qué habilita y trabajo que puede continuar |
| --- | --- | --- | --- |
| Confirmar el Trial de Railway | Verificar la cuota, el plazo y el presupuesto para web, PostgreSQL y Bucket privado. | Lectura del panel o una captura redactada de elegibilidad, crédito y precios por servicio. S/0 para la consulta. | Permite preparar una propuesta de staging. La compilación del contenedor y las pruebas locales siguen disponibles. |
| Autorizar el primer staging cuando exista una propuesta | Validar la aplicación desde un entorno compartido con PostgreSQL y objetos privados. | Autorización explícita para el proyecto, la rama, el origen HTTPS, el acceso y los costos. Secretos separados para migraciones, uso de PostgreSQL por la app y acceso al Bucket de resultados. Tope actual S/0. | Permite probar el entorno y su restauración con datos sintéticos. El dominio comercial y su DNS se revisan aparte si el usuario los incluye en la autorización. |
| Facilitar metadatos de Hugging Face | Identificar los artefactos requeridos por el workflow, sus licencias y tamaños. | Salida HTTPS a `huggingface.co` para consultar metadatos. Para un repositorio privado, token fino de solo lectura acotado al repositorio. Una exportación redactada de metadatos también permite avanzar. S/0 para la consulta. | Inventario y selección de un subconjunto. Las pruebas simuladas no dependen del acceso al Hub. |
| Confirmar saldo y cotizar un GPU Pod nuevo en RunPod | Seleccionar GPU, ubicación y volumen, y medir costo, latencia y calidad de inferencia. | Captura redactada o lectura de la oferta y del saldo. Referencia del propietario para NVIDIA A40 de 48 GB en `CA-MTL-1`, US$0,59/h de GPU y US$42/mes de volumen. La ejecución requiere aprobación expresa de una GPU, el almacenamiento, el tiempo y el tope total. Tope actual S/0. | Tras autorizar fondos, permite probar un único workflow y un clip de cinco segundos. Una alternativa debe conservar el perfil de salida y respetar el nuevo presupuesto. |
| Autorizar entornos de prueba de correo y pagos cuando se seleccionen | Verificar entrega de correo, recuperación de cuenta y conciliación contra APIs oficiales. | Acceso de desarrollo a Resend o equivalente y a la cuenta de sandbox de la pasarela. S/0 mientras el proveedor permita pruebas gratuitas. Una tarifa posterior requiere aprobación. | Pruebas externas de sandbox. Los flujos de cuenta y pagos locales usan datos de prueba. |
| Confirmar la entidad que operará y coordinar revisión de políticas | Validar RUC, condiciones del servicio, privacidad, retención, reembolsos, Libro de Reclamaciones e impuestos. | Datos corporativos públicos y revisión por asesores peruanos. El valor de asesoría queda sujeto a cotización y autorización. | Validación legal y tributaria del diseño y de la pasarela. Pueden continuar reportes de prueba y modelos de datos. |
| Autorizar el lanzamiento comercial | Habilitar cobros, dominio y tráfico real después de completar las pruebas de staging y GPU. | Autorización de publicación con rama, entorno, proveedor, plan, presupuesto y responsables explícitos. Revisión de Vercel y del dominio con acceso de lectura a Porkbun si aplica. Costos por cotizar. | Paso al ambiente autorizado con pruebas, copias y restauración. |

Usa invitaciones de acceso y mecanismos de autenticación del servicio. Guarda los secretos en el gestor de credenciales del entorno autorizado. Sustituye el acceso de desarrollo cuando termine su finalidad.

## Acceso mínimo para recuperar la configuración previa

1. **RunPod.** La captura redactada del panel puede incluir el ID y estado de un Pod anterior, tipo y cantidad de GPU, región, plantilla o imagen de contenedor con su versión, puertos y volumen asociado con su tamaño y ruta de montaje. Un extracto redactado permite conocer las tarifas históricas. Estos datos sirven para comparar el Pod nuevo si están disponibles.
2. **Workflow y persistencia.** Comparte el JSON en formato API del workflow previamente usado, la versión de ComfyUI, los nodos personalizados y sus versiones, las rutas de los modelos y los registros de arranque pertinentes, si ya los tienes exportados. Si se guardaron únicamente en un disco inaccesible con el Pod apagado, se registra ese punto y se evalúa por separado cómo recuperarlos y cuánto costaría.
3. **Hugging Face.** La consulta pública a `saidi123zxc/mis-modelos-comfy` recibió un 403 del túnel antes de llegar al servicio. Para inventariarlo se requiere acceso de red autorizado o una exportación de metadatos. Solo si el repositorio pide autenticación, configura `GISRCORP_HF_READ_TOKEN` en el gestor de secretos con acceso de lectura a ese único repositorio. [Inventario de modelos](MODEL_INVENTORY.md)

Si el panel carece de permisos suficientemente granulares, comparte una exportación o capturas redactadas. La revisión inicial requiere únicamente datos de consulta. El acceso de ejecución y el tope de gasto se aprueban en la fase de piloto.


## Autorizaciones pendientes de Billing

La fase de demostración funciona con datos ficticios. Para el siguiente paso, completa con tu contador la actualización de persona natural con negocio, la clasificación de actividad, la confirmación del RMT y la habilitación de comprobantes. Elige un canal autorizado y proporciona acceso de prueba con alcance mínimo a través de su gestor de secretos. La guía detalla los documentos y accesos que dependen del canal. [Trámites y accesos de Billing](BILLING_GUIDE.md#trámites-y-accesos-para-una-integración-futura) · [Matriz de fuentes](BILLING_SOURCES.md)


## Primer despliegue privado de Railway

Antes de autorizarlo, confirma el proyecto y el entorno staging, la versión de Postgres y su red privada, la resolución de las cinco referencias del Bucket y el origen privado HTTPS. Mantén desactivados los despliegues automáticos mientras las variables y el esquema estén pendientes. El propietario u operador autorizado aplica las migraciones, configura el rol limitado e instala los secretos desde su gestor. [Pantallas, variables y comandos](RAILWAY_STAGING.md)

## Consolidación comercial

- Autoriza una ventana de staging para respaldar el esquema, conservar las referencias privadas y aplicar las migraciones 012 y 013. Decide si la demo comercial se activa en una restauración independiente o en la base de staging. La activación etiqueta los saldos previos como Standard heredados y mantiene su historial. [Procedimiento y reversión](RAILWAY_STAGING.md#actualización-de-la-consolidación-comercial)
- Antes de cualquier oferta real, aprueba los precios, el margen, los límites, el tratamiento contable y la política de descuentos con costos medidos. La capacidad y el catálogo de producción requieren validación autorizada de formatos, workflows y tiempos de la GPU. [Criterios y alcance](COMMERCIAL_CONSOLIDATION.md#alcance-pendiente-y-decisiones-del-propietario)
