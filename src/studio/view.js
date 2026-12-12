import emblems from '../visual-v2/emblemas.svg?no-inline';
import { translate } from './i18n.js';

export const $ = (selector) => document.querySelector(selector);
export const apiBase = '/api/v1';
export const jobPath = (id) => `/jobs/${encodeURIComponent(id)}`;

const iconPaths = {
  create: 'M12 2l1.9 5.2L19 9l-5.1 1.8L12 16l-1.9-5.2L5 9l5.1-1.8L12 2ZM5 14l1 2.8L9 18l-3 1.2L5 22l-1-2.8L1 18l3-1.2L5 14Zm13 0 1.1 2.9L22 18l-2.9 1.1L18 22l-1.1-2.9L14 18l2.9-1.1L18 14Z',
  library: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z M3 10h18',
  wallet: 'M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h13a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3V7m18 7h-5m1 0h.01',
  admin: 'M12 22s7-3 7-9V6l-7-3-7 3v7c0 6 7 9 7 9Zm-3-9 2 2 4-5',
  shield: 'M12 22s7-3 7-9V6l-7-3-7 3v7c0 6 7 9 7 9Zm-3-9 2 2 4-5',
  back: 'M20 12H4m6-6-6 6 6 6',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5 M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  moon: 'M20.9 13a9 9 0 1 1-10-10 7 7 0 0 0 10 10Z',
  user: 'M20 21a8 8 0 0 0-16 0m12-13a4 4 0 1 0-8 0 4 4 0 0 0 8 0Z',
  screen: 'M3 5h18v14H3z M10 9l5 3-5 3V9Z',
  close: 'm6 6 12 12M6 18 18 6',
};

export function paintIcon(container, name = container.dataset.icon) {
  if (!iconPaths[name]) return;
  const namespace = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(namespace, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('fill', 'none');
  icon.setAttribute('stroke', 'currentColor');
  icon.setAttribute('stroke-width', '1.6');
  icon.setAttribute('stroke-linecap', 'round');
  icon.setAttribute('stroke-linejoin', 'round');
  icon.setAttribute('focusable', 'false');
  const path = document.createElementNS(namespace, 'path');
  path.setAttribute('d', iconPaths[name]);
  icon.append(path);
  container.replaceChildren(icon);
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value != null) node.textContent = value;
  return node;
}

function action(label, name, id) {
  const node = element('button', 'button button-secondary button-small', label);
  node.type = 'button';
  node.dataset.action = name;
  node.dataset.id = id;
  return node;
}

const areaSignatures = new WeakMap();

function fillSection(selector, signature, create, language) {
  const container = $(selector);
  const key = JSON.stringify([language, signature]);
  if (areaSignatures.get(container) === key) return;
  const { action: activeAction, id: activeId } = document.activeElement?.dataset ?? {};
  const focusInside = container.contains(document.activeElement);
  container.replaceChildren(create());
  areaSignatures.set(container, key);
  if (focusInside && activeAction) {
    const target = [...container.querySelectorAll('[data-action]')].find((node) =>
      node.dataset.action === activeAction && node.dataset.id === activeId);
    target?.focus({ preventScroll: true });
  }
}

function blank(text) {
  return element('p', 'empty-state', text);
}

function statusName({ status, resultAvailable }) {
  return status === 'completed' && !resultAvailable ? 'deleted' : status;
}

export function credits(amount, language) {
  const value = new Intl.NumberFormat(language).format(amount);
  return `${value} ${translate(language, amount === 1 ? 'creditUnit' : 'creditUnits')}`;
}

export function price(minor, currency, language) {
  return new Intl.NumberFormat(language === 'es' ? 'es-PE' : 'en', { style: 'currency', currency }).format(minor / 100);
}

export function paintEmblem(target, type) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(namespace, 'use');
  use.setAttribute('href', `${emblems}#${type}`);
  svg.append(use);
  target.dataset.tier = type;
  target.append(svg);
}

function emblem(type) {
  const icon = element('span', 'credit-emblem');
  paintEmblem(icon, type);
  return icon;
}

function dateLabel(input, language, timeZone) {
  if (!input) return '';
  const date = new Date(input);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(date);
}

