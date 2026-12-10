# Infraestructura existente

| Recurso | Evidencia y estado |
| --- | --- |
| GitHub `saidicabello/gisrcorp` | Acceso de lectura demostrado con Git. Se verificaron `aa3dbb7` y `5968228` en `recovery/legacy-project`. Desarrollo local en `development/gisrcorp`. |
| GitHub `saidicabello/ai-video-platform` | Referencia histórica del propietario. El código principal sigue en `saidicabello/gisrcorp`. |
| Dominio `gisrcorp.com` | El propietario identifica Porkbun y el 28 de mayo de 2027 como vencimiento observado. Se mencionó Hostinger. Quedan por comprobar registrador, titularidad, renovación, DNS y función de Hostinger desde acceso autorizado. |
| Vercel `saidica-s-projects/gisrcorp` | Referencia histórica del propietario con plan Hobby y dominios `gisrcorp.com` y `gisrcorp.vercel.app`. La rama de desarrollo conserva deshabilitados los despliegues automáticos a Vercel. Acceso, plan, vínculos de dominios y certificados quedan por comprobar. |
| Railway Trial | Proveedor preferido para el primer staging desde el 10 de diciembre, con web y API en Docker, PostgreSQL y un Bucket privado. El CLI oficial confirma que ofrece credenciales compatibles con S3. Quedan por confirmar en la cuenta la elegibilidad, los servicios incluidos, el presupuesto y los límites. La configuración se preparó en el repositorio. [Guía de despliegue](DEPLOYMENT_GUIDE.md) · [Evidencia de proveedores](PROVIDER_POLICY_REVIEW.md) |
| RunPod | El propietario informa que ejecutó ComfyUI anteriormente. Para el piloto prefiere un Pod nuevo cuando haya fondos. Se considera una A40 de 48 GB en `CA-MTL-1`, con disponibilidad baja reportada y referencias de US$0,59/h para GPU y US$42/mes para volumen. Disponibilidad, saldo y precio efectivo quedan sin verificar en la cuenta. [Guía del worker](workers/runpod/README.md) |
| Hugging Face `saidi123zxc/mis-modelos-comfy` | El propietario informa unos 1,46 TB y unos 200 componentes. El túnel rechazó la consulta pública de metadatos con HTTP 403 antes de que llegara al Hub. El inventario de rutas y licencias requiere acceso autorizado o una exportación. [Inventario de modelos](MODEL_INVENTORY.md) |
| Supabase y Resend | Cuentas mencionadas en las notas históricas. Sin integración confirmada en la base recuperada. |
| Identidad, pagos y facturación | La demostración usa enlaces locales y un sandbox de pagos. El modo RunPod limita el acceso a cuentas aprovisionadas y deshabilita el alta, la recuperación y el checkout de demostración. Siguen pendientes entrega externa de correo e integración de una pasarela autorizada. [Estado del proyecto](PROJECT_STATUS.md) |

Las consultas directas a Railway, Vercel y Hugging Face toparon con la restricción de salida del entorno. La revisión de RunPod, Railway y los candidatos de modelo también usó fuentes públicas oficiales en GitHub. El plan conserva como alternativas un Bucket S3 privado compatible y un PostgreSQL gestionado por separado. La primera prueba local puede trabajar con SQLite, archivos privados y el proveedor simulado. [Acciones del propietario](OWNER_ACTIONS.md)

[GitHub](https://github.com/saidicabello/gisrcorp) · [Proyecto Vercel](https://vercel.com/saidica-s-projects/gisrcorp/settings/domains) · [Plan Hobby](https://vercel.com/docs/plans/hobby) · [Biblioteca Hugging Face](https://huggingface.co/saidi123zxc/mis-modelos-comfy)
