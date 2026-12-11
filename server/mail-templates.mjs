import { voucherAmount } from './voucher-pdf.mjs';

const subjects = {
  verification: 'Verifica tu cuenta de GISRCORP',
  password_reset: 'Restablece tu contraseña de GISRCORP',
  recharge: 'Recarga de créditos confirmada',
  refund: 'Devolución de créditos',
  generation: 'Tu video está listo',
  billing_demo: 'Comprobante de prueba disponible',
  billing_obligation: 'Recordatorio interno de Billing',
  security_alert: 'Aviso de seguridad de GISRCORP Control',
};

export function mailSubject(kind) {
  return subjects[kind];
}

export function mailContent(kind, context, token) {
  const subject = mailSubject(kind);
  let message, detail, action;
  const { credits, voucherId } = context;
  switch (kind) {
    case 'verification':
      message = 'Confirma tu correo para activar tu cuenta de GISRCORP y acceder al estudio de video.';
      detail = 'El enlace de verificación es de un solo uso y vence en 45 minutos.';
      if (token) action = { label: 'Verificar correo', path: `/studio/?verify=${token}` };
      break;
    case 'password_reset':
      message = 'Recibimos una solicitud para restablecer la contraseña de tu cuenta de GISRCORP.';
      detail = 'El enlace vence en 45 minutos. Si no hiciste esta solicitud, puedes ignorar este mensaje.';
      if (token) action = { label: 'Restablecer contraseña', path: `/studio/?reset=${token}` };
      break;
    case 'recharge':
      message = `Se acreditaron ${credits} créditos en tu cuenta. El importe de la recarga es ${voucherAmount(context.amountMinor, context.currency)} (${context.currency}).`;
      detail = `El voucher adjunto ${context.number} es un documento interno sin validez tributaria.`;
      action = { label: 'Consultar mis vouchers', path: '/studio/#wallet' };
      break;
    case 'billing_demo':
      message = 'Tu comprobante de prueba está disponible en el historial privado del Estudio.';
      detail = 'Documento de prueba sin validez tributaria.';
      action = { label: 'Ver comprobantes', path: '/studio/#wallet' };
      break;
    case 'billing_obligation':
      message = 'Hay una obligación próxima en el calendario interno de Billing.';
      detail = 'Aviso simulado. Verifica el vencimiento con la fuente oficial.';
      action = {label:'Abrir calendario tributario',path:'/control/#tax'};
      break;
    case 'refund':
      message = `Volvieron ${credits} créditos a tu saldo disponible por una generación que no se completó.`;
      detail = 'Puedes consultar la devolución en los movimientos de tu cuenta.';
      action = { label: 'Ver movimientos', path: '/studio/#wallet' };
      break;
    case 'security_alert':
      message = 'Detectamos varios intentos de acceso administrativo rechazados en tu cuenta.';
      detail = 'Si no reconoces estos intentos, revisa tus sesiones en Seguridad y revoca los accesos que no identifiques.';
      action = { label: 'Revisar sesiones', path: '/control/#security' };
      break;
    case 'generation':
      message = 'Terminó tu generación de video en GISRCORP.';
      detail = 'Inicia sesión para reproducir o descargar el resultado privado desde tu biblioteca.';
      action = { label: 'Abrir mi biblioteca', path: '/studio/#library' };
      break;
    default:
      throw new TypeError('No existe una plantilla para este evento de correo.');
  }
  return { subject, message, detail, action, voucherId };
}

const entities = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' };
const escape = text => text.replace(/[<>&"']/g, character => entities[character]);

export function formatEmail({ subject, message, detail, action }, origin) {
  const href = action && (origin ? new URL(action.path, origin).href : action.path);
  const button = href ? `<p style="margin:28px 0 8px"><a href="${escape(href)}" style="display:inline-block;background:#117c73;color:#ffffff;border-radius:8px;padding:12px 20px;text-decoration:none;font-weight:bold">${escape(action.label)}</a></p>` : '';
  return {
    subject,
    text: ['GISRCORP', subject, message, detail, href && `${action.label}: ${href}`].filter(Boolean).join('\n\n'),
    html: `<!doctype html><html lang="es"><meta charset="utf-8"><body style="background:#eef2f7;color:#122031;font:16px/1.55 Arial,sans-serif;margin:0;padding:24px">
      <article style="max-width:560px;margin:auto;border-radius:12px;overflow:hidden;background:#ffffff">
        <p style="margin:0;background:#101a2c;color:#42ded0;font-weight:bold;letter-spacing:.08em;padding:20px 28px">GISRCORP</p>
        <div style="padding:28px"><h1 style="font-size:24px;line-height:1.2;margin:0 0 20px">${escape(subject)}</h1>
        <p>${escape(message)}</p><p>${escape(detail)}</p>${button}</div>
      </article></body></html>`,
  };
}
