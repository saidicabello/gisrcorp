const STORAGE_KEY = 'nsfw_age_verified';
const EXPIRATION_MS = 24 * 60 * 60 * 1000;

export function hasVerifiedNSFW() {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    if (!data) return false;

    const { verifiedAt } = JSON.parse(data);
    const elapsed = Date.now() - verifiedAt;
    if (!Number.isFinite(verifiedAt) || elapsed < 0 || elapsed >= EXPIRATION_MS) {
      localStorage.removeItem(STORAGE_KEY);
      return false;
    }
    return true;
  } catch (e) {
    return false;
  }
}

export function saveAgeVerification() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ verifiedAt: Date.now() }));
  } catch {
    // La confirmación servirá en esta interacción y no se recordará.
  }
}

export function isOver18(month, year) {
  const today = new Date();
  const birthDate = new Date(year, month - 1, 1);
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) age--;
  return age >= 18;
}