function jobRow(job, language, compact, config, related) {
  const t = (key) => translate(language, key);
  const row = element('li', compact ? 'job-row' : 'job-row library-card');
  const heading = element('div', 'job-main');
  const title = element('strong', 'job-prompt', job.prompt);
  const meta = element('p', 'job-meta', [job.aspect, `${job.seconds} s`, `${job.width} × ${job.height}`, job.creditType==='priority'?'GISR Priority':job.creditType==='standard'?'GISR Standard':null,
    job.sourceJobId?t('extension'):null,dateLabel(job.createdAt, language)].filter(Boolean).join(' · '));
  heading.append(title, meta);
  const right = element('div', 'job-aside');
  const status = statusName(job);
  const badge = element('span', 'status-chip', t(status));
  badge.dataset.status = status;
  right.append(badge);
  if (!compact) {
    const thumbnail = element('div', 'library-thumbnail');
    thumbnail.dataset.aspect = job.aspect;
    thumbnail.append(element('span','',job.aspect), element('small','',t('illustratedPreview')));
    row.append(thumbnail);
    const actions = element('div', 'job-actions');
    if (job.resultAvailable) {
      actions.append(action(t('play'), 'play', job.id));
      const download = element('a', 'button button-secondary button-small', t('download'));
      download.href = `${apiBase}${jobPath(job.id)}/media?download=1`;
      actions.append(download, action(t('deleteVideo'), 'delete', job.id));
      if (config.extensionMaximumSeconds && config.aspects.includes(job.aspect) && job.seconds + 5 <= config.extensionMaximumSeconds) {
        actions.append(action(t('extendVideo'), 'extend', job.id));
      }
    }
    if (related?.resultAvailable) {
      const original = action(t('sourceVideo'), 'play', related.id);
      actions.append(original);
    }
    if (job.status === 'queued') actions.append(action(t('cancel'), 'cancel', job.id));
    if (['completed', 'failed', 'rejected', 'in_review'].includes(job.status)) {
      actions.append(action(t('reportJob'), 'report', job.id));
    }
    right.append(actions);
  }
  row.append(heading, right);
  return row;
}

function jobList(jobs, language, compact, config) {
  const list = element('ul', 'job-list');
  const videos = new Map(jobs.map(job => [job.id,job]));
  for (const job of jobs) list.append(jobRow(job, language, compact, config, videos.get(job.sourceJobId)));
  return list;
}

export function renderJobs(jobs, latest, signedIn, language, providerMode, config) {
  const t = (key) => translate(language, key, providerMode);
  const empty = !signedIn ? 'libraryLogin' : jobs === undefined ? 'loadingJobs' : 'noJobs';
  fillSection('#latest-job', [latest, empty, providerMode], () => {
    return latest ? jobList([latest], language, true, config) : blank(t(empty));
  }, language);
  fillSection('#library-jobs', [jobs, empty, providerMode], () => {
    if (jobs?.length) return jobList(jobs, language, false, config);
    const state = element('div','library-empty');
    state.append(element('div','screen-art'),blank(t(empty)));
    return state;
  }, language);
}

function ledgerList(entries, language) {
  const t = (key) => translate(language, key);
  const list = element('ul', 'ledger-list');
  for (const entry of entries) {
    const row = element('li', 'ledger-row');
    const info = element('div');
    info.append(element('strong', '', t(entry.kind)), element('p', 'job-meta', dateLabel(entry.createdAt, language)));
    const numbers = element('div', 'ledger-values');
    const formatDelta = new Intl.NumberFormat(language, { signDisplay: 'exceptZero' });
    numbers.append(element('strong', '', `${t('available')} ${formatDelta.format(entry.availableDelta)}`));
    if (entry.reservedDelta) {
      numbers.append(element('span', 'job-meta', `${t('reserved')} ${formatDelta.format(entry.reservedDelta)}`));
    }
    row.append(info, numbers);
    list.append(row);
  }
  return list;
}

export function renderWallet(wallet, signedIn, language, providerMode, config) {
  const t = (key) => translate(language, key, providerMode);
  const format = new Intl.NumberFormat(language);
  $('#header-balance').textContent = wallet ? credits(wallet.available, language) : '—';
  $('#wallet-available').textContent = wallet ? format.format(wallet.available) : '—';
  $('#wallet-reserved').textContent = wallet ? format.format(wallet.reserved) : '—';
  const commercial = wallet?.commercial;
  $('#commercial-wallet').hidden = !commercial;
  $('#view-wallet').classList.toggle('has-commercial-wallet',Boolean(commercial));
  fillSection('#commercial-wallet', commercial ?? null, () => commercial ? commercialWallet(commercial, language, config) : document.createDocumentFragment(), language);
  fillSection('#wallet-ledger', [wallet?.ledger, signedIn, providerMode], () => {
    if (wallet?.ledger?.length) return ledgerList(wallet.ledger, language);
    return blank(t(signedIn ? 'noMovements' : 'walletLogin'));
  }, language);
}

