/**
 * One CSV cell that opens as plain text in spreadsheet apps. Text starting with = + - @ (or tab / CR)
 * would be run as a formula by Excel, Sheets or LibreOffice ("CSV injection"), so it gets a leading
 * apostrophe. Plain numbers (e.g. -12.50) are left alone. Quotes are doubled and the cell is quoted.
 */
export function csvCell(value: unknown): string {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
