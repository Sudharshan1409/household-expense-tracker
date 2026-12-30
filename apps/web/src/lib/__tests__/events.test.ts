import test from "node:test";
import assert from "node:assert/strict";
import { getEventDisplayStatus, findMatchingEventForDate } from "../events.ts";

test("getEventDisplayStatus respects manual COMPLETED and date ranges", () => {
  assert.equal(getEventDisplayStatus({ status: "COMPLETED", startDate: "2027-01-01" }, "2026-12-30"), "COMPLETED");
  assert.equal(getEventDisplayStatus({ status: "ACTIVE", startDate: "2027-01-05", endDate: "2027-01-10" }, "2026-12-30"), "UPCOMING");
  assert.equal(getEventDisplayStatus({ status: "ACTIVE", startDate: "2026-12-25", endDate: "2026-12-31" }, "2026-12-30"), "ACTIVE");
  assert.equal(getEventDisplayStatus({ status: "ACTIVE", startDate: "2026-11-01", endDate: "2026-11-10" }, "2026-12-30"), "COMPLETED");
  assert.equal(getEventDisplayStatus({ status: "ACTIVE" }, "2026-12-30"), "ACTIVE");
});

test("findMatchingEventForDate matches most specific active event and ignores open-ended or completed", () => {
  const events = [
    { id: "open", householdId: "h", name: "Renovation", status: "ACTIVE" as const },
    { id: "done", householdId: "h", name: "Old Trip", startDate: "2026-12-01", endDate: "2026-12-31", status: "COMPLETED" as const },
    { id: "month", householdId: "h", name: "Holiday Season", startDate: "2026-12-01", endDate: "2026-12-31", status: "ACTIVE" as const },
    { id: "goa", householdId: "h", name: "Goa Trip", startDate: "2026-12-28", endDate: "2027-01-02", status: "ACTIVE" as const },
  ];

  assert.equal(findMatchingEventForDate(events, "2026-12-30")?.id, "goa");
  assert.equal(findMatchingEventForDate(events, "2026-12-15")?.id, "month");
  assert.equal(findMatchingEventForDate(events, "2026-10-01"), null);
});