function remainingTime(endsAt, language) {
  const milliseconds = Date.parse(endsAt) - Date.now();
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return '';
  const hours = Math.ceil(milliseconds / 3_600_000);
  return new Intl.RelativeTimeFormat(language).format(hours <= 48 ? hours : Math.ceil(hours / 24), hours <= 48 ? 'hour' : 'day');
}

function commercialWallet({ types, membership }, language, config) {
  const t = key => translate(language,key);
  const section = document.createDocumentFragment();
  const summary = element('div','wallet-summary credit-summary');
  summary.dataset.walletPanel = 'balance';
  const origins = {legacy:'walletSourceLegacy',purchase:'walletSourcePurchase',promotion:'walletSourcePromotion',membership:'walletSourceMembership',retry:'walletSourceRetry'};
  for (const [type,label] of [['standard','GISR Standard'],['priority','GISR Priority']]) {
    const balance = types[type];
    const card = element('article','panel credit-balance');
    card.dataset.tier = type;
    const head = element('header','credit-balance-head');
    head.append(emblem(type),element('h2','',label));
    const numbers = element('dl','credit-amounts');
    for (const [labelKey,value] of [['available',balance.available],['reserved',balance.reserved],['walletFuture',balance.future],['walletExpired',balance.expired]]) {
      const item = element('div');
      item.append(element('dt','',t(labelKey)), element('dd','',new Intl.NumberFormat(language).format(value)));
      numbers.append(item);
    }
    const sources = element('ul','credit-sources');
    for (const [source,amounts] of Object.entries(balance.sources)) {
      const row = element('li');
      row.append(element('span','',t(origins[source])),element('strong','',`${amounts.available} ${t('available').toLowerCase()}`),
        element('span','',`${amounts.reserved} ${t('walletHeldLower')}`));
      sources.append(row);
    }
    card.append(head,numbers,sources);
    summary.append(card);
  }
  section.append(summary);
  if (!membership) return section;
  const title = membership.plan.id;
  const name = `${t('walletMembership')} ${title[0].toUpperCase()+title.slice(1)}`;
  const expiry = `${t('walletAt')} ${dateLabel(membership.endsAt,language,'America/Lima')} (Lima)`;
  const banner = element('section','panel membership-banner');
  banner.dataset.tier = title;
  banner.dataset.walletPanel = 'balance';
  const bannerCopy = element('div');
  bannerCopy.append(element('h2','',name),element('p','job-meta',expiry));
  banner.append(emblem(title),bannerCopy);
  section.append(banner);

  const panel = element('section','panel list-panel membership-panel');
  panel.dataset.walletPanel = 'calendar';
  panel.dataset.tier = title;
  const panelHeader = element('header','calendar-header');
  const panelCopy = element('div');
  panelCopy.append(element('h2','',name),element('p','job-meta',expiry));
  const remaining = remainingTime(membership.endsAt,language);
  if (remaining) panelCopy.append(element('p','job-meta',`${t('walletEnds')} ${remaining}`));
  panelHeader.append(emblem(title),panelCopy);
  panel.append(panelHeader);
  if (membership.eligibleForRenewal) panel.append(element('p','notice',t('walletRenew')));
  const calendar = element('ol','membership-calendar');
  const statuses = {current:'walletCurrent',future:'walletFuture',expired:'walletExpired',reserved:'walletHeld',exhausted:'walletExhausted',partial:'walletPartial'};
  for (const day of membership.calendar) {
    const card = element('li','membership-day');
    card.dataset.status = day.status;
    card.dataset.balanceState = day.balanceState;
    const head = element('div','calendar-day-heading');
    head.append(element('strong','',`${t('walletDay')} ${day.day}`),element('span','calendar-day-state',t(statuses[day.balanceState])));
    const date = element('time','job-meta',dateLabel(day.start,language,'America/Lima'));
    date.dateTime = day.start;
    card.append(head,date);
    const today = day.status==='current' && remainingTime(day.end,language);
    if (today) card.append(element('span','calendar-remaining',`${t('walletEnds')} ${today}`));
    for (const [type,balance] of Object.entries(day.credits)) {
      const credit = element('div','calendar-credit');
      credit.dataset.tier = type;
      const label = type==='priority'?'Priority':'Standard';
      credit.append(element('strong','',`${label} ${balance.available}/${balance.allocated}`));
      const meter = element('meter','calendar-meter');
      meter.max = Math.max(1,balance.allocated);
      meter.value = balance.available;
      meter.setAttribute('aria-label',`${label} ${t('available').toLowerCase()}`);
      credit.append(meter,element('span','job-meta',`${balance.consumed} ${t('walletUsed')} · ${balance.reserved} ${t('walletHeldLower')} · ${balance.expired} ${t('walletExpiredLower')}`),
        element('span','job-meta',`${Math.floor(balance.available/(config.creditRates[5]))} ${t('walletVideoEquivalent')}`));
      card.append(credit);
    }
    calendar.append(card);
  }
  panel.append(calendar);
  section.append(panel);
  return section;
}

