import { $, paintEmblem } from './view.js';
import { translate } from './i18n.js';

function selectButtons(container, select, choices, render) {
  container.replaceChildren(...choices.map(item => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'choice-card';
    button.dataset.choice = item.value;
    render(button, item);
    button.addEventListener('click', () => {
      select.value = item.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    return button;
  }));
  reflectSelection(container, select.value);
}

function reflectSelection(container, value) {
  for (const button of container.children) button.setAttribute('aria-pressed', String(button.dataset.choice === value));
}

export function durationCards(config, durations) {
  const select = $('#duration-select');
  const cards = $('#duration-options');
  const ready = Boolean(config.creditRates) && durations.length > 1;
  cards.hidden = !ready;
  select.classList.toggle('native-choice', ready);
  if (ready) $('#fixed-duration').hidden = false;
  select.tabIndex = ready ? -1 : 0;
  if (ready) select.setAttribute('aria-hidden', 'true');
  else select.removeAttribute('aria-hidden');
  if (!ready) return;
  selectButtons(cards, select, durations.map(seconds => ({ value: String(seconds), seconds })), (button, { seconds }) => {
    button.append(Object.assign(document.createElement('strong'),{ textContent:`${seconds} s` }),document.createElement('small'));
  });
}

export function decorateChoices(config, settings, language) {
  const cards = $('#credit-type-options');
  const select = $('#generation-credit-type');
  if (config.creditTypes && cards.dataset.language !== language) {
    cards.dataset.language = language;
    selectButtons(cards, select, ['standard', 'priority'].map(value => ({ value })), (button, { value }) => {
      const icon = document.createElement('span');
      icon.className = 'credit-emblem';
      paintEmblem(icon, value);
      const label = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = value === 'standard' ? 'GISR Standard' : 'GISR Priority';
      const detail = document.createElement('small');
      detail.textContent = translate(language, value === 'standard' ? 'standardQueue' : 'priorityQueue');
      label.append(name, detail);
      button.append(icon, label);
    });
  }
  reflectSelection(cards, select.value);
  reflectSelection($('#duration-options'), String(settings.seconds));
  if (config.creditTypes && settings.seconds) $('#fixed-duration').textContent = `${settings.seconds} s`;
  for (const button of $('#duration-options').children) {
    const units = config.creditRates?.[button.dataset.choice];
    const unitsLabel = settings.sourceJobId ? '' : `${units} ${translate(language,'credits').toLowerCase()}`;
    if (button.lastChild.textContent !== unitsLabel) button.lastChild.textContent = unitsLabel;
    const text = [button.firstChild.textContent, unitsLabel].filter(Boolean).join(' · ');
    if (button.title !== text) button.title = text;
    button.setAttribute('aria-label', text);
  }
  const composer = $('.composer');
  composer.dataset.creditType = settings.creditType ?? 'standard';
}

export function configureWalletNavigation({ available, hasMembership, language }) {
  const view = $('#view-wallet');
  $('#wallet-tabs').hidden = !available;
  $('#wallet-credit-filter').hidden = !available;
  $('#wallet-no-calendar').hidden = !available || hasMembership;
  if (!available) {
    delete view.dataset.walletView;
    return;
  }
  selectWalletTab(view.dataset.walletView ?? 'balance', language);
}

function selectWalletTab(tab, language) {
  $('#view-wallet').dataset.walletView = tab;
  for (const button of $('#wallet-tabs').children) button.setAttribute('aria-pressed', String(button.dataset.walletTab === tab));
  const heading = $('#package-title');
  heading.textContent = translate(language, tab === 'plans' ? 'walletPlansTab' : 'packages');
}

export function bindPresentation(language) {
  const updateMotion = () => document.documentElement.toggleAttribute('data-studio-hidden',document.hidden);
  document.addEventListener('visibilitychange',updateMotion);
  updateMotion();
  $('#wallet-tabs').addEventListener('click', event => {
    const button = event.target.closest('[data-wallet-tab]');
    if (button) selectWalletTab(button.dataset.walletTab, language());
  });
  $('#wallet-credit-filter').addEventListener('click', event => {
    const button = event.target.closest('button[data-credit-filter]');
    if (!button) return;
    $('#credit-packages').dataset.creditFilter = button.dataset.creditFilter;
    for (const choice of $('#wallet-credit-filter').children) choice.setAttribute('aria-pressed', String(choice === button));
  });
}
