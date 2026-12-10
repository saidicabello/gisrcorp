import { randomUUID } from 'node:crypto';
import { problem } from './errors.mjs';

function validateReason(reason) {
  if (typeof reason !== 'string' || reason.trim().length < 3 || reason.length > 500) {
    throw problem(400, 'INVALID_REPORT', 'Describe el motivo con entre 3 y 500 caracteres.');
  }
  return reason.trim();
}

function publicReport(row) {
  return { id: row.id, jobId: row.job_id, status: row.status, createdAt: new Date(row.created_at).toISOString() };
}

export function createJobModeration(db, { transact, owned, now }) {
  const findOwnedReport = db.prepare('SELECT * FROM job_reports WHERE job_id = ? AND user_id = ?');
  const insertReport = db.prepare('INSERT INTO job_reports (id, job_id, user_id, reason, created_at) VALUES (?, ?, ?, ?, ?)');
  const pendingReviews = db.prepare(`
    SELECT j.id, j.prompt, d.reason, d.policy_version, j.created_at
    FROM generation_jobs j JOIN job_moderation_decisions d ON d.job_id = j.id
    WHERE j.status = 'in_review' ORDER BY j.created_at, j.id LIMIT 100
  `);
  const pendingReports = db.prepare("SELECT * FROM job_reports WHERE status = 'open' ORDER BY created_at, id LIMIT 100");
  const dropReview = db.prepare(`
    UPDATE generation_jobs SET status = 'rejected', updated_at = ?, failure_code = 'policy_rejected'
    WHERE id = ? AND status = 'in_review'
  `);
  const findReportById = db.prepare('SELECT * FROM job_reports WHERE id = ?');
  const updateReport = db.prepare("UPDATE job_reports SET status = 'resolved' WHERE id = ? AND status = 'open'");
  const auditAction = db.prepare(`
    INSERT INTO job_moderation_actions (id, actor_id, job_id, report_id, action, reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  async function report(userId, id, reason) {
    const normalized = validateReason(reason);
    return transact(async () => {
      await owned(userId, id, true);
      if (!await findOwnedReport.get(id, userId)) await insertReport.run(randomUUID(), id, userId, normalized, now());
      return publicReport(await findOwnedReport.get(id, userId));
    });
  }

  async function listReview() {
    const [reviews, reports] = await Promise.all([pendingReviews.all(), pendingReports.all()]);
    return {
      pending: reviews.map((row) => ({
        id: row.id,
        prompt: row.prompt,
        reason: row.reason,
        policyVersion: row.policy_version,
        createdAt: new Date(row.created_at).toISOString(),
      })),
      reports: reports.map((row) => ({ ...publicReport(row), reason: row.reason })),
    };
  }

  async function resolveReview(actorId, id, { decision, reason } = {}) {
    if (decision !== 'reject') {
      throw problem(400, 'INVALID_REVIEW_DECISION', 'Durante la demostración solo se pueden rechazar las solicitudes en revisión.');
    }
    const normalized = validateReason(reason);
    return transact(async () => {
      const timestamp = now();
      if (!(await dropReview.run(timestamp, id)).changes) {
        throw problem(404, 'REVIEW_NOT_FOUND', 'No se encontró una revisión pendiente para esta generación.');
      }
      await auditAction.run(randomUUID(), actorId, id, null, 'review_rejected', normalized, timestamp);
      return { id, status: 'rejected', updatedAt: new Date(timestamp).toISOString() };
    });
  }

  async function closeReport(actorId, id, { reason } = {}) {
    const normalized = validateReason(reason);
    return transact(async () => {
      const row = await findReportById.get(id);
      if (!row) throw problem(404, 'REPORT_NOT_FOUND', 'No se encontró la denuncia.');
      if (row.status === 'resolved') return publicReport(row);
      await updateReport.run(id);
      await auditAction.run(randomUUID(), actorId, row.job_id, id, 'report_closed', normalized, now());
      return publicReport(await findReportById.get(id));
    });
  }

  return { report, listReview, resolveReview, closeReport };
}