function packageCards(packages, language, config) {
  const t = key => translate(language,key);
  const fragment = document.createDocumentFragment();
  const free = config.plans?.find(plan=>plan.id==='free');
  const displayed = free ? [{plan:free,amountMinor:free.amountMinor,currency:config.currency},...packages] : packages;
  for (const item of displayed) {
    const card = element('article', 'panel package-card');
    const type = item.plan?.id ?? item.creditType;
    const title = item.plan ? `${t('walletMembership')} ${type[0].toUpperCase()+type.slice(1)}`
      : type ? `GISR ${type==='priority'?'Priority':'Standard'}` : credits(item.credits,language);
    if (type) {
      card.dataset.tier = type;
      card.dataset.offerKind = item.plan ? 'plan' : 'topup';
      const art = element('div','offer-art');
      art.append(emblem(type));
      if (!item.plan && item.credits >= 100) art.classList.add('offer-art-large');
      card.append(art);
    }
    card.append(element('h3','',title),element('strong','offer-price',price(item.amountMinor,item.currency,language)));
    if (item.plan) {
      const plan = item.plan;
      card.append(element('span','job-meta',`${t('walletTerm')} ${plan.days} ${t('walletDays')}`));
      const list = element('ul','offer-benefits');
      const totalClips = [plan.standard,plan.priority].reduce((total,value)=>total+Math.floor(value*plan.days/config.creditRates[5]),0);
      for (const line of [`${plan.standard} Standard + ${plan.priority} Priority ${t('walletPlanDay')}`,
        `${totalClips} ${t('walletVideoEquivalent')}`,`${plan.retentionDays} ${t('walletRetention')}`,`${plan.pendingLimit} ${t('walletPending')}`,
        ...(item.id?[t('walletPlanFuture'),t('walletOnDemand')]:[])]) list.append(element('li','',line));
      card.append(list);
    } else {
      const bonus = item.bonus ?? Math.max(0,item.credits-Math.floor(item.amountMinor/100));
      if (type) card.append(element('p','offer-units',credits(item.credits,language)),element('p','job-meta',`${item.approximateVideos} ${t('walletVideoEquivalent')} · ${t('walletNoExpiry')}`),
        element('p','job-meta',`${(item.amountMinor / item.credits / 100).toLocaleString(language,{style:'currency',currency:item.currency,minimumFractionDigits:2,maximumFractionDigits:3})} ${t('walletPerCredit')}`));
      if (bonus) card.append(element('span','offer-bonus',`${t('checkoutExtra')} +${credits(bonus,language)}`));
      if (item.savedMinor) card.append(element('span','job-meta',`${t('walletSaving')} ${price(item.savedMinor,item.currency,language)}`));
    }
    if (item.id) card.append(action(t('createDemoOrder'), 'order', item.id));
    fragment.append(card);
  }
  return fragment;
}

export const checkoutMethods = {'demo-card':'checkoutCard','demo-wallet':'checkoutWallet','demo-transfer':'checkoutTransfer'};
export const checkoutStates = {created:'pending',confirmed:'approved',requires_authentication:'checkoutAuth',
  authorized:'checkoutAuthorized',captured:'checkoutCaptured',cancelled:'checkoutCanceled',expired:'checkoutExpired'};
