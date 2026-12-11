import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { appTransaction } from './database.mjs';
import { problem } from './errors.mjs';
import { controlSchema } from './control-ledger.mjs';

export const controlRoles = {
  owner: ['summary','ledger','write','clients','costs','documents','tax','security','infra','settings','moderation','approve'],
  accountant: ['summary','ledger','write','costs','documents','tax'],
  technical: ['costs','infra'],
  support: ['clients'],
  moderator: ['moderation'],
  operator: [],
};
export const recoveryDigest = (id, code) => createHash('sha256').update(id+'\0'+code).digest('hex');

export async function createControlAccess(db) {
  await controlSchema(db,'005_control_access.sql');
  if (db.dialect==='sqlite') await db.exec(`CREATE TABLE IF NOT EXISTS control_staff_access (
    user_id TEXT PRIMARY KEY REFERENCES users(id), state TEXT NOT NULL CHECK (state IN ('operator','revoked'))
  )`);
  const find = db.prepare('SELECT role FROM control_members WHERE user_id = ?');
  const insert = db.prepare('INSERT INTO control_audit VALUES (?,?,?,?,?,?)');
  const audit = (id,action,resource,outcome='ok') => insert.run(randomUUID(),id,action,resource,outcome,new Date().toISOString());
  if (db.dialect==='sqlite') await db.exec('CREATE INDEX IF NOT EXISTS control_audit_failed_access ON control_audit(actor_id, action, outcome, occurred_at)');
  const adminByMail = db.prepare(`SELECT u.id FROM users u JOIN control_members m ON m.user_id=u.id
    WHERE u.email=? AND u.role='administrator' AND u.verified_at IS NOT NULL`);
  const failedCount = db.prepare(`SELECT COUNT(*) AS count FROM control_audit
    WHERE actor_id=? AND action='login' AND outcome='denied' AND occurred_at>=?`);
  const member = db.prepare(`SELECT u.id FROM users u WHERE u.id=? AND u.role='administrator' AND u.verified_at IS NOT NULL AND u.mfa_secret IS NOT NULL`);
  const members = db.prepare(`SELECT u.id AS user_id,u.email,r.role FROM users u JOIN (
    SELECT user_id,role FROM control_members UNION ALL SELECT user_id,state AS role FROM control_staff_access
    WHERE state='operator') r ON r.user_id=u.id ORDER BY r.role,u.id`);
  const readStaff = db.prepare('SELECT state FROM control_staff_access WHERE user_id=?');
  const markStaff = db.prepare(`INSERT INTO control_staff_access(user_id,state) VALUES (?,?)
    ON CONFLICT(user_id) DO UPDATE SET state=excluded.state`);
  const lookup = db.prepare(`SELECT u.id,u.email,u.verified_at AS verified,m.role,s.state
    FROM users u LEFT JOIN control_members m ON m.user_id=u.id LEFT JOIN control_staff_access s ON s.user_id=u.id
    WHERE LOWER(u.email) LIKE ? ESCAPE '!' ORDER BY u.email LIMIT 20`);
  const firstOwner = db.prepare("SELECT user_id FROM control_members WHERE role = 'owner'");
  const addOwner = db.prepare("INSERT INTO control_members VALUES (?, 'owner')");
  const setRole = db.prepare('INSERT INTO control_members VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET role=excluded.role');
  const removeRole = db.prepare("DELETE FROM control_members WHERE user_id=? AND role<>'owner'");
  const addCode = db.prepare('INSERT INTO control_recovery VALUES (?,?)');
  const revokeCodes = db.prepare('DELETE FROM control_recovery WHERE user_id=?');

  async function replaceRecovery(id) {
    await revokeCodes.run(id);
    const codes = Array.from({length:8}, () => randomBytes(16).toString('hex'));
    for (const code of codes) await addCode.run(recoveryDigest(id,code),id);
    await audit(id,'recovery_rotated',id);
    return codes;
  }

  return {
    audit,
    async studioRole(user) {
      if (!user?.verified || user.role!=='administrator') return null;
      const member = await find.get(user.id);
      if (member?.role==='owner') return 'owner';
      if (member) return null;
      const staff = await readStaff.get(user.id);
      if (staff) return staff.state==='operator'?'operator':null;
      return await firstOwner.get() ? null : 'legacy';
    },
    async lookupMembers(value) {
      if (typeof value!=='string' || value.trim().length<3 || value.length>254) throw problem(400,'control_search','Escribe al menos tres caracteres del correo.');
      return lookup.all(`%${value.trim().toLowerCase().replace(/[!%_]/g,'!$&')}%`);
    },
    async failedLogin(email, notify) {
      const account = typeof email==='string' && email.length<=254 && await adminByMail.get(email.trim().toLowerCase());
      await audit(account?.id ?? null,'login','control','denied');
      if (!account) return;
      const now=Date.now();
      const {count}=await failedCount.get(account.id,new Date(now-15*60_000).toISOString());
      if (count>=3) await notify(account.id,new Date(now).toISOString().slice(0,10));
    },
    async permission(user, area) {
      if (!user) throw problem(401,'auth_required','Inicia sesión para acceder.');
      const row = user.verified && user.role === 'administrator' && await find.get(user.id);
      if (!row || !controlRoles[row.role].includes(area)) {
        throw problem(403,'control_forbidden','Tu cuenta carece de permisos para esta sección.');
      }
      return row.role;
    },
    async identity(user) {
      if (!user) throw problem(401,'auth_required','Inicia sesión para acceder.');
      const row = user.verified && user.role === 'administrator' && await find.get(user.id);
      if (!row) throw problem(403,'control_forbidden','Se requiere un rol de GISRCORP Control.');
      return {role:row.role,permissions:controlRoles[row.role]};
    },
    bootstrapOwner: id => appTransaction(db, async () => {
      if (!await member.get(id) || await firstOwner.get()) throw problem(409,'control_owner','La inicialización requiere un administrador verificado con MFA y un sistema sin propietario.');
      await addOwner.run(id);
      await audit(id,'owner_bootstrap',id);
    }),
    async changeRole(actor,target,role) {
      if ((await find.get(actor))?.role !== 'owner' || target === actor ||
        (await find.get(target))?.role === 'owner' || !await member.get(target) ||
        (role !== 'none' && (role === 'owner' || !Object.hasOwn(controlRoles,role)))) {
        throw problem(403,'control_roles','La asignación solicitada no está autorizada.');
      }
      const oldRole = (await find.get(target))?.role ?? (await readStaff.get(target))?.state;
      if (role==='none' || role==='operator') {
        await removeRole.run(target);
        await markStaff.run(target,role==='none'?'revoked':'operator');
      } else {
        await setRole.run(target,role);
        if (oldRole==='operator') await markStaff.run(target,'revoked');
      }
      if (role==='none' || oldRole && oldRole!==role) {
        await db.prepare('DELETE FROM user_sessions WHERE user_id=?').run(target);
      }
      await audit(actor,'role_changed:'+role,target);
    },
    recoveryCodes: id => appTransaction(db, async () => {
      if (!await find.get(id)) throw problem(403,'control_roles','La cuenta requiere un rol administrativo.');
      return replaceRecovery(id);
    }),
    async rotateOwnerRecovery(id) {
      if (!db.isTransaction || (await find.get(id))?.role !== 'owner') {
        throw problem(403,'control_roles','La rotación requiere al propietario y una transacción.');
      }
      const codes = await replaceRecovery(id);
      await audit(id,'credentials_rotated',id);
      return codes;
    },
    members: () => members.all(),
    events: () => db.prepare('SELECT * FROM control_audit ORDER BY occurred_at DESC,id DESC LIMIT 100').all(),
    consumeRecovery: async (id,code) => typeof code === 'string' && /^[a-f0-9]{32}$/.test(code) &&
      (await db.prepare('DELETE FROM control_recovery WHERE code_hash=? AND user_id=?').run(recoveryDigest(id,code),id)).changes === 1,
  };
}
