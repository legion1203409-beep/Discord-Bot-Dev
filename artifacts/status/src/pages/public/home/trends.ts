/** Small pure helpers for the "Ultimele 30 de zile" section. */

const MONTHS = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "noi", "dec"];
const MONTHS_LONG = ["ianuarie", "februarie", "martie", "aprilie", "mai", "iunie", "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie"];

/** "2026-12-18" → "18 dec". */
export function shortDay(day: string): string {
  const [, month, date] = day.split("-").map(Number);
  return `${date} ${MONTHS[(month ?? 1) - 1]}`;
}

/** "2026-12" → "decembrie" (with the year when it isn't the current one). */
export function monthName(month: string, currentYear = new Date().getFullYear()): string {
  const [year, index] = month.split("-").map(Number);
  const name = MONTHS_LONG[(index ?? 1) - 1] ?? month;
  return year === currentYear ? name : `${name} ${year}`;
}

/** 20 → "20:00–21:00". */
export function hourRange(hour: number): string {
  const pad = (value: number) => String(value % 24).padStart(2, "0");
  return `${pad(hour)}:00–${pad(hour + 1)}:00`;
}

/** The index of the largest value; -1 when every value is 0. */
export function peakIndex(values: number[]): number {
  let best = -1;
  values.forEach((value, index) => { if (value > 0 && (best < 0 || value > values[best]!)) best = index; });
  return best;
}

export function plural(value: number, one: string, many: string): string {
  return `${new Intl.NumberFormat("ro-RO").format(value)} ${value === 1 ? one : many}`;
}