const checkoutReasons = {insufficient_funds:'checkoutInsufficient',security:'checkoutSecurity'};

export function checkoutSummary(item,language) {
  return `${credits(item.credits,language)} · ${price(item.amountMinor,item.currency,language)} ${item.currency}`;
}

function paymentList(payments, language) {
  const t = (key) => translate(language, key);
  const list = element('ul', 'job-list payment-list');
  for (const payment of payments) {
    const row = element('li', 'job-row');
    const label = element('div', 'job-main');
    label.append(
      element('strong', '', checkoutSummary(payment,language)),
      element('p', 'job-meta', `${dateLabel(payment.createdAt, language)} · ${t(checkoutMethods[payment.method] ?? 'checkoutCard')}`),
      ...(checkoutReasons[payment.reason]?[element('p','job-meta',t(checkoutReasons[payment.reason]))]:[]),
      ...(payment.refundedMinor?[element('p','job-meta',t('checkoutRefunded')+' · '+price(payment.refundedMinor,payment.currency,language))]:[]),
      ...(payment.chargebackMinor?[element('p','job-meta',t('checkoutChargeback')+' · '+price(payment.chargebackMinor,payment.currency,language))]:[]),
      ...(payment.refundRequests?[element('p','job-meta',t('checkoutRefundPending'))]:[]),
    );
    const right = element('div', 'job-aside');
    const status = element('span', 'status-chip', t(checkoutStates[payment.state] ?? payment.status));
    status.dataset.status = payment.status;
    right.append(status);
    if (['created','pending','requires_authentication','authorized','captured'].includes(payment.state)) {
      right.append(action(t(payment.state==='captured'?'checkoutCheck':'checkoutResume'),'checkout-resume',payment.id));
    }
    if (payment.status === 'approved' && !payment.refundRequests && payment.refundedMinor+payment.chargebackMinor<payment.amountMinor) right.append(action(t('checkoutRefund'),'checkout-refund',payment.id));
    row.append(label, right);
    list.append(row);
  }
  return list;
}

export function renderPayments(packages, payments, signedIn, language, config) {
  const section = $('#wallet-payments');
  section.hidden = !signedIn || !packages?.length;
  if (section.hidden) {
    // Clear payment data immediately when the session changes.
    fillSection('#credit-packages', null, () => document.createDocumentFragment(), language);
    fillSection('#payment-orders', null, () => document.createDocumentFragment(), language);
    return;
  }
  fillSection('#credit-packages', [packages, config.creditRates], () => packageCards(packages, language, config), language);
  fillSection('#payment-orders', payments, () => {
    return payments?.length ? paymentList(payments, language) : blank(translate(language, 'noPayments'));
  }, language);
}

export function renderBilling(docs,enabled,language) {
  const t=key=>translate(language,key);
  $('#wallet-billing').hidden=!enabled&&!docs?.length;
  fillSection('#billing-list',docs,()=>{
    if (!docs?.length) return blank(t('billingEmpty'));
    const list=element('ul','job-list');
    for (const row of docs) {
      const item=element('li','job-row');
      const label=element('div','job-main');
      label.append(element('strong','',t('billing'+row.kind)),
        element('p','job-meta',[row.sequence_no?row.series+'-'+String(row.sequence_no).padStart(8,'0'):null,
          row.document_day,price(row.amount_minor,row.currency,language)].filter(Boolean).join(' · ')),
        element('span','status-chip',t('billing'+row.state)));
      const controls=element('div','job-actions');
      if (['simulated_accepted','simulated_rejected'].includes(row.state)) {
        const path=apiBase+'/billing/documents/'+encodeURIComponent(row.id);
        const file=(name,url)=>{const a=element('a','button button-secondary button-small',t(name));a.href=url;return a;};
        const preview=file('billingPreview',path+'/pdf?view=inline');
        preview.target='_blank'; preview.rel='noopener';
        controls.append(preview,file('downloadVoucher',path+'/pdf'),file('billingXml',path+'/xml'));
      }
      if (!row.requests) controls.append(action(t('billingCorrection'),'billing-correction',row.id));
      item.append(label,controls);list.append(item);
    }
    return list;
  },language);
}

function voucherDownload(id, language) {
  const link = element('a', 'button button-secondary button-small', translate(language, 'downloadVoucher'));
  link.href = `${apiBase}/vouchers/${encodeURIComponent(id)}`;
  return link;
}

