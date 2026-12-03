import { test } from "node:test";
import assert from "node:assert/strict";
import { currentFinancialYear, endAfterMonths, monthsFrom, noticeEndDate, officeCostPayload, officeName, periodParams, splitMonths, statusLabel, tenureLabel } from "../src/lib/enterprise.ts";

/* Same cases as the web's utils/noticePeriod.js rules. */
test("1 year 11 months from 1 Jan 2026 ends on 30 Nov 2027", () => {
  assert.equal(endAfterMonths("2026-01-01", 23), "2027-11-30");
  assert.equal(endAfterMonths("2026-01-31", 1), "2026-02-27");
  assert.equal(endAfterMonths("", 12), "");
  assert.equal(endAfterMonths("2026-01-01", 0), "");
});

test("tenure is kept as total months and shown in years and months", () => {
  assert.equal(monthsFrom(1, 11), 23);
  assert.deepEqual(splitMonths(23), { years: 1, months: 11 });
  assert.equal(tenureLabel(23), "1 year 11 months");
  assert.equal(tenureLabel(108), "9 years");
  assert.equal(tenureLabel(1), "1 month");
});

test("notice end: months win over days; days count the start day", () => {
  assert.equal(noticeEndDate("2026-12-01", { months: 3 }), "2027-02-28");
  assert.equal(noticeEndDate("2026-12-01", { days: 30 }), "2026-12-30");
  assert.equal(noticeEndDate("", { days: 30 }), "");
});

test("Indian financial year runs April to March", () => {
  assert.equal(currentFinancialYear(new Date(2026, 11, 2)), "2026-27");
  assert.equal(currentFinancialYear(new Date(2027, 2, 31)), "2026-27");
  assert.equal(currentFinancialYear(new Date(2027, 3, 1)), "2027-28");
});

test("period params send only what the period needs", () => {
  assert.deepEqual(periodParams({ period: "FY", financialYear: "2026-27", from: "", to: "" }), { period: "FY", financialYear: "2026-27" });
  assert.deepEqual(periodParams({ period: "CUSTOM", financialYear: "2026-27", from: "2026-04-01", to: "" }), { period: "CUSTOM", from: "2026-04-01", to: undefined });
  assert.deepEqual(periodParams({ period: "MONTH", financialYear: "2026-27", from: "x", to: "y" }), { period: "MONTH" });
});

test("office cost fields: connection cost only when we paid for it", () => {
  const paid = officeCostPayload({ electricityConnection: "NO", electricityConnectionCost: "45000", electricity: { applicable: true, monthlyAmount: "" }, otherMonthlyExpense: "" });
  assert.equal(paid.electricityConnectionCost, 45000);
  assert.equal(paid.electricity.monthlyAmount, null);
  assert.equal(paid.otherMonthlyExpense, 0);
  assert.equal(officeCostPayload({ electricityConnection: "YES", electricityConnectionCost: "45000" }).electricityConnectionCost, null);
});

test("names and statuses read as on the web", () => {
  assert.equal(officeName({ name: "Aditya Gateway", unit: "607A" }), "Aditya Gateway – 607A");
  assert.equal(statusLabel("READY_VACANT"), "Ready for occupancy");
  assert.equal(statusLabel("SOMETHING_NEW"), "Something new");
});
