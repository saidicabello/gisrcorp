# Infraestructura existente

| Recurso | Evidencia y estado |
| --- | --- |
| GitHub `saidicabello/gisrcorp` | Acceso de lectura demostrado con Git. Se verificaron `aa3dbb7` y `5968228` en `recovery/legacy-project`. Desarrollo local en `development/gisrcorp`. |
| GitHub `saidicabello/ai-video-platform` | Referencia histórica del propietario. El código principal sigue en `saidicabello/gisrcorp`. |
| Dominio `gisrcorp.com` | El propietario identifica Porkbun y el 28 de mayo de 2027 como vencimiento observado. Se mencionó Hostinger. Quedan por comprobar registrador, titularidad, renovación, DNS y función de Hostinger desde acceso autorizado. |
| Vercel `saidica-s-projects/gisrcorp` | El adjunto indica plan Hobby y dominios `gisrcorp.com` y `gisrcorp.vercel.app`. Quedan por verificar proyecto conectado, rama de producción, accesos, plan, DNS, certificado y despliegues. La guía pública de Hobby no respondió desde este entorno por una restricción del túnel. |
| RunPod | El propietario informa que ejecutó ComfyUI. Quedan por identificar volúmenes, pods, plantillas, versiones, endpoints, saldo y cargos previos con permisos de consulta. |
| Hugging Face `saidi123zxc/mis-modelos-comfy` | El propietario informa unos 1,46 TB y alrededor de 200 componentes. No se pudo verificar el inventario mediante el endpoint público de metadatos. |
| Supabase y Resend | Cuentas mencionadas en las notas históricas. Sin integración confirmada en la base recuperada. |
| Pagos y facturación | La base recuperada tiene muestras de checkout sin transacciones. Cada integración local o real debe indicar su alcance en el [estado del proyecto](PROJECT_STATUS.md). |

En la primera inspección, las consultas públicas a Vercel, RunPod y Hugging Face recibieron un rechazo HTTP 403 del túnel de salida. Ese resultado no establece que los servicios o repositorios estén caídos. La comprobación de acceso privado y titularidad queda descrita en [las acciones del propietario](OWNER_ACTIONS.md).

[GitHub](https://github.com/saidicabello/gisrcorp) · [Proyecto Vercel](https://vercel.com/saidica-s-projects/gisrcorp/settings/domains) · [Plan Hobby](https://vercel.com/docs/plans/hobby) · [Biblioteca Hugging Face](https://huggingface.co/saidi123zxc/mis-modelos-comfy)
