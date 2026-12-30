export type EventStatus = "ACTIVE" | "COMPLETED";
export type EventDisplayStatus = "UPCOMING" | "ACTIVE" | "COMPLETED";

export interface HouseholdEvent {
  id: string;
  householdId: string;
  name: string;
  emoji?: string;
  color?: string;
  description?: string;
  startDate?: string; // YYYY-MM-DD
  endDate?: string;   // YYYY-MM-DD
  budget?: number;
  status: EventStatus;
  excludeFromMonthlyBudget?: boolean;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export const EVENT_EMOJI_PRESETS = [
  "🎉",
  "✈️",
  "🏖️",
  "🪔",
  "💍",
  "🏠",
  "🎂",
  "🚗",
  "🎁",
  "🏥",
  "🎓",
  "🛒",
];

export const EVENT_COLOR_PRESETS = [
  { name: "Cobalt", hex: "#3b82f6" },
  { name: "Violet", hex: "#8b5cf6" },
  { name: "Emerald", hex: "#10b981" },
  { name: "Rose", hex: "#f43f5e" },
  { name: "Amber", hex: "#f59e0b" },
  { name: "Cyan", hex: "#06b6d4" },
  { name: "Pink", hex: "#ec4899" },
  { name: "Coral", hex: "#ff6b4a" },
];

/**
 * Computes UPCOMING / ACTIVE / COMPLETED from manual status + optional YYYY-MM-DD range.
 */
export function getEventDisplayStatus(
  event: Pick<HouseholdEvent, "status" | "startDate" | "endDate">,
  todayDayKey: string
): EventDisplayStatus {
  if (event.status === "COMPLETED") return "COMPLETED";
  if (event.startDate && todayDayKey < event.startDate) return "UPCOMING";
  if (event.endDate && todayDayKey > event.endDate) return "COMPLETED";
  return "ACTIVE";
}

/**
 * Finds the best matching active event whose [startDate, endDate] range covers dayKey (YYYY-MM-DD).
 * Open-ended events (missing both dates) are not auto-suggested to avoid false positives.
 */
export function findMatchingEventForDate(
  events: HouseholdEvent[],
  dayKey: string
): HouseholdEvent | null {
  if (!dayKey || !Array.isArray(events) || events.length === 0) return null;

  const candidates = events.filter((ev) => {
    if (ev.status === "COMPLETED") return false;
    if (!ev.startDate && !ev.endDate) return false;
    if (ev.startDate && dayKey < ev.startDate) return false;
    if (ev.endDate && dayKey > ev.endDate) return false;
    return true;
  });

  if (candidates.length === 0) return null;
  // Prefer the event with the most recent startDate (most specific)
  candidates.sort((a, b) => (b.startDate || "").localeCompare(a.startDate || ""));
  return candidates[0];
}