const mailStatuses = {
  queued: 'mailQueued', sending: 'mailSending', simulated: 'mailSimulated', accepted: 'mailAccepted',
  expired: 'mailExpired', suppressed: 'mailSuppressed', failed: 'mailFailed',
};

export function renderFinance(voucherPage, mail, { signedIn, previewMail, language }) {
  const t = key => translate(language, key);
  $('#wallet-vouchers').hidden = !signedIn;
  $('#voucher-more').hidden = !signedIn || !voucherPage?.next;
  fillSection('#voucher-list', signedIn ? voucherPage?.vouchers : null, () => {
    const vouchers = signedIn && voucherPage?.vouchers;
    if (!vouchers?.length) return blank(t(vouchers ? 'noVouchers' : 'loadingVouchers'));
    const list = element('ul', 'job-list');
    for (const voucher of vouchers) {
      const entry = element('div', 'job-main');
      entry.append(
        element('strong', '', `${price(voucher.amountMinor, voucher.currency, language)} · ${t('approved')}`),
        element('p', 'job-meta', `${voucher.number} · ${dateLabel(voucher.recordedAt, language, 'America/Lima')}`),
        element('p', 'job-meta', `${credits(voucher.credits, language)} · ${voucher.transactionId}`),
      );
      const row = element('li', 'job-row');
      row.append(entry, voucherDownload(voucher.id, language));
      list.append(row);
    }
    return list;
  }, language);

  $('#wallet-mail').hidden = !previewMail;
  fillSection('#mail-list', previewMail ? mail : null, () => {
    if (!previewMail || !mail?.length) return blank(t(mail ? 'mailEmpty' : 'loadingMail'));
    const list = element('ul', 'job-list');
    for (const message of mail) {
      const entry = element('div', 'job-main');
      entry.append(element('strong', '', message.subject), element('p', 'job-meta',
        `${t(mailStatuses[message.status])} · ${dateLabel(message.sentAt ?? message.createdAt, language)}`));
      if (message.error) entry.append(element('p', 'job-meta', `${t('mailRetryError')} · ${message.error}`));
      const row = element('li', 'job-row');
      row.append(entry, action(t('openMail'), 'open-mail', message.id));
      list.append(row);
    }
    return list;
  }, language);
}

export function renderMailMessage(message, language) {
  $('#mail-message-title').textContent = message?.subject ?? '';
  $('#mail-message-recipient').textContent = message?.recipient ?? '';
  $('#mail-message-body').textContent = message?.message ?? '';
  $('#mail-message-detail').textContent = message?.detail ?? '';
  const buttons = $('#mail-message-actions');
  buttons.replaceChildren();
  if (message?.action?.path.startsWith('/studio/')) {
    const link = element('a', 'button button-primary button-small', message.action.label);
    link.href = message.action.path;
    buttons.append(link);
  } else if (message && ['verification', 'password_reset'].includes(message.kind)) {
    buttons.append(element('p', 'job-meta', translate(language, 'mailTokenClosed')));
  }
  if (message?.voucherId) buttons.append(voucherDownload(message.voucherId, language));
}

export function renderPreview(job, selectedAspect, language, providerMode) {
  const t = (key) => translate(language, key, job?.providerMode ?? providerMode);
  const video = $('#preview-video');
  const download = $('#download-video');
  const badge = $('#preview-status');
  const progress = $('#preview-progress');
  const status = job ? statusName(job) : 'ready';
  const media = job?.resultAvailable ? `${apiBase}${jobPath(job.id)}/media` : null;
  const titles = {
    queued: 'queuedDetail',
    processing: 'processingDetail',
    validating: 'processingDetail',
    failed: 'failedDetail',
    in_review: 'in_reviewDetail',
    rejected: 'rejectedDetail',
    deleted: 'deleteIntro',
  };
  $('#viewfinder').dataset.aspect = job?.aspect ?? selectedAspect;
  $('#preview-output-kind').textContent = t('mockOutput');
  video.setAttribute('aria-label', t('simulatedVideo'));
  badge.textContent = t(status);
  badge.dataset.status = status;
  $('#empty-preview').hidden = Boolean(media);
  $('#empty-preview-title').textContent = t(job ? status : 'previewEmpty');
  $('#empty-preview-detail').textContent = t(titles[status] ?? (job ? '' : 'previewEmptyDetail'));
  progress.hidden = !['processing', 'validating'].includes(status);
  progress.removeAttribute('value');
  $('#preview-stage').dataset.status = status;
  video.hidden = !media;
  download.hidden = !media;
  if (media && video.getAttribute('src') !== media) {
    video.src = media;
    download.href = `${media}?download=1`;
  }
  if (!media && video.hasAttribute('src')) {
    video.pause();
    video.removeAttribute('src');
    video.load();
    download.removeAttribute('href');
  }
}

