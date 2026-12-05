// Self-service password change validator for logged-in travelers.
export function validatePasswordChange({currentPassword, newPassword, confirmPassword}) {
  const errors = [];
  if (!currentPassword) errors.push('Current password is required.');
  if (!newPassword) errors.push('New password is required.');
  if (!confirmPassword) errors.push('Confirm new password is required.');
  if (newPassword && newPassword.length < 8) errors.push('New password must be at least 8 characters.');
  if (newPassword.length > 64) errors.push('New password must be 64 characters or fewer.');
  if (/[^\x20-\x7e]/.test(newPassword))
    errors.push('New password must contain only printable ASCII characters.');
  if (newPassword !== confirmPassword) errors.push('New passwords do not match.');
  return errors.length ? {ok: false, errors} : {ok: true};
}
