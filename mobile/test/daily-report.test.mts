import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanCount, emptyFormValue, findFormProblem, shiftDateKey, toPayload, valueFromReport } from "../src/lib/dailyReport.ts";

const form = {
  key: "SALES",
  label: "Sales daily report",
  hasIssues: true,
  fields: [
    { key: "calls", label: "Calls made", kind: "count" as const },
    { key: "connected", label: "Connected", kind: "count" as const, partOf: "calls" },
    { key: "visits", label: "Site visits", kind: "count" as const, max: 20 },
    { key: "remarks", label: "Remarks", kind: "text" as const },
  ],
};

test("an empty form has every count blank and no issues", () => {
  const value = emptyFormValue(form);
  assert.deepEqual(value.counts, { calls: "", connected: "", visits: "" });
  assert.deepEqual(value.notes, { remarks: "" });
  assert.deepEqual(value.issues, []);
});

test("every count is required, 0 is fine", () => {
  const value = emptyFormValue(form);
  assert.equal(findFormProblem(form, value)?.field, "calls");
  value.counts = { calls: "0", connected: "0", visits: "0" };
  assert.equal(findFormProblem(form, value), null);
});

test("a count can't pass its maximum", () => {
  const value = { ...emptyFormValue(form), counts: { calls: "5", connected: "2", visits: "21" } };
  assert.equal(findFormProblem(form, value)?.field, "visits");
});

test("a part can't be more than its whole", () => {
  const value = { ...emptyFormValue(form), counts: { calls: "3", connected: "4", visits: "0" } };
  const problem = findFormProblem(form, value);
  assert.equal(problem?.field, "calls");
  assert.match(problem!.message, /can't be more than Calls made/);
});

test("an issue needs a description", () => {
  const value = { ...emptyFormValue(form), counts: { calls: "1", connected: "1", visits: "0" }, issues: [{ category: "OTHER", description: " ", status: "PENDING" as const, priority: "LOW" as const }] };
  assert.equal(findFormProblem(form, value)?.field, "issues");
});

test("a saved report round-trips through the form", () => {
  const value = valueFromReport(form, { counts: { calls: 12, connected: 0, visits: 3 }, notes: { remarks: "ok" }, issues: [] });
  assert.equal(value.counts.connected, "0");
  assert.deepEqual(toPayload(value).counts, { calls: 12, connected: 0, visits: 3 });
});

test("counts keep digits only; dates shift by whole days", () => {
  assert.equal(cleanCount("1,2a3"), "123");
  assert.equal(shiftDateKey("2026-12-01", -1), "2026-11-30");
  assert.equal(shiftDateKey("2026-02-28", 1), "2026-03-01");
  assert.equal(shiftDateKey("2026-12-01", -29), "2026-11-02");
});
