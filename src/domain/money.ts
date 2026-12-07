// Money helpers. Integer minor units only; never floats for amounts.

const fractionDigitsCache = new Map<string, number>();

export function minorDigits(currency: string): number {
  const cached = fractionDigitsCache.get(currency);
  if (cached !== undefined) return cached;
  let digits = 2;
  try {
    digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  } catch {
    digits = 2;
  }
  fractionDigitsCache.set(currency, digits);
  return digits;
}

/**
 * Parse a user-typed decimal string ("1,234.5") into integer minor units without
 * floating-point arithmetic. Returns null when the input is not a valid positive amount.
 */
export function parseToMinor(input: string, currency = "INR"): number | null {
  const digits = minorDigits(currency);
  const cleaned = input.replace(/[,\s₹$€£]/g, "").trim();
  if (!/^\d+(\.\d*)?$/.test(cleaned) && !/^\.\d+$/.test(cleaned)) return null;
  const [whole = "0", frac = ""] = cleaned.split(".");
  if (frac.length > digits) return null;
  const minor = Number(whole || "0") * 10 ** digits + Number((frac + "0".repeat(digits)).slice(0, digits) || "0");
  if (!Number.isSafeInteger(minor)) return null;
  return minor;
}

export function minorToDecimalString(minor: number, currency = "INR"): string {
  const digits = minorDigits(currency);
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  if (digits === 0) return `${sign}${abs}`;
  const base = 10 ** digits;
  const whole = Math.floor(abs / base);
  const frac = String(abs % base).padStart(digits, "0");
  return `${sign}${whole}.${frac}`;
}

export function formatMoney(minor: number, currency = "INR", opts: { compact?: boolean } = {}): string {
  const digits = minorDigits(currency);
  const value = Number(minorToDecimalString(minor, currency));
  const locale = currency === "INR" ? "en-IN" : "en";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      notation: opts.compact ? "compact" : "standard",
      minimumFractionDigits: opts.compact ? 0 : value % 1 === 0 ? 0 : digits,
      maximumFractionDigits: opts.compact ? 1 : digits,
    }).format(value);
  } catch {
    return `${currency} ${minorToDecimalString(minor, currency)}`;
  }
}
