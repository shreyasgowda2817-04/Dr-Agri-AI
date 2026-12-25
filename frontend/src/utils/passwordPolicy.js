const COMMON_WEAK_PASSWORDS = new Set([
  'password',
  'password1',
  'password12',
  'password123',
  'password@123',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty123',
  'qwerty@123',
  'admin123',
  'admin@123',
  'welcome123',
  'letmein123',
  'dragri123',
  'dragriai',
  'abcdefgh',
  'iloveyou',
]);

/**
 * Validates a password against the backend NIST/OWASP policy:
 * - 8 to 128 characters
 * - Blocks common weak passwords and personal identifier reuse
 * - Requires at least 3 of 4 character classes (upper, lower, number, symbol)
 */
export function evaluatePasswordPolicy(password = '', { email = '', name = '' } = {}) {
  const pass = typeof password === 'string' ? password : '';
  const minLength = pass.length >= 8 && pass.length <= 128;
  const hasUpper = /[A-Z]/.test(pass);
  const hasLower = /[a-z]/.test(pass);
  const hasDigit = /[0-9]/.test(pass);
  const hasSymbol = /[^A-Za-z0-9]/.test(pass);

  const classCount = [hasUpper, hasLower, hasDigit, hasSymbol].filter(Boolean).length;
  const low = pass.trim().toLowerCase();
  const notCommon = !pass || !COMMON_WEAK_PASSWORDS.has(low);

  let containsPersonalInfo = false;
  if (low && email && email.includes('@')) {
    const local = email.split('@')[0].trim().toLowerCase();
    if (local.length >= 4 && low.includes(local)) {
      containsPersonalInfo = true;
    }
  }
  if (low && name) {
    for (const part of name.trim().toLowerCase().split(/\s+/)) {
      if (part.length >= 4 && low.includes(part)) {
        containsPersonalInfo = true;
        break;
      }
    }
  }
  const noPersonalInfo = !containsPersonalInfo;

  let errorMessage = '';
  if (pass.length < 8) {
    errorMessage = 'Password must be at least 8 characters long.';
  } else if (pass.length > 128) {
    errorMessage = 'Password must be 128 characters or fewer.';
  } else if (!notCommon) {
    errorMessage = 'This password is too common. Please choose a stronger unique password.';
  } else if (!noPersonalInfo) {
    errorMessage = 'Password cannot contain your name or email username.';
  } else if (classCount < 3) {
    errorMessage =
      'Password must include at least 3 of the following: uppercase letter, lowercase letter, number, and special character.';
  }

  let score = 0;
  if (pass.length >= 8) score += 25;
  if (pass.length >= 12) score += 15;
  score += Math.min(classCount, 4) * 15;
  if (!notCommon || !noPersonalInfo || pass.length < 8) {
    score = Math.min(score, 35);
  }
  score = Math.min(score, 100);

  let strengthLabel = 'Weak';
  if (score >= 85 && classCount >= 3 && minLength && notCommon && noPersonalInfo) {
    strengthLabel = 'Strong';
  } else if (score >= 65 && classCount >= 3 && minLength && notCommon && noPersonalInfo) {
    strengthLabel = 'Good';
  } else if (score >= 45 && minLength) {
    strengthLabel = 'Fair';
  }

  const valid = Boolean(
    pass &&
      minLength &&
      classCount >= 3 &&
      notCommon &&
      noPersonalInfo
  );

  return {
    valid,
    score,
    strengthLabel,
    errorMessage,
    checks: {
      minLength,
      hasUpper,
      hasLower,
      hasDigit,
      hasSymbol,
      hasEnoughClasses: classCount >= 3,
      classCount,
      notCommon,
      noPersonalInfo,
    },
  };
}
