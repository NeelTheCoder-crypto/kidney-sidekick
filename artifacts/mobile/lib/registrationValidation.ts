// Match the API's Zod email validator rather than accepting a valid substring.
const EMAIL_PATTERN = /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;

export function validateAccountDetails(form: {
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
}): string | null {
  const nameLength = form.username.trim().length;
  if (nameLength < 2 || nameLength > 50) return "Enter a name between 2 and 50 characters.";
  if (!EMAIL_PATTERN.test(form.email.trim())) return "Enter a valid email address, such as name@example.com.";
  if (form.password.length < 8) return "Password must be at least 8 characters";
  if (form.password !== form.confirmPassword) return "Passwords do not match";
  return null;
}
