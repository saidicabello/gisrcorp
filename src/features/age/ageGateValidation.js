export function validateAgeGateForm(month, year, confirmed) {
  const errors = {};

  if (!month) {
    errors.month = 'Selecciona tu mes de nacimiento.';
  }

  if (!year) {
    errors.year = 'Ingresa tu año de nacimiento.';
  } else if (year < 1900 || year > 2010) {
    errors.year = 'El año debe estar entre 1900 y 2010.';
  }

  if (!confirmed) {
    errors.confirmed = 'Debes confirmar que tienes 18 años o más.';
  }

  if (!errors.month && !errors.year && !errors.confirmed) {
    // Only check age if basic fields are filled
    const age = calculateAge(month, year);
    if (age < 18) {
      errors.general = 'Lo sentimos, debes tener 18 años o más para acceder a este contenido.';
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors
  };
}

function calculateAge(month, year) {
  const today = new Date();
  const birthDate = new Date(year, month - 1, 1);
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();

  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }

  return age;
}
