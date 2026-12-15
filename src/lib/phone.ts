/**
 * US phone number handling for text reminders. Numbers are stored in E.164
 * ("+15551234567"), which is what the SMS provider expects.
 */

/** Typed US number → E.164, or null if it isn't a valid 10-digit US number. */
export function toE164(input: string): string | null {
  let digits = input.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  // Area codes and exchanges never start with 0 or 1.
  if (/^[01]/.test(digits) || /^[01]/.test(digits.slice(3))) return null;
  return `+1${digits}`;
}

/** "+15551234567" → "(555) 123-4567". Anything else is returned unchanged. */
export function formatPhone(e164: string): string {
  const match = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return match ? `(${match[1]}) ${match[2]}-${match[3]}` : e164;
}
