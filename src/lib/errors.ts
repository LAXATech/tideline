const SAFE_PASSTHROUGH_PATTERNS = [
  /rate limit/i,
  /daily message limit/i,
  /maximum of 10 push devices/i,
  /must be between \d+ and \d+ characters/i,
  /must be at most \d+ characters/i,
  /exceed allowed limits/i,
  /all fields are required/i,
  /passwords do not match/i,
  /invalid email/i,
  /please confirm your email/i,
  /push notifications/i,
  /linked to another account/i,
];

export function toSafeErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const msg = err.message.trim();
  if (!msg) return fallback;

  if (SAFE_PASSTHROUGH_PATTERNS.some((pattern) => pattern.test(msg))) {
    return msg;
  }

  // Mask raw PostgreSQL / PostgREST / internal schema details.
  if (/pgrst|violates|relation "|column "|constraint "|jwt|row-level security|duplicate key/i.test(msg)) {
    return fallback;
  }

  return msg.length <= 160 ? msg : fallback;
}
