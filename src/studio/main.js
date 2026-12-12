import './style.css';
import './visual-v2.css';
import { bindPresentation, configureWalletNavigation, decorateChoices, durationCards } from './presentation.js';
import { localize, translate } from './i18n.js';
import {
  $, apiBase, credits, jobPath, paintIcon, price,
  renderAdmin, renderAdminTools, renderFinance, renderJobs, renderMailMessage, renderPayments, renderPreview, renderWallet,
  checkoutMethods, checkoutSummary, renderBilling,
} from './view.js';

const authDialog = $('#auth-dialog');
const generator = $('#generator-form');
const demoDimensions = { '16:9': [1280, 720], '9:16': [720, 1280], '3:2': [1080, 720], '2:3': [720, 1080], '1:1': [960, 960] };
const demoVideoConfig = { aspects: Object.keys(demoDimensions), dimensions: demoDimensions, durations: [5], fps: 24, providerMode: 'mock' };
const pendingStates = new Set(['queued', 'processing', 'validating']);
const views = ['studio', 'library', 'wallet', 'settings', 'admin'];
const viewLabels = { studio: 'studio', library: 'library', wallet: 'credits', settings: 'settings', admin: 'admin' };

function preference(name) {
  try {
    return localStorage.getItem(`gisr-studio-${name}`);
  } catch {
    return null;
  }
}

function savePreference(name, value) {
  try {
    localStorage.setItem(`gisr-studio-${name}`, value);
  } catch {
    // Preferences are optional when browser storage is unavailable.
  }
}

const state = {
  language: preference('language') === 'en' ? 'en' : 'es',
  theme: preference('theme') === 'light' ? 'light' : 'dark',
  view: 'studio',
  account: null,
  scope: 0,
  authMode: 'login',
  quoteVersion: 0,
  extension: null,
  currentJobId: null,
  pendingKeys: new Map(),
  videoConfig: demoVideoConfig,
  configReady: false,
  configConfirmed: false,
};

const providerMode = () => state.videoConfig.providerMode;
const demoMode = () => providerMode() === 'mock';
const allowsDemoAuth = () => state.configConfirmed && demoMode();
const t = (key) => translate(state.language, key, providerMode());
const isAdmin = () => Boolean(state.account?.user.studioRole);
const managesPricing = () => ['owner','legacy'].includes(state.account?.user.studioRole);
let configTask;

function makeError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