export function renderAdmin(overview, loading, language, providerMode) {
  const t = (key) => translate(language, key, providerMode);
  fillSection('#admin-metrics', [overview, loading, providerMode], () => {
    if (!overview) return blank(loading ? t('adminLoading') : t('forbidden'));
    const { jobs, wallets, payments } = overview;
    const number = (value) => typeof value === 'number' ? new Intl.NumberFormat(language).format(value) : '—';
    const approvedAmount = payments?.currency && typeof payments.totalApprovedMinor === 'number'
      ? price(payments.totalApprovedMinor, payments.currency, language)
      : '—';
    const groups = [
      ['jobsGroup', [
        ['queued', number(jobs?.queued ?? jobs?.statusCounts?.queued)],
        ['processing', number(jobs?.processing ?? jobs?.statusCounts?.processing)],
        ['completed', number(jobs?.completed ?? jobs?.statusCounts?.completed)],
        ['failed', number(jobs?.failed ?? jobs?.statusCounts?.failed)],
        ['generatedSeconds', number(jobs?.generatedSeconds)],
      ]],
      ['walletGroup', [
        ['available', number(wallets?.available ?? jobs?.availableCredits)],
        ['reserved', number(wallets?.reserved ?? jobs?.reservedCredits)],
        ['privacyRequests', number(overview.privacyRequests?.open)],
      ]],
    ];
    if (providerMode === 'mock') {
      groups.push(['paymentsGroup', [
        ['total', number(payments?.orders)],
        ['approved', number(payments?.approved)],
        ['pending', number(payments?.pending)],
        ['sold', number(payments?.creditsSold)],
        ['approvedAmount', approvedAmount],
      ]]);
    }
    const fragment = document.createDocumentFragment();
    for (const [heading, metrics] of groups) {
      const panel = element('section', 'panel list-panel admin-metrics');
      const list = element('dl');
      panel.append(element('h2', '', t(heading)), list);
      for (const [label, value] of metrics) {
        const row = element('div', 'ledger-row');
        row.append(element('dt', '', t(label)), element('dd', '', value));
        list.append(row);
      }
      fragment.append(panel);
    }
    return fragment;
  }, language);
}

export function renderAdminTools(moderation, packages, language) {
  const t = (key) => translate(language, key);
  const fillReview = (selector, items, config) => fillSection(selector, items, () => {
    if (!items?.length) return blank(t(config.empty));
    const list = element('ul', 'job-list');
    for (const item of items) {
      const row = element('li', 'job-row moderation-row');
      const info = element('div', 'job-main');
      info.append(element('strong', 'job-prompt', config.label(item)));
      info.append(element('p', 'job-meta', dateLabel(item.createdAt, language)));
      row.append(info);
      if (config.allow(item)) row.append(action(t(config.title), config.action, item.id));
      else row.append(element('span', 'status-chip', t('reportClosed')));
      list.append(row);
    }
    return list;
  }, language);
  fillReview('#review-jobs', moderation?.pending, {
    empty: 'reviewEmpty', title: 'rejectJob', action: 'reject-job',
    label: (item) => item.prompt, allow: () => true,
  });
  fillReview('#admin-reports', moderation?.reports, {
    empty: 'reportsEmpty', title: 'closeReport', action: 'close-report',
    label: (item) => item.reason, allow: (item) => item.status === 'open',
  });
  fillSection('#admin-packages', packages, () => {
    const list = element('ul', 'job-list');
    for (const item of packages ?? []) {
      const row = element('li', 'job-row');
      row.append(
        element('strong', 'job-main', `${credits(item.credits, language)} · ${price(item.amountMinor, item.currency, language)}`),
        action(t('editPackage'), 'edit-price', item.id),
      );
      list.append(row);
    }
    return list;
  }, language);
}
