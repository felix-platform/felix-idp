export function validNewPassword(password: unknown, email: unknown): password is string {
  if (typeof password !== "string" || password.length < 12 || password.length > 256) return false;
  const normalized = password.trim().toLowerCase();
  if (typeof email === "string" && normalized === email.trim().toLowerCase()) return false;
  return normalized.length >= 12 && !/^(.{1,6})\1+$/su.test(normalized)
    && !["123456789012", "password1234", "qwertyuiop12"].includes(normalized);
}
