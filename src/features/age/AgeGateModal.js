import { hasVerifiedNSFW, saveAgeVerification } from './ageVerification.js';
import { validateAgeGateForm } from './ageGateValidation.js';

let modalElement = null;
let onSuccessCallback = null;

export function showAgeGateModal(onSuccess) {
  if (hasVerifiedNSFW()) {
    if (onSuccess) onSuccess();
    return;
  }

  modalElement = document.getElementById('age-gate-modal');
  if (!modalElement) return;

  onSuccessCallback = onSuccess;
  modalElement.classList.remove('hidden');

  const form = modalElement.querySelector('#age-gate-form');
  const cancelBtn = modalElement.querySelector('#age-gate-cancel');

  cancelBtn.onclick = () => closeAgeModal();

  // Clear errors when user starts interacting with the form
  form.addEventListener('input', clearErrors, { once: true });
  form.addEventListener('change', clearErrors, { once: true });

  form.onsubmit = (e) => {
    e.preventDefault();
    clearErrors();

    const month = parseInt(modalElement.querySelector('#birth-month').value);
    const year = parseInt(modalElement.querySelector('#birth-year').value);
    const confirmed = modalElement.querySelector('#confirm-age').checked;

    const validation = validateAgeGateForm(month, year, confirmed);

    if (!validation.isValid) {
      showFormErrors(validation.errors);
      return;
    }

    saveAgeVerification();
    closeAgeModal();

    if (onSuccessCallback) onSuccessCallback();
  };

  const escapeHandler = (ev) => {
    if (ev.key === 'Escape') {
      closeAgeModal();
      document.removeEventListener('keydown', escapeHandler);
    }
  };
  document.addEventListener('keydown', escapeHandler, { once: true });
}

function showFormErrors(errors) {
  const monthSelect = modalElement.querySelector('#birth-month');
  const yearInput = modalElement.querySelector('#birth-year');
  const confirmedCheckbox = modalElement.querySelector('#confirm-age');

  // General error (age too low)
  if (errors.general) {
    showErrorMessage('general-error', errors.general, 'afterend');
  }

  // Field errors
  if (errors.month) {
    monthSelect.classList.add('border-red-500', 'focus:border-red-500');
    showErrorMessage('month-error', errors.month, 'afterend', monthSelect);
  }

  if (errors.year) {
    yearInput.classList.add('border-red-500', 'focus:border-red-500');
    showErrorMessage('year-error', errors.year, 'afterend', yearInput);
  }

  if (errors.confirmed) {
    showErrorMessage('confirmed-error', errors.confirmed, 'beforebegin', confirmedCheckbox.parentElement);
  }
}

function showErrorMessage(id, message, position, referenceElement = null) {
  // Remove existing error with same id if exists
  const existing = document.getElementById(id);
  if (existing) existing.remove();

  const errorDiv = document.createElement('div');
  errorDiv.id = id;
  errorDiv.className = 'text-red-400 text-xs mt-1.5';
  errorDiv.textContent = message;

  if (referenceElement) {
    referenceElement.insertAdjacentElement(position, errorDiv);
  } else {
    // General error - insert at top of form
    const form = modalElement.querySelector('#age-gate-form');
    form.insertAdjacentElement('afterbegin', errorDiv);
  }
}

function clearErrors() {
  // Remove any error messages we may have added
  const errorIds = ['general-error', 'month-error', 'year-error', 'confirmed-error'];
  errorIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.remove();
  });

  // Remove error styles from inputs
  const monthSelect = modalElement.querySelector('#birth-month');
  const yearInput = modalElement.querySelector('#birth-year');

  if (monthSelect) monthSelect.classList.remove('border-red-500', 'focus:border-red-500');
  if (yearInput) yearInput.classList.remove('border-red-500', 'focus:border-red-500');
}

function closeAgeModal() {
  if (modalElement) {
    clearErrors();
    modalElement.classList.add('hidden');
  }
}
