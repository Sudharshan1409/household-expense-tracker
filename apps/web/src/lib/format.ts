export const formatINR = (val: number) => {
  return `₹${Math.round(val).toLocaleString("en-IN")}`;
};

export const formatINRPrecise = (val: number) => {
  return `₹${val.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 0 })}`;
};

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns a Date shifted by +5:30 so UTC getters reflect IST wall-clock components.
 */
export function getISTNow(input: Date | string = new Date()): Date {
  const base = typeof input === "string" ? new Date(input) : input;
  return new Date(base.getTime() + IST_OFFSET_MS);
}

/**
 * Returns YYYY-MM in IST (Asia/Kolkata, UTC+5:30).
 */
export function getISTMonthKey(input: Date | string = new Date()): string {
  const ist = getISTNow(input);
  if (Number.isNaN(ist.getTime())) {
    const fallback = getISTNow(new Date());
    return `${fallback.getUTCFullYear()}-${String(fallback.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}`;
}

export const getISTMonthString = () => getISTMonthKey(new Date());

/**
 * Returns YYYY-MM-DD in IST.
 */
export function getISTDayKey(input: Date | string = new Date()): string {
  const ist = getISTNow(input);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}-${String(ist.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Properly escapes a value for RFC-4180 CSV output.
 */
export function escapeCSVField(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  return `"${str.replace(/"/g, '""')}"`;
}