async function api(path, { method = 'GET', body, key } = {}) {
  const headers = new Headers({ Accept: 'application/json' });
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (key) headers.set('Idempotency-Key', key);
  let response;
  try {
    response = await fetch(apiBase + path, {
      method, credentials: 'same-origin', headers, cache: 'no-store',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw makeError(0, 'network_error');
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = data?.error;
    throw makeError(response.status, error?.code, error?.message);
  }
  return data;
}

const errorLabels = {
  network_error: 'connectionError',
  unauthorized: 'unauthorized',
  forbidden: 'forbidden',
  rate_limited: 'rateLimit',
  invalid_credentials: 'invalidCredentials',
  mfa_required: 'invalidCredentials',
  invalid_token: 'invalidToken',
  invalid_email: 'invalidEmail',
  invalid_password: 'invalidPassword',
  email_registered: 'alreadyRegistered',
  email_unverified: 'verifyEmail',
  policy_required: 'policyNotice',
  insufficient_credits: 'lowBalance',
  invalid_status: 'invalidStatus',
};

function errorMessage(error) {
  const label = errorLabels[error.code?.toLowerCase()];
  if (label) return t(label);
  if (state.language === 'es' && error.status >= 400 && error.status < 500 && error.message) return error.message;
  if (error.status === 409) return t('conflict');
  return t(error.status >= 400 && error.status < 500 ? 'invalidRequest' : 'genericError');
}

function notice(selector, message = '') {
  const item = $(selector);
  item.textContent = message;
  item.hidden = !message;
}

function announce(key) {
  notice('#app-error');
  notice('#app-alert', t(key));
}

function showError(error, selector = '#app-error') {
  if (selector === '#app-error') notice('#app-alert');
  notice(selector, errorMessage(error));
}

function updateTheme() {
  document.documentElement.dataset.theme = state.theme;
  const theme = $('#theme-toggle');
  theme.setAttribute('aria-label', t(state.theme === 'dark' ? 'lightTheme' : 'darkTheme'));
  paintIcon(theme.querySelector('[data-icon]'), state.theme === 'dark' ? 'sun' : 'moon');
}

function videoSettings() {
  const aspect = generator.elements.aspect.value;
  const seconds = Number($('#duration-select').value);
  if (!state.videoConfig.creditTypes) return { aspect, seconds };
  const { creditType, allowFuture, allowPurchased, futureDay } = generator.elements;
  return { aspect, seconds, creditType: creditType.value, allowFuture: allowFuture.checked, allowPurchased: allowPurchased.checked,
    ...(allowFuture.checked && futureDay.value ? { futureDay: Number(futureDay.value) } : {}),
    ...(state.extension ? { sourceJobId: state.extension.id } : {}),
  };
}

function setVideoControls() {
  const { aspects, extensionMaximumSeconds } = state.videoConfig;
  const durations = state.videoConfig.durations.filter(seconds => !state.extension || seconds + state.extension.seconds <= extensionMaximumSeconds);
  const previous = videoSettings();
  const defaultAspect = aspects.includes('16:9') ? '16:9' : aspects[0];
  const aspectOptions = document.createDocumentFragment();
  for (const aspect of state.extension ? [state.extension.aspect] : aspects) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.name = 'aspect';
    input.type = 'radio';
    input.value = aspect;
    input.defaultChecked = aspect === defaultAspect;
    const span = document.createElement('span');
    const shape = document.createElement('i');
    shape.setAttribute('aria-hidden', 'true');
    span.append(shape, aspect);
    label.append(input, span);
    aspectOptions.append(label);
  }
  $('#aspect-options').replaceChildren(aspectOptions);
  generator.elements.aspect.value = state.extension?.aspect ?? (aspects.includes(previous.aspect) ? previous.aspect : defaultAspect);
  const duration = $('#duration-select');
  const defaultSeconds = durations.includes(5) ? 5 : durations[0];
  duration.replaceChildren(...durations.map((seconds) => new Option(`${seconds} s`, seconds, seconds === defaultSeconds)));
  duration.value = durations.includes(previous.seconds) ? previous.seconds : defaultSeconds;
  duration.hidden = durations.length === 1;
  $('#fixed-duration').hidden = durations.length !== 1;
  $('#fixed-duration').textContent = `${durations[0]} s`;
  durationCards(state.videoConfig, durations);
}

async function loadVideoConfig() {
  try {
    const config = await api('/config');
    if (!['mock', 'runpod-pod'].includes(config.providerMode)
      || !Array.isArray(config.aspects) || !config.aspects.length
      || !Array.isArray(config.durations) || !config.durations.length) {
      throw makeError(500, 'invalid_config');
    }
    state.videoConfig = { ...demoVideoConfig, ...config };
    if (!demoMode() || config.aspects.join() !== demoVideoConfig.aspects.join()
      || config.durations.join() !== demoVideoConfig.durations.join()) setVideoControls();
    state.configConfirmed = true;
    $('#commercial-credits').hidden = !config.creditTypes;
  } catch {
    // Retain the local demo's defaults if a development server supplies no configuration.
  }
  state.configReady = true;
  updateLocale();
  if (state.view === 'wallet') void loadWallet();
  if (state.view === 'admin') void loadAdmin();
  void quoteFor(videoSettings()).catch(() => {});
}

function render() {
  const signedIn = Boolean(state.account);
  $('#auth-open').hidden = signedIn;
  $('#session-menu').hidden = !signedIn;
  $('#account-email').textContent = state.account?.user.email ?? '';
  $('#nav-admin').hidden = !isAdmin();
  $('#breadcrumb-current').textContent = t(viewLabels[state.view]);
  const latest = state.jobs?.[0];
  const selected = state.jobs?.find((job) => job.id === state.currentJobId) ?? latest;
  renderJobs(state.jobs, latest, signedIn, state.language, providerMode(), state.videoConfig);
  const settings = videoSettings();
  renderPreview(selected, settings.aspect, state.language, providerMode());
  renderWallet(state.account?.wallet, signedIn, state.language, providerMode(), state.videoConfig);
  const calendar = state.account?.wallet.commercial?.membership?.calendar ?? [];
  const futureSelect = generator.elements.futureDay;
  const future = calendar.filter(day=>day.status==='future');
  const chosenDay = futureSelect.value;
  const availableDays = state.language + ':' + future.map(day=>day.day).join();
  if (availableDays !== futureSelect.dataset.days) {
    futureSelect.dataset.days = availableDays;
    futureSelect.replaceChildren(new Option(t('futureNext'),''),...future.map(day=>new Option(t('walletDay')+' '+day.day,day.day)));
    if (future.some(day=>String(day.day)===chosenDay)) futureSelect.value = chosenDay;
  }
  $('#future-day-label').hidden = !future.length || !generator.elements.allowFuture.checked;
  $('#extension-clear').hidden = !state.extension;
  renderPayments(state.packages, state.payments, signedIn && demoMode(), state.language, state.videoConfig);
  renderBilling(signedIn?state.billingDocs:[],signedIn&&state.billingOptions?.enabled,state.language);
  renderFinance(state.voucherPage, state.mail, { signedIn, previewMail: signedIn && allowsDemoAuth(), language: state.language });
  configureWalletNavigation({ available: Boolean(state.account?.wallet.commercial), hasMembership: Boolean(state.account?.wallet.commercial?.membership), language: state.language });
  const extend = $('#extend-video');
  extend.hidden = !selected?.resultAvailable || !state.videoConfig.extensionMaximumSeconds
    || !state.videoConfig.aspects.includes(selected.aspect) || selected.seconds + 5 > state.videoConfig.extensionMaximumSeconds;
  extend.dataset.id = selected?.id ?? '';
  renderAdmin(isAdmin() ? state.overview : null, isAdmin() && !state.adminError, state.language, providerMode());
  renderAdminTools(isAdmin() ? state.moderation : null, isAdmin() && demoMode() ? state.adminPackages : null, state.language);
  $('#demo-reconciliation').hidden = !state.configReady || !demoMode() || !managesPricing();
  $('#demo-pricing').hidden = !state.configReady || !demoMode() || !managesPricing();
  updateQuoteLabel(settings);
}

function quoteAmount(quote) {
  const totalCredits = credits(quote.credits, state.language);
  return demoMode() && !quote.creditType ? totalCredits : `${totalCredits} · ${price(quote.amountMinor, quote.currency, state.language)}`;
}

function updateQuoteLabel(settings = videoSettings()) {
  const { aspect, seconds } = settings;
  const quote = state.quote?.aspect === aspect && state.quote.seconds === seconds
    && state.quote.creditType === settings.creditType && state.quote.sourceJobId === settings.sourceJobId ? state.quote : null;
  const dimensions = quote ? [quote.width, quote.height] : state.videoConfig.dimensions?.[aspect];
  $('#resolution').textContent = dimensions?.join(' × ') ?? '—';
  $('#frame-rate').textContent = `${quote?.fps ?? state.videoConfig.fps} FPS`;
  $('#quote-value').textContent = quote ? quoteAmount(quote) : '—';
  decorateChoices(state.videoConfig, settings, state.language);
  const extension = $('#extension-summary');
  extension.hidden = !state.extension;
  if (state.extension) extension.textContent = `${state.extension.seconds} s originales + ${seconds} s adicionales = ${state.extension.seconds + seconds} s finales`;

  notice('#quote-error', state.quoteError ? t('quoteError') : '');
}

function updateLocale() {
  localize(state.language, providerMode());
  const languageButton = $('#language-toggle');
  const english = state.language === 'en';
  languageButton.textContent = english ? 'ES' : 'EN';
  languageButton.lang = english ? 'es' : 'en';
  languageButton.setAttribute('aria-label', english ? 'Cambiar a español' : 'Switch to English');
  updateTheme();
  configureAuth(false);
  render();
}

let pollTimer;
let refreshPromise;
let adminRequest;
let walletVersion = 0;

function setAccount(account) {
  if (state.account?.user.id !== account?.user.id) {
    state.scope += 1;
    state.jobs = undefined;
    state.payments = undefined;
    state.packages = undefined;
    state.paymentMethods = undefined;
    state.billingOptions=undefined;
    state.billingDocs=undefined;
    state.billingProfiles=undefined;
    $('#billing-correction-dialog').close();
    state.checkout = null;
    $('#checkout-dialog').close();
    $('#payment-refund-dialog').close();
    state.voucherPage = undefined;
    state.mail = undefined;
    state.overview = undefined;
    state.moderation = undefined;
    state.adminPackages = undefined;
    state.adminError = false;
    state.currentJobId = null;
    state.pendingKeys.clear();
    clearTimeout(pollTimer);
    refreshPromise = null;
    adminRequest = null;
    $('#session-menu').open = false;
    $('#mail-dialog').close();
    renderMailMessage(null, state.language);
    notice('#privacy-reference');
  }
  state.account = account;
  if (!account && state.extension) { state.extension = null; setVideoControls(); }
  render();
}

async function restoreSession() {
  const scope = state.scope;
  try {
    const account = await api('/account');
    if (state.scope === scope) {
      setAccount(account);
      void refresh();
      if (state.view === 'admin') void loadAdmin();
    }
  } catch (error) {
    if (state.scope === scope && error.status !== 401) showError(error);
  }
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (state.jobs?.some((job) => pendingStates.has(job.status)) && !document.hidden) {
    pollTimer = setTimeout(() => void refresh(), 2500);
  }
}

function refresh() {
  if (!state.account) return Promise.resolve();
  if (refreshPromise) return refreshPromise;
  const scope = state.scope;
  const pending = Promise.all([api('/account'), api('/jobs')])
    .then(([account, { jobs }]) => {
      if (state.scope !== scope) return;
      state.account = account;
      state.jobs = jobs;
      render();
    })
    .catch((error) => {
      if (state.scope !== scope) return;
      if (error.status === 401) {
        setAccount(null);
        routeTo('studio');
      }
      showError(error);
    })
    .finally(() => {
      if (refreshPromise === pending) {
        refreshPromise = null;
        schedulePoll();
      }
    });
  refreshPromise = pending;
  return pending;
}

async function refreshAfterChange() {
  const scope = state.scope;
  await refreshPromise;
  if (state.scope === scope) await refresh();
}

async function loadWallet() {
  if (!state.account || !state.configReady) return;
  const scope = state.scope;
  const version = ++walletVersion;
  const requests = [api('/vouchers')];
  requests.push(demoMode()?api('/packages'):null,demoMode()?api('/payments'):null,allowsDemoAuth()?api('/mail/demo'):null,
    demoMode()?api('/billing/options'):null,api('/billing/documents'));
  const [vouchers, packages, payments, mail, billingOptions, billingDocs] = await Promise.allSettled(requests);
  if (scope !== state.scope || version !== walletVersion) return;
  if (vouchers.status === 'fulfilled') state.voucherPage = vouchers.value;
  if (packages?.status === 'fulfilled' && packages.value) {
    state.packages = packages.value.packages;
    state.paymentMethods = packages.value.methods;
  }
  if (payments?.status === 'fulfilled' && payments.value) state.payments = payments.value.payments;
  if (mail?.status === 'fulfilled' && mail.value) state.mail = mail.value.mail;
  if (billingOptions.status==='fulfilled') state.billingOptions=billingOptions.value;
  if (billingDocs.status==='fulfilled') state.billingDocs=billingDocs.value;
  const error = [vouchers, packages, payments, mail,billingOptions,billingDocs].find(result => result?.status === 'rejected');
  if (error) showError(error.reason);
  render();
}

async function loadOlderVouchers() {
  const page = state.voucherPage;
  if (!page?.next) return;
  const older = await api(`/vouchers?before=${encodeURIComponent(page.next)}`);
  if (state.voucherPage !== page) return;
  state.voucherPage = { vouchers: [...page.vouchers, ...older.vouchers], next: older.next };
  render();
}

async function refreshMail() {
  const scope = state.scope;
  const { mail } = await api('/mail/demo');
  if (scope !== state.scope) return;
  state.mail = mail;
  render();
}

async function openMail(id) {
  const scope = state.scope;
  const message = await api(`/mail/demo/${encodeURIComponent(id)}`);
  if (state.scope !== scope || state.view !== 'wallet') return;
  renderMailMessage(message, state.language);
  const dialog = $('#mail-dialog');
  if (!dialog.open) dialog.showModal();
}

async function loadDemoPayments() {
  if (!state.account || !state.configReady || !demoMode()) return;
  const scope = state.scope;
  try {
    const [{ packages, methods }, { payments }] = await Promise.all([api('/packages'), api('/payments')]);
    if (state.scope !== scope) return;
    state.packages = packages;
    state.paymentMethods = methods;
    state.payments = payments;
    render();
  } catch (error) {
    if (state.scope === scope) showError(error);
  }
}

function loadAdmin() {
  if (!isAdmin() || !state.configReady || adminRequest) return adminRequest;
  const scope = state.scope;
  const packagesRequest = demoMode() ? api('/packages') : { packages: [] };
  const pending = Promise.all([api('/admin/overview'), api('/admin/moderation'), packagesRequest])
    .then(([overview, moderation, { packages }]) => {
      if (state.scope !== scope) return;
      state.overview = overview;
      state.moderation = moderation;
      state.adminPackages = packages;
      state.adminError = false;
      render();
    })
    .catch((error) => {
      if (state.scope !== scope) return;
      state.adminError = true;
      render();
      showError(error);
    })
    .finally(() => {
      if (adminRequest === pending) adminRequest = null;
    });
  adminRequest = pending;
  return pending;
}

function routeTo(view, focus = true) {
  if (!views.includes(view)) view = 'studio';
  if (view === 'admin' && !isAdmin()) view = 'studio';
  if (view === 'settings' && !state.account) view = 'studio';
  const changed = state.view !== view;
  state.view = view;
  for (const name of views) {
    $(`#view-${name}`).hidden = view !== name;
    const link = $(`#nav-${name}`);
    if (view === name) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (changed && view !== 'studio') $('#preview-video').pause();
  render();
  if (focus && changed) $(`#${view}-title`).focus({ preventScroll: false });
  if (view === 'wallet') void loadWallet();
  if (view === 'admin') void loadAdmin();
}

function activeHash() {
  return location.hash.slice(1);
}

function navigate(view) {
  if (activeHash() === view) routeTo(view);
  else location.hash = view;
}

function updateCharacterCount() {
  const field = $('#prompt');
  $('#prompt-length').textContent = `${field.value.length} / ${field.maxLength}`;
}

async function quoteFor(settings) {
  const version = ++state.quoteVersion;
  state.quoteError = false;
  updateQuoteLabel(settings);
  try {
    const quote = await api('/quote', { method: 'POST', body: settings });
    if (version === state.quoteVersion) {
      state.quote = quote;
      updateQuoteLabel();
    }
    return quote;
  } catch (error) {
    if (version === state.quoteVersion) {
      state.quoteError = true;
      updateQuoteLabel();
    }
    throw error;
  }
}

function bookingSignature({expectedAllocation,...input}) {
  return JSON.stringify(input);
}

function bookingKey(namespace, input) {
  const signature = bookingSignature(input);
  const previous = state.pendingKeys.get(namespace);
  if (previous?.signature === signature) return previous.key;
  const key = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  state.pendingKeys.set(namespace, { signature, key, input });
  return key;
}

async function requestOnce(path, namespace, body) {
  try {
    const result = await api(path, { method: 'POST', body, key: bookingKey(namespace, body) });
    state.pendingKeys.delete(namespace);
    return result;
  } catch (error) {
    if (error.status >= 400 && error.status < 500 && error.status !== 429) state.pendingKeys.delete(namespace);
    throw error;
  }
}

function confirm(dialog, value) {
  return new Promise((resolve) => {
    dialog.returnValue = 'cancel';
    dialog.addEventListener('close', () => resolve(dialog.returnValue === value), { once: true });
    dialog.showModal();
  });
}

async function submitGeneration(event) {
  event.preventDefault();
  await configTask;
  if (!state.account) {
    openAuth();
    return;
  }
  const form = new FormData(generator);
  const prompt = form.get('prompt').trim();
  if (prompt.length < 3) {
    announce('shortPrompt');
    $('#prompt').focus();
    return;
  }
  const button = $('#generate');
  const scope = state.scope;
  const settings = videoSettings();
  const input = { prompt, ...settings };
  if (form.get('seed') !== '') input.seed = Number(form.get('seed'));
  button.disabled = true;
  try {
    const pending = state.pendingKeys.get('job');
    let request = input;
    if (pending?.signature === bookingSignature(input)) request = pending.input;
    else {
      const quote = await quoteFor(settings);
      if (state.scope !== scope) return;
      if (quote.creditType ? !quote.allocation : quote.credits > state.account.wallet.available) {
        announce('lowBalance');
        return;
      }
      const allocations = quote.allocation?.map(item => `${item.credits} ${item.day ? 'del día '+item.day+(item.future?' (futuro)':'') : creditSource(item.source)}`) ?? [];
      const balance = quote.creditType && state.account.wallet.commercial.types[quote.creditType];
      const currentDebit = quote.allocation?.filter(item=>!item.future).reduce((sum,item)=>sum+item.credits,0) ?? 0;
      $('#generation-quote').textContent = [quoteAmount(quote), quote.aspect, `${quote.totalSeconds ?? quote.seconds} s`,
        ...(quote.creditType ? ['HD',quote.creditType==='priority'?'GISR Priority':'GISR Standard',...allocations,
          `Saldo disponible estimado: ${Math.max(0,balance.available-currentDebit)}`] : [])].join(' · ');
      if (!await confirm($('#generation-dialog'), 'generate') || state.scope !== scope) return;
      if (quote.allocationDigest) request.expectedAllocation = quote.allocationDigest;
    }
    notice('#app-alert', t('sending'));
    const job = await requestOnce('/jobs', 'job', request);
    if (state.scope !== scope) return;
    if (state.extension) endExtension();
    state.currentJobId = job.id;
    state.jobs = [job, ...(state.jobs ?? []).filter(({ id }) => id !== job.id)];
    announce('jobCreated');
    render();
    await refreshAfterChange();
    schedulePoll();
  } catch (error) {
    if (state.scope === scope) showError(error);
  } finally {
    button.disabled = false;
  }
}

const authForm = $('#auth-form');

function configureAuth(clearNotice = true) {
  const mode = state.authMode;
  const reset = mode === 'reset';
  const request = mode === 'request';
  const registration = mode === 'register';
  const login = mode === 'login';
  const email = $('#auth-email');
  const password = $('#auth-password');
  const title = reset || request ? 'forgotPassword' : mode;
  const description = reset ? 'resetIntro' : request ? 'resetRequestIntro' : `${mode}Intro`;
  const submit = reset ? 'savePassword' : request ? 'sendReset' : mode;
  $('#auth-title').textContent = t(title);
  $('#auth-description').textContent = t(description);
  $('#auth-submit').textContent = t(submit);
  $('#auth-mode-login').setAttribute('aria-pressed', String(login));
  $('#auth-mode-register').setAttribute('aria-pressed', String(registration));
  $('#auth-modes').hidden = !allowsDemoAuth();
  $('#auth-reset-open').hidden = !login || !allowsDemoAuth();
  $('#auth-mfa').hidden = !login;
  $('#auth-totp').disabled = !login;
  $('#policy-notice').hidden = !registration;
  $('#auth-policy').required = registration;
  email.closest('.field').hidden = reset;
  email.required = !reset;
  password.closest('.field').hidden = request;
  password.required = !request;
  password.minLength = reset || registration ? 12 : 0;
  password.autocomplete = reset || registration ? 'new-password' : 'current-password';
  authForm.querySelector('label[for="auth-password"]').textContent = t(reset ? 'newPassword' : 'password');
  if (clearNotice) {
    authForm.hidden = false;
    $('#auth-verification').hidden = true;
    notice('#auth-error');
  }
}

function setAuthMode(mode) {
  state.authMode = allowsDemoAuth() ? mode : 'login';
  $('#auth-password').value = '';
  $('#auth-totp').value = '';
  $('#auth-policy').checked = false;
  configureAuth();
}

function openAuth(mode = 'login') {
  setAuthMode(mode);
  if (!authDialog.open) authDialog.showModal();
  $(state.authMode === 'reset' ? '#auth-password' : '#auth-email').focus();
}

function showVerification(path) {
  authForm.hidden = true;
  $('#auth-verification').hidden = false;
  const link = $('#verification-link');
  link.hidden = true;
  link.removeAttribute('href');
  if (typeof path === 'string') {
    const url = new URL(path, location.origin);
    if (url.origin === location.origin && url.pathname === '/studio/' && url.searchParams.has('verify')) {
      link.href = url.pathname + url.search;
      link.hidden = false;
      link.focus();
    }
  }
  if (link.hidden) $('#auth-verification-back').focus();
}

async function acceptSession(data, message) {
  // The auth response establishes the cookie. The account endpoint provides the wallet.
  const account = await api('/account');
  if (account.user.id !== data.user.id) throw makeError(401, 'unauthorized');
  setAccount(account);
  authDialog.close();
  announce(message);
  await refresh();
  if (activeHash() === 'admin' && isAdmin()) routeTo('admin');
  if (activeHash() === 'settings') routeTo('settings');
  if (state.view === 'wallet') void loadWallet();
}

async function verifyEmail(token) {
  if (!token || !allowsDemoAuth()) return;
  if (authDialog.open) authDialog.close();
  announce('verifying');
  try {
    const session = await api('/auth/verify', { method: 'POST', body: { token } });
    await acceptSession(session, 'verified');
  } catch (error) {
    showError(error);
  }
}

async function submitAuth(event) {
  event.preventDefault();
  const mode = state.authMode;
  if (mode !== 'login' && !allowsDemoAuth()) return;
  const email = $('#auth-email').value.trim();
  const password = $('#auth-password').value;
  const totp = $('#auth-totp').value.trim();
  const submit = $('#auth-submit');
  const resetToken = state.resetToken;
  submit.disabled = true;
  notice('#auth-error');
  try {
    if (mode === 'register') {
      const data = await api('/auth/register', {
        method: 'POST', body: { email, password, acceptedPolicy: $('#auth-policy').checked },
      });
      $('#auth-password').value = '';
      showVerification(data.verificationPath);
    } else if (mode === 'request') {
      await api('/auth/reset/request', { method: 'POST', body: { email } });
      authDialog.close();
      announce('resetRequested');
    } else if (mode === 'reset' && resetToken) {
      await api('/auth/reset', { method: 'POST', body: { token: resetToken, password } });
      state.resetToken = null;
      setAccount(null);
      openAuth();
      announce('resetDone');
    } else if (mode === 'login') {
      const data = await api('/auth/login', { method: 'POST', body: { email, password, ...(totp && { totp }) } });
      await acceptSession(data, 'signedIn');
    }
  } catch (error) {
    if (mode === 'login' && error.code === 'email_unverified') {
      try {
        const data = await api('/auth/verify/resend', { method: 'POST', body: { email, password } });
        $('#auth-password').value = '';
        showVerification(data.verificationPath);
      } catch (resendError) {
        showError(resendError, '#auth-error');
      }
      return;
    }
    if (error.code === 'mfa_required') {
      $('#auth-mfa').open = true;
      $('#auth-totp').focus();
    }
    showError(error, '#auth-error');
  } finally {
    submit.disabled = false;
  }
}

async function logOut() {
  const button = $('#logout');
  button.disabled = true;
  try {
    await api('/auth/logout', { method: 'POST', body: {} });
    setAccount(null);
    authForm.reset();
    generator.reset();
    updateCharacterCount();
    navigate('studio');
    render();
    void quoteFor(videoSettings()).catch(() => {});
    announce('signedOut');
    $('#auth-open').focus();
  } catch (error) {
    showError(error);
  } finally {
    button.disabled = false;
  }
}

function creditSource(source) {
  return ({ legacy:'heredados', purchase:'de recarga', promotion:'promocionales', retry:'de reintento' })[source] ?? source;
}

function endExtension() {
  state.extension = null;
  setVideoControls();
  render();
  void quoteFor(videoSettings()).catch(() => {});
}

async function handleAction(event) {
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled || !state.account) return;
  const { action, id } = button.dataset;
  if (action === 'play') {
    state.currentJobId = id;
    if (activeHash() !== 'studio') history.pushState(null, '', '#studio');
    routeTo('studio', false);
    render();
    const player = $('#preview-video');
    player.focus();
    void player.play().catch(() => {});
    return;
  }
  if (action === 'extend') {
    state.extension = state.jobs.find(job=>job.id===id && job.resultAvailable);
    if (!state.extension) return;
    state.currentJobId = id;
    setVideoControls();
    history.pushState(null, '', '#studio');
    routeTo('studio', false);
    render();
    void quoteFor(videoSettings()).catch(() => {});
    $('#prompt').focus();
    return;
  }
  if (action === 'report') {
    const dialog = $('#report-dialog');
    dialog.dataset.id = id;
    $('#report-form').reset();
    notice('#report-error');
    dialog.showModal();
    return;
  }
  if (isAdmin() && ['reject-job', 'close-report', 'edit-price'].includes(action)) {
    openOperation(action, id);
    return;
  }
  button.disabled = true;
  try {
    if (action === 'cancel') {
      await api(`${jobPath(id)}/cancel`, { method: 'POST', body: {} });
      announce('jobCancelled');
      await refreshAfterChange();
    } else if (action === 'delete' && await confirm($('#delete-dialog'), 'delete')) {
      await api(jobPath(id), { method: 'DELETE' });
      announce('videoDeleted');
      await refreshAfterChange();
    } else if (action === 'order') {
      openCheckout(state.packages.find(item => item.id === id));
    } else if (action === 'checkout-resume') {
      openCheckout(state.payments.find(item => item.id === id),true);
    } else if (action === 'checkout-refund') {
      const order=state.payments.find(item=>item.id===id);
      if (order) {
        const dialog=$('#payment-refund-dialog');
        dialog.dataset.id=id;
        delete dialog.dataset.key;
        $('#payment-refund-form').reset();
        const remaining=order.amountMinor-order.refundedMinor-order.chargebackMinor;
        $('#payment-refund-amount').value=remaining;
        $('#payment-refund-amount').max=remaining;
        notice('#payment-refund-error');
        dialog.showModal();
      }
    } else if (action==='billing-refresh') {
      await loadWallet();
    } else if (action==='billing-correction') {
      const dialog=$('#billing-correction-dialog');
      dialog.dataset.id=id;
      $('#billing-correction-form').reset();
      $('#billing-correction-status').hidden=true;
      dialog.showModal();
    } else if (action === 'more-vouchers') {
      await loadOlderVouchers();
    } else if (action === 'refresh-mail') {
      await refreshMail();
    } else if (action === 'open-mail') {
      await openMail(id);
    }
  } catch (error) {
    showError(error);
  } finally {
    button.disabled = false;
  }
}

const checkoutOutcomes = {
  approved:'approveDemoOrder',rejected:'checkoutDecline',insufficient_funds:'checkoutInsufficient',security:'checkoutSecurity',
  authentication:'checkoutAuth',authorize:'checkoutAuthorize',pending:'checkoutLater',cancelled:'checkoutCanceled',
  expired:'checkoutExpired',disconnect:'checkoutDisconnect',recover:'checkoutCheck',
};
function checkoutOptions(select,items) {
  select.replaceChildren(...items.map(([value,label])=>{
    const option=document.createElement('option');
    option.value=value;
    option.textContent=label;
    return option;
  }));
}
function checkoutBuyerFields() {
  const fieldset=$('#checkout-billing'), invoice=$('#billing-kind').value==='invoice';
  const profiles=(state.billingProfiles??[]).filter(profile=>profile.kind==='invoice');
  $('#billing-saved-field').hidden=fieldset.hidden||!invoice||!profiles.length;
  if (!invoice || !profiles.some(p=>p.id===$('#billing-profile').value)) $('#billing-profile').value='';
  const newDetails=!fieldset.hidden&&invoice&&!$('#billing-profile').value;
  $('#billing-buyer-fields').hidden=!newDetails;
  for (const id of ['#billing-name','#billing-ruc']) $(id).required=newDetails;
}
async function checkoutProfiles(checkout) {
  try {
    const profiles=await api('/billing/profiles');
    if (state.checkout!==checkout||state.scope!==checkout.scope) return;
    state.billingProfiles=profiles;
    const current=$('#billing-profile').value;
    checkoutOptions($('#billing-profile'),[['',t('billingNewProfile')],...profiles.filter(p=>p.kind==='invoice').map(p=>[p.id,p.name])]);
    if (profiles.some(p=>p.id===current)) $('#billing-profile').value=current;
    checkoutBuyerFields();
  } catch (error) {
    if (state.checkout===checkout&&state.scope===checkout.scope) showError(error,'#checkout-status');
  }
}
async function billingSelection(checkout) {
  const kind=$('#billing-kind').value;
  if ($('#checkout-billing').hidden||!kind) return undefined;
  if (kind==='receipt') return {kind};
  const profileId=$('#billing-profile').value;
  if (profileId) return {kind,profileId};
  const input={kind,name:$('#billing-name').value.trim(),document:$('#billing-ruc').value.trim()};
  if (!$('#billing-save').checked) return input;
  if (checkout.saved?.source===JSON.stringify(input)) return checkout.saved.value;
  const saved=await api('/billing/profiles',{method:'POST',body:input});
  const selection={kind,profileId:saved.id};
  checkout.saved={source:JSON.stringify(input),value:selection};
  return selection;
}
async function submitBillingCorrection(event) {
  event.preventDefault();
  const dialog=$('#billing-correction-dialog');
  const action=event.submitter;
  action.disabled=true;
  try {
    const reason=$('#billing-correction-reason').value.trim();
    if (dialog.dataset.reason!==reason||!dialog.dataset.key) {
      dialog.dataset.key=crypto.randomUUID();
      dialog.dataset.reason=reason;
    }
    await api('/billing/documents/'+dialog.dataset.id+'/correction',{method:'POST',key:dialog.dataset.key,body:{reason}});
    delete dialog.dataset.key;
    dialog.close(); announce('billingCorrectionSent');
    await loadWallet();
  } catch (error) { showError(error,'#billing-correction-status'); }
  finally { action.disabled=false; }
}
function openCheckout(item, existing=false) {
  if (!item || (!existing && !state.paymentMethods?.length)) return;
  state.checkout={item,existing,scope:state.scope};
  const options=state.billingOptions;
  $('#checkout-billing').hidden=existing||!options?.enabled;
  $('#billing-name').value='';
  $('#billing-ruc').value='';
  $('#billing-save').checked=false;
  checkoutOptions($('#billing-kind'),[['',t('billingNone')],...(options?.types??[]).map(type=>[type,t('billing'+type)])]);
  checkoutOptions($('#billing-profile'),[['',t('billingNewProfile')]]);
  checkoutBuyerFields();
  if (!$('#checkout-billing').hidden) void checkoutProfiles(state.checkout);
  $('#checkout-total').textContent=item.plan && !existing
    ? `${checkoutSummary(item,state.language)} · ${item.plan.days} días. Inicio al confirmar el pago. Sin renovación automática.`
    : checkoutSummary(item,state.language);
  $('#checkout-method-field').hidden=existing;
  $('#checkout-method').disabled=existing;
  $('#checkout-method').required=!existing;
  checkoutOptions($('#checkout-method'),(state.paymentMethods??[]).map(method=>[method.id,t(checkoutMethods[method.id])]));
  const outcomes = item.state==='requires_authentication' ? ['authorize','cancelled']
    : item.state==='captured' ? ['recover']
      : item.state==='authorized' ? ['approved','disconnect','cancelled']
        : ['approved','rejected','insufficient_funds','security','authentication','pending','cancelled','expired','disconnect'];
  checkoutOptions($('#checkout-scenario'),outcomes.map(value=>[value,t(checkoutOutcomes[value])]));
  notice('#checkout-status');
  if (!$('#checkout-dialog').open) $('#checkout-dialog').showModal();
}
async function submitCheckout(event) {
  event.preventDefault();
  const checkout=state.checkout;
  if (!checkout || state.scope!==checkout.scope) return;
  const button=$('#checkout-submit'), back=$('#checkout-close');
  button.disabled=back.disabled=true;
  notice('#checkout-status',t('checkoutBusy'));
  try {
    const outcome=$('#checkout-scenario').value;
    if (!checkout.existing) {
      const {payment}=await requestOnce('/payments',`package:${checkout.item.id}`,{
        packageId:checkout.item.id,method:$('#checkout-method').value,billing:await billingSelection(checkout),
      });
      checkout.item=payment;
      checkout.existing=true;
    }
    if (state.scope!==checkout.scope) return;
    const path=`/payments/${encodeURIComponent(checkout.item.id)}`;
    if (checkout.item.state==='created') await api(path+'/session',{method:'POST',body:{}});
    const {payment}=await api(path+(outcome==='recover'?'/refresh':'/simulate'),{method:'POST',body:{outcome}});
    if (state.scope!==checkout.scope) return;
    $('#checkout-dialog').close();
    announce(payment.status==='approved'?'paymentApproved':outcome==='insufficient_funds'?'checkoutInsufficient'
      :outcome==='security'?'checkoutSecurity':payment.status==='rejected'?'checkoutDecline':'paymentCreated');
    await Promise.all([refreshAfterChange(),loadWallet()]);
  } catch (error) {
    if (state.scope===checkout.scope) showError(error,'#checkout-status');
  } finally {
    button.disabled=back.disabled=false;
  }
}
async function submitPaymentRefund(event) {
  event.preventDefault();
  const dialog=$('#payment-refund-dialog');
  const button=event.submitter;
  const body={amountMinor:$('#payment-refund-amount').valueAsNumber,reason:$('#payment-refund-reason').value.trim()};
  const signature=JSON.stringify(body);
  if (dialog.dataset.signature!==signature || !dialog.dataset.key) {
    dialog.dataset.key=crypto.randomUUID();
    dialog.dataset.signature=signature;
  }
  button.disabled=true;
  try {
    await api(`/payments/${encodeURIComponent(dialog.dataset.id)}/refund-request`,{method:'POST',key:dialog.dataset.key,body});
    dialog.close();
    announce('checkoutRefundRequested');
    await loadDemoPayments();
  } catch (error) {
    showError(error,'#payment-refund-error');
  } finally {
    button.disabled=false;
  }
}

function openOperation(action, id) {
  if (action === 'edit-price') {
    const item = state.adminPackages.find((entry) => entry.id === id);
    if (!item) return;
    const dialog = $('#pricing-dialog');
    dialog.dataset.id = id;
    $('#pricing-form').reset();
    $('#pricing-credits').value = item.credits;
    $('#pricing-amount').value = item.amountMinor;
    notice('#pricing-error');
    dialog.showModal();
    return;
  }
  const dialog = $('#moderation-dialog');
  const reviewJob = action === 'reject-job';
  dialog.dataset.id = id;
  dialog.dataset.kind = reviewJob ? 'jobs' : 'reports';
  $('#moderation-title').textContent = t(reviewJob ? 'rejectJob' : 'closeReport');
  $('#moderation-form').reset();
  notice('#moderation-error');
  dialog.showModal();
}

async function submitOperation(event) {
  event.preventDefault();
  const pricing = event.currentTarget.id === 'pricing-form';
  const name = pricing ? 'pricing' : 'moderation';
  const dialog = $(`#${name}-dialog`);
  const button = $(`#${name}-submit`);
  const id = encodeURIComponent(dialog.dataset.id);
  const reason = $(`#${name}-reason`).value.trim();
  button.disabled = true;
  try {
    if (pricing) {
      const body = { reason, credits: $('#pricing-credits').valueAsNumber, amountMinor: $('#pricing-amount').valueAsNumber,
        totp:$('#pricing-totp').value };
      $('#pricing-totp').value='';
      await api(`/admin/packages/${id}`, { method: 'PATCH', body });
      announce('priceSaved');
    } else {
      const kind = dialog.dataset.kind;
      const body = kind === 'jobs' ? { decision: 'reject', reason } : { reason };
      await api(`/admin/moderation/${kind}/${id}`, { method: 'POST', body });
      announce('decisionSaved');
    }
    dialog.close();
    await loadAdmin();
  } catch (error) {
    showError(error, `#${name}-error`);
  } finally {
    button.disabled = false;
  }
}

async function revokeSessions() {
  const button = $('#revoke-sessions');
  button.disabled = true;
  try {
    await api('/auth/revoke', { method: 'POST' });
    announce('sessionsRevoked');
  } catch (error) {
    showError(error);
  } finally {
    button.disabled = false;
  }
}

async function submitPrivacy(event) {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  const scope = state.scope;
  try {
    const body = { action: $('#privacy-action').value };
    const { request } = await api('/privacy/requests', { method: 'POST', body });
    if (state.scope === scope) notice('#privacy-reference', `${t('privacyReference')} · ${request.id}`);
  } catch (error) {
    if (state.scope === scope) showError(error);
  } finally {
    button.disabled = false;
  }
}

async function submitReport(event) {
  event.preventDefault();
  const dialog = $('#report-dialog');
  const button = $('#report-submit');
  button.disabled = true;
  try {
    await api(`${jobPath(dialog.dataset.id)}/report`, { method: 'POST', body: { reason: $('#report-reason').value.trim() } });
    dialog.close();
    announce('reportSent');
  } catch (error) {
    showError(error, '#report-error');
  } finally {
    button.disabled = false;
  }
}

function bindEvents() {
  $('#checkout-form').addEventListener('submit',submitCheckout);
  for (const id of ['#billing-kind','#billing-profile']) $(id).addEventListener('change',checkoutBuyerFields);
  $('#billing-correction-form').addEventListener('submit',submitBillingCorrection);
  $('#billing-correction-close').addEventListener('click',()=>$('#billing-correction-dialog').close());
  $('#checkout-close').addEventListener('click',()=>$('#checkout-dialog').close());
  $('#checkout-dialog').addEventListener('cancel',event=>{
    if ($('#checkout-submit').disabled) event.preventDefault();
  });
  $('#payment-refund-form').addEventListener('submit',submitPaymentRefund);
  $('#payment-refund-close').addEventListener('click',()=>$('#payment-refund-dialog').close());
  $('#theme-toggle').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    savePreference('theme', state.theme);
    updateTheme();
  });
  $('#language-toggle').addEventListener('click', () => {
    state.language = state.language === 'es' ? 'en' : 'es';
    savePreference('language', state.language);
    notice('#app-alert');
    notice('#app-error');
    notice('#auth-error');
    updateLocale();
  });
  $('#auth-open').addEventListener('click', () => openAuth());
  $('#auth-close').addEventListener('click', () => authDialog.close());
  $('#auth-mode-login').addEventListener('click', () => setAuthMode('login'));
  $('#auth-mode-register').addEventListener('click', () => setAuthMode('register'));
  $('#auth-reset-open').addEventListener('click', () => openAuth('request'));
  $('#auth-verification-back').addEventListener('click', () => openAuth());
  $('#verification-link').addEventListener('click', (event) => {
    event.preventDefault();
    void verifyEmail(new URL(event.currentTarget.href).searchParams.get('verify'));
  });
  authDialog.addEventListener('close', () => {
    $('#auth-password').value = '';
    $('#auth-totp').value = '';
    $('#verification-link').removeAttribute('href');
  });
  authForm.addEventListener('submit', submitAuth);
  $('#logout').addEventListener('click', logOut);
  $('#mail-dialog').addEventListener('close', () => renderMailMessage(null, state.language));
  $('#mail-message-actions').addEventListener('click', (event) => {
    if (event.target.closest('a')?.getAttribute('href').startsWith('/studio/')) $('#mail-dialog').close();
  });
  $('#nav-settings').addEventListener('click', () => { $('#session-menu').open = false; });
  $('#revoke-sessions').addEventListener('click', revokeSessions);
  $('#privacy-form').addEventListener('submit', submitPrivacy);
  generator.addEventListener('submit', submitGeneration);
  bindPresentation(() => state.language);
  $('#extension-clear').addEventListener('click',endExtension);
  generator.addEventListener('change', (event) => {
    if (!['aspect', 'seconds', 'creditType', 'allowFuture', 'allowPurchased', 'futureDay'].includes(event.target.name)) return;
    render();
    if (state.configReady) void quoteFor(videoSettings()).catch(() => {});
  });
  $('#prompt').addEventListener('input', updateCharacterCount);
  $('#use-example').addEventListener('click', () => {
    $('#prompt').value = t('example');
    updateCharacterCount();
    $('#prompt').focus();
  });
  $('#preview-video').addEventListener('error', (event) => {
    if (event.currentTarget.getAttribute('src')) notice('#app-error', t('mediaError'));
  });
  $('#main-content').addEventListener('click', handleAction);
  $('#report-form').addEventListener('submit', submitReport);
  $('#report-close').addEventListener('click', () => $('#report-dialog').close());
  for (const name of ['moderation', 'pricing']) {
    $(`#${name}-form`).addEventListener('submit', submitOperation);
    $(`#${name}-close`).addEventListener('click', () => $(`#${name}-dialog`).close());
  }
  window.addEventListener('hashchange', () => {
    if (activeHash() !== 'main-content') routeTo(activeHash());
  });
  document.addEventListener('visibilitychange', () => {
    clearTimeout(pollTimer);
    if (!document.hidden) void refresh();
  });
}

async function start() {
  for (const node of document.querySelectorAll('[data-icon]')) paintIcon(node);
  bindEvents();
  updateLocale();
  routeTo(activeHash(), false);

  const url = new URL(location.href);
  const verify = url.searchParams.get('verify');
  const reset = url.searchParams.get('reset');
  if (url.searchParams.has('verify') || url.searchParams.has('reset')) {
    url.searchParams.delete('verify');
    url.searchParams.delete('reset');
    history.replaceState(null, '', url);
  }
  configTask = loadVideoConfig();
  await configTask;
  if (verify && allowsDemoAuth()) {
    void verifyEmail(verify);
  } else {
    void restoreSession().then(() => {
      if (activeHash() === 'admin' && isAdmin()) routeTo('admin', false);
      if (activeHash() === 'settings' && state.account) routeTo('settings', false);
      if (state.view === 'wallet') void loadWallet();
    });
    if (reset && allowsDemoAuth()) {
      state.resetToken = reset;
      openAuth('reset');
    }
  }
}

void start();
