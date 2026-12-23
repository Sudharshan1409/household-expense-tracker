import test from "node:test";
import assert from "node:assert/strict";
import { computeSplits, normalizeTags, computeProjectedMonthSpend } from "../finance.ts";
import { getISTMonthKey, escapeCSVField } from "../format.ts";

test("normalizeTags trims, strips #, deduplicates, removes blanks", () => {
  assert.deepEqual(
    normalizeTags(["#food", " food ", "", "#Travel", "Travel", "  "]),
    ["food", "Travel"]
  );
  assert.deepEqual(normalizeTags(undefined), []);
});

test("computeSplits handles personal (non-shared) expense", () => {
  const res = computeSplits({ amount: 500, isShared: false, paidBy: "u1" }, "u2");
  assert.deepEqual(res, { u1: 500 });
});

test("computeSplits handles EQUAL split with rounding remainder", () => {
  const res = computeSplits(
    { amount: 100, isShared: true, splitType: "EQUAL", splits: { u1: 0, u2: 0, u3: 0 } },
    "u1"
  );
  assert.equal(res.u1, 33.34);
  assert.equal(res.u2, 33.33);
  assert.equal(res.u3, 33.33);
  const sum = Number((res.u1 + res.u2 + res.u3).toFixed(2));
  assert.equal(sum, 100);
});

test("computeSplits handles PERCENTAGE split", () => {
  const res = computeSplits(
    { amount: 1000, isShared: true, splitType: "PERCENTAGE", splits: { u1: 60, u2: 40 } },
    "u1"
  );
  assert.deepEqual(res, { u1: 600, u2: 400 });
});

test("computeSplits handles EXACT split", () => {
  const res = computeSplits(
    { amount: 750, isShared: true, splitType: "EXACT", splits: { u1: 500, u2: 250 } },
    "u1"
  );
  assert.deepEqual(res, { u1: 500, u2: 250 });
});

test("getISTMonthKey handles UTC->IST midnight boundary correctly", () => {
  // 2026-11-30T19:00:00.000Z is 2026-12-01 00:30:00 IST -> MUST be 2026-12!
  assert.equal(getISTMonthKey("2026-11-30T19:00:00.000Z"), "2026-12");
  // 2026-11-30T18:00:00.000Z is 2026-11-30 23:30:00 IST -> MUST be 2026-11!
  assert.equal(getISTMonthKey("2026-11-30T18:00:00.000Z"), "2026-11");
});

test("escapeCSVField escapes quotes properly", () => {
  assert.equal(escapeCSVField('Lunch, "Team"'), '"Lunch, ""Team"""');
  assert.equal(escapeCSVField(null), '""');
});

test("computeProjectedMonthSpend projects linear pace", () => {
  assert.equal(computeProjectedMonthSpend(15000, 15, 30), 30000);
  assert.equal(computeProjectedMonthSpend(0, 10, 30), 0);
  assert.equal(computeProjectedMonthSpend(500, 0, 30), 0);
});
