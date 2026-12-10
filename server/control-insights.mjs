import { randomUUID } from 'node:crypto';
import { controlSchema,dateField,pageNumber,periodBucket,searchPattern,textField } from './control-ledger.mjs';
import { problem } from './errors.mjs';

const pageSize=20;
const totalPages=(total)=>Math.max(1,Math.ceil(total/pageSize));
const offset=page=>(page-1)*pageSize;
const milliseconds=f=>[Date.parse(f.start),Date.parse(f.end)];

export async function createControlInsights(db) {
  await controlSchema(db,'008_control_insights.sql');
  const clientSummary = db.prepare(`SELECT id,created_at,verified_at,
    COALESCE(w.available,0) AS available,COALESCE(w.reserved,0) AS reserved
    FROM users u LEFT JOIN wallets w ON w.user_id=u.id WHERE u.role='customer' AND u.id=?`);

  const population = `WITH activity AS (
    SELECT user_id FROM generation_jobs WHERE created_at>=? AND created_at<?
    UNION SELECT user_id FROM payment_orders WHERE status='approved' AND created_at>=? AND created_at<?
  ), cards AS (
    SELECT u.id,u.created_at,u.verified_at,COALESCE(w.available,0) AS available,COALESCE(w.reserved,0) AS reserved,
      CASE WHEN a.user_id IS NULL THEN 0 ELSE 1 END AS active,
      (SELECT COUNT(*) FROM payment_orders p WHERE p.user_id=u.id AND p.status='approved') AS recharges,
      (SELECT COUNT(*) FROM generation_jobs j WHERE j.user_id=u.id AND j.created_at>=? AND j.created_at<?) AS uses,
      (SELECT COUNT(*) FROM privacy_requests r WHERE r.user_id=u.id) AS requests
    FROM users u LEFT JOIN wallets w ON w.user_id=u.id LEFT JOIN activity a ON a.user_id=u.id
    WHERE u.role='customer' AND (LOWER(u.id) LIKE ? ESCAPE '!' OR LOWER(u.email)=?)
  )`;
  const clientAll = db.prepare(population + `SELECT COUNT(*) AS total,
    COALESCE(SUM(active),0) AS active,COALESCE(SUM(CASE WHEN verified_at IS NOT NULL THEN 1 ELSE 0 END),0) AS verified,
    COALESCE(SUM(CASE WHEN created_at>=? AND created_at<? THEN 1 ELSE 0 END),0) AS new,
    COALESCE(SUM(CASE WHEN recharges>0 THEN 1 ELSE 0 END),0) AS topped_up,
    COALESCE(SUM(available),0) AS available,COALESCE(SUM(reserved),0) AS reserved,COALESCE(SUM(uses),0) AS uses FROM cards`);
  const clientFilter = " WHERE (?='' OR (active=1 AND ?='active') OR (active=0 AND ?='inactive')) AND (?='' OR (?='yes' AND verified_at IS NOT NULL) OR (?='no' AND verified_at IS NULL))";
  const clientRows = db.prepare(population+'SELECT * FROM cards'+clientFilter+' ORDER BY created_at DESC,id LIMIT ? OFFSET ?');
  const clientCount = db.prepare(population+'SELECT COUNT(*) AS total FROM cards'+clientFilter);
  const clientActivity = f => db.prepare(`SELECT ${periodBucket(db.dialect,'created_at',f.group,true)} AS period,COUNT(*) AS count
    FROM users WHERE role='customer' AND created_at>=? AND created_at<? GROUP BY period ORDER BY period`);
  const historyTypes = {
    payments:{source:'payment_orders', fields:'id,credits,amount_minor,currency,status,created_at', time:'created_at',money:true},
    credits:{source:'credit_ledger',fields:'id,kind,available_delta,reserved_delta,available_after,reserved_after,created_at',time:'created_at'},
    jobs:{source:'generation_jobs',fields:'id,status,seconds,aspect,width,height,credits,created_at',time:'created_at'},
    requests:{source:'privacy_requests',fields:'id,action,created_at',time:'created_at'},
  };
  const histories = Object.fromEntries(Object.entries(historyTypes).map(([key,table])=>{
    const where=`FROM ${table.source} WHERE user_id=? AND ${table.time}>=? AND ${table.time}<?${table.money?' AND currency=?':''}`;
    return [key,{
      rows:db.prepare(`SELECT ${table.fields} ${where} ORDER BY ${table.time} DESC,id LIMIT ? OFFSET ?`),
      count:db.prepare('SELECT COUNT(*) AS total '+where),money:table.money,
    }];
  }));
  const creditUsage = db.prepare(`SELECT kind,SUM(available_delta) AS available_delta,SUM(reserved_delta) AS reserved_delta
    FROM credit_ledger WHERE user_id=? AND created_at>=? AND created_at<? GROUP BY kind ORDER BY kind`);

  const ordersFrom = `FROM payment_orders o LEFT JOIN payment_transactions t ON t.order_id=o.id
    LEFT JOIN payment_vouchers v ON v.transaction_id=t.id
    WHERE o.created_at>=? AND o.created_at<? AND o.currency=? AND (?='' OR o.status=?)
      AND (?='' OR LOWER(o.id || ' ' || COALESCE(t.id,'')) LIKE ? ESCAPE '!')`;
  const orderList = db.prepare(`SELECT o.id,o.amount_minor,o.currency,o.credits,o.status,o.created_at,o.provider,t.id AS transaction_id,
    t.recorded_at,v.id AS voucher_id
    ${ordersFrom}
    ORDER BY o.created_at DESC,o.id LIMIT ? OFFSET ?`);
  const orderCount = db.prepare('SELECT COUNT(*) AS total '+ordersFrom);
  const orderTotals = db.prepare(`SELECT o.status,COUNT(*) AS count,SUM(o.amount_minor) AS amount ${ordersFrom} GROUP BY o.status`);
  const orderDetail = db.prepare(`SELECT o.id,o.amount_minor,o.currency,o.credits,o.provider,o.status,o.created_at,
    t.id AS transaction_id,t.recorded_at,v.id AS voucher_id
    FROM payment_orders o LEFT JOIN payment_transactions t ON t.order_id=o.id
    LEFT JOIN payment_vouchers v ON v.transaction_id=t.id WHERE o.id=?`);

  const voucherSource = `FROM payment_vouchers v JOIN payment_orders o ON o.id=v.order_id
    JOIN payment_transactions t ON t.id=v.transaction_id
    LEFT JOIN transactional_mail m ON m.event_key='recharge:' || v.id
    WHERE t.recorded_at>=? AND t.recorded_at<? AND o.currency=?
      AND (?='' OR LOWER(v.id || ' GISR-' || v.id || ' ' || t.id) LIKE ? ESCAPE '!')`;
  const voucherRows = db.prepare(`SELECT v.id,t.id AS transaction_id,o.currency,o.amount_minor,t.recorded_at,
      COALESCE(m.status,'missing') AS mail_status,m.last_error ${voucherSource}
      ORDER BY t.recorded_at DESC,v.id LIMIT ? OFFSET ?`);
  const voucherTotals = db.prepare(`SELECT COALESCE(m.status,'missing') AS status,COUNT(*) AS count,SUM(o.amount_minor) AS amount
    ${voucherSource} GROUP BY COALESCE(m.status,'missing')`);
  const missingVoucher = db.prepare(`SELECT COUNT(*) AS count FROM payment_transactions t JOIN payment_orders o ON o.id=t.order_id
    WHERE t.recorded_at>=? AND t.recorded_at<? AND o.currency=? AND t.status='approved'
      AND NOT EXISTS(SELECT 1 FROM payment_vouchers v WHERE v.transaction_id=t.id)`);
  const voucherSeries = f => db.prepare(`SELECT ${periodBucket(db.dialect,'t.recorded_at',f.group)} AS period,COUNT(*) AS count
    ${voucherSource} GROUP BY period ORDER BY period`);

  const calendarList=db.prepare('SELECT id,due_on,title,note FROM control_tax_calendar WHERE due_on>=? AND due_on<=? ORDER BY due_on,id LIMIT 100');
  const addCalendar=db.prepare('INSERT INTO control_tax_calendar VALUES (?,?,?,?) ON CONFLICT(due_on,title) DO NOTHING');

  async function audit(f,page) {
    const query = f => db.prepare(`SELECT ${periodBucket(db.dialect,'occurred_at',f.group)} AS period, outcome,COUNT(*) AS count
      FROM control_audit WHERE occurred_at>=? AND occurred_at<? GROUP BY period,outcome ORDER BY period`);
    const rows=await db.prepare(`SELECT id,actor_id,action,resource,outcome,occurred_at FROM control_audit
      WHERE occurred_at>=? AND occurred_at<? ORDER BY occurred_at DESC,id DESC LIMIT ? OFFSET ?`).all(f.start,f.end,pageSize+1,offset(page));
    const distribution=await db.prepare('SELECT action,outcome,COUNT(*) AS count FROM control_audit WHERE occurred_at>=? AND occurred_at<? GROUP BY action,outcome ORDER BY count DESC LIMIT 20').all(f.start,f.end);
    const logins=await db.prepare("SELECT outcome,COUNT(*) AS count FROM control_audit WHERE action='login' AND occurred_at>=? AND occurred_at<? GROUP BY outcome").all(f.start,f.end);
    return {rows:rows.slice(0,pageSize),next:rows.length>pageSize?page+1:null,series:await query(f).all(f.start,f.end),distribution,logins};
  }

  async function moderation(f,page) {
    const range=milliseconds(f);
    const results=await db.prepare("SELECT decision,COUNT(*) AS count FROM job_moderation_decisions WHERE created_at>=? AND created_at<? GROUP BY decision").all(...range);
    const stats=await db.prepare("SELECT status,COUNT(*) AS count FROM job_reports WHERE created_at>=? AND created_at<? GROUP BY status").all(...range);
    const resolved=await db.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(a.created_at-r.created_at),0) AS total
      FROM job_moderation_actions a JOIN job_reports r ON r.id=a.report_id
      WHERE a.action='report_closed' AND a.created_at>=? AND a.created_at<?`).get(...range);
    const pending=await db.prepare("SELECT id,status,created_at FROM generation_jobs WHERE status='in_review' ORDER BY created_at DESC,id LIMIT ? OFFSET ?")
      .all(pageSize+1,offset(page));
    const {total}=await db.prepare("SELECT COUNT(*) AS total FROM generation_jobs WHERE status='in_review'").get();
    const reviewed=await db.prepare("SELECT COUNT(*) AS count FROM job_moderation_actions WHERE action='review_rejected' AND created_at>=? AND created_at<?").get(...range);
    return {results,stats,reviewed:reviewed.count,pending:pending.slice(0,pageSize),total,next:pending.length>pageSize?page+1:null,
      averageMs:resolved.count?Math.round(resolved.total/resolved.count):null};
  }

  const orderArgs=f=>[f.start,f.end,f.currency,f.status,f.status,f.search,f.pattern];
  const voucherArgs=f=>[f.start,f.end,f.currency,f.search,f.pattern];

  return {
    async clientList(f,params) {
      const page=pageNumber(params), activity=params.get('activity')||'', verified=params.get('verified')||'';
      if (!['','active','inactive'].includes(activity) || !['','yes','no'].includes(verified)) {
        throw problem(400,'control_filters','Selecciona un estado de cliente válido.');
      }
      const range=milliseconds(f);
      const args=[...range,f.start,f.end,...range,searchPattern(f.search),f.search.toLowerCase()];
      const where=[activity,activity,activity,verified,verified,verified];
      const [stats,rows,count,series]=await Promise.all([clientAll.get(...args,...range),clientRows.all(...args,...where,pageSize,offset(page)),
        clientCount.get(...args,...where),clientActivity(f).all(...range)]);
      return {stats,rows,total:count.total,pages:totalPages(count.total),page,series};
    },
    async clientDetail(id,f,params) {
      const account=await clientSummary.get(id);
      if (!account) throw problem(404,'control_client','No se encontró la cuenta comercial.');
      const tab=params.get('tab')||'payments', page=pageNumber(params);
      if (!Object.hasOwn(histories,tab)) throw problem(400,'control_filters','Historial inválido.');
      const history=histories[tab];
      const args=[id,...(history.money?[f.start,f.end,f.currency]:milliseconds(f))];
      const [rows,count,usage]=await Promise.all([history.rows.all(...args,pageSize,offset(page)), history.count.get(...args),
        creditUsage.all(id,...milliseconds(f))]);
      return {account,tab,rows,page,total:count.total,pages:totalPages(count.total),usage};
    },
    async orderPage(f,page) {
      const [rows,count,totals]=await Promise.all([orderList.all(...orderArgs(f),pageSize,offset(page)),orderCount.get(...orderArgs(f)),
        orderTotals.all(...orderArgs(f))]);
      return {rows,total:count.total,pages:totalPages(count.total),page,totals};
    },
    orderDetail: id => orderDetail.get(id),
    orderReport: f => orderList.all(...orderArgs(f),10001,0),
    async voucherPage(f,page) {
      const [rows,groups,missing,series]=await Promise.all([voucherRows.all(...voucherArgs(f),pageSize,offset(page)),
        voucherTotals.all(...voucherArgs(f)),missingVoucher.get(f.start,f.end,f.currency),voucherSeries(f).all(...voucherArgs(f))]);
      const count=groups.reduce((sum,g)=>sum+g.count,0);
      return {rows,groups,count,total:count,pages:totalPages(count),page,missing:missing.count,series};
    },
    calendar: f=>calendarList.all(f.from,f.to),
    async addCalendar(data) {
      const id=randomUUID();
      if (!(await addCalendar.run(id,dateField(data.date),textField(data.title,100),textField(data.note??'',240,true))).changes) {
        throw problem(409,'control_calendar','El recordatorio ya existe.');
      }
      return {id};
    },
    audit,moderation,
  };
}
