// Timezone helpers built on Intl only (works the same on server and client).

const fmtCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

function zonedParts(ms: number, tz: string) {
  const parts = partsFormatter(tz).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get("year"), mo: get("month"), d: get("day"), h: get("hour"), mi: get("minute"), s: get("second") };
}

/** "YYYY-MM-DD" calendar day of an instant in the trip timezone. */
export function dayKey(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  return `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** "YYYY-MM-DDTHH:mm" for <input type="datetime-local"> in the trip timezone. */
export function toLocalInput(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
}

/** Inverse of toLocalInput: wall-clock time in `tz` → epoch ms. */
export function fromLocalInput(value: string, tz: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  if (!m) return NaN;
  const [y, mo, d, h = "0", mi = "0"] = m.slice(1).map((x) => x ?? "0");
  const asUtc = Date.UTC(+y, +mo - 1, +d, +h, +mi);
  // Two passes handle DST edges.
  let guess = asUtc - offsetMs(asUtc, tz);
  guess = asUtc - offsetMs(guess, tz);
  return guess;
}

/**
 * Timestamp to save for a minute-precision datetime field. If the field still shows its original
 * value, keep the original exact time (seconds included): people were pre-selected using that exact
 * time, and rounding it down to the minute could put it before a member's join time.
 */
export function resolveInputTime(value: string, tz: string, original: { value: string; ms: number }): number {
  return value === original.value ? original.ms : fromLocalInput(value, tz);
}

function offsetMs(ms: number, tz: string): number {
  const p = zonedParts(ms, tz);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** Day number within the trip (Day 1 = start date). Can be ≤ 0 before the trip. */
export function tripDayNumber(ms: number, startDate: string, tz: string): number {
  const key = dayKey(ms, tz);
  const a = Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10));
  const b = Date.UTC(+startDate.slice(0, 4), +startDate.slice(5, 7) - 1, +startDate.slice(8, 10));
  return Math.round((a - b) / 86400000) + 1;
}

/** All "YYYY-MM-DD" keys between two dates inclusive. */
export function dayRange(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  let t = Date.UTC(+startDate.slice(0, 4), +startDate.slice(5, 7) - 1, +startDate.slice(8, 10));
  const end = Date.UTC(+endDate.slice(0, 4), +endDate.slice(5, 7) - 1, +endDate.slice(8, 10));
  let guard = 0;
  while (t <= end && guard++ < 400) {
    out.push(new Date(t).toISOString().slice(0, 10));
    t += 86400000;
  }
  return out;
}

export function formatInTz(ms: number, tz: string, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz, ...opts }).format(new Date(ms));
}

export function formatDateTime(ms: number, tz: string): string {
  return formatInTz(ms, tz, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export function formatDay(ms: number, tz: string): string {
  return formatInTz(ms, tz, { weekday: "short", day: "numeric", month: "short" });
}

/** End of a calendar day (23:59:59.999) in tz, as epoch ms. */
export function endOfDay(dayKeyValue: string, tz: string): number {
  return fromLocalInput(`${dayKeyValue}T23:59`, tz) + 59_999;
}
