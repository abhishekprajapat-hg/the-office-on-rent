/*
 * Enterprise Office Management CRM - Enhancement Requirements (Nov 2026).
 * Each test follows a worked example from the requirements document, so the
 * numbers here are the ones the business signed off. Pure rules only; the
 * database-backed flows are checked in the live walkthrough.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const F = require("../src/services/enterpriseFinance.service");
const E = require("../src/constants/enterprise.constants");
const ent = require("../src/services/enterprise.service");
const src = (p) => fs.readFileSync(path.join(__dirname, "..", "src", p), "utf8").replace(/\r\n/g, "\n");
const front = (p) => fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "src", p), "utf8").replace(/\r\n/g, "\n");
const d = (s) => new Date(`${s}T00:00:00Z`);
const day = (x) => (x ? new Date(x).toISOString().slice(0, 10) : null);

const owner = (over = {}) => ({
  _id: "own", side: "OWNER", status: "ACTIVE", commencementDate: d("2025-12-01"), rentCommencementDate: d("2025-12-01"), endDate: d("2030-11-30"),
  baseRent: 30000, rentDueDay: 5, escalations: [], maintenance: { method: "FIXED", amount: 4000 }, otherCharges: [], ...over,
});
const tenant = (over = {}) => ({
  _id: "ten", side: "TENANT", status: "ACTIVE", commencementDate: d("2026-04-01"), rentCommencementDate: d("2026-04-01"), endDate: d("2027-02-28"),
  baseRent: 50000, rentDueDay: 5, escalations: [], maintenance: { method: "INCLUDED" }, otherCharges: [], ...over,
});

/* ---------------------------------------------------------- 2. inventory -- */

test("2.1 unit / suite takes letters and numbers: 607A, 807B, 301C, 402D", () => {
  for (const unit of ["607A", "807B", "301C", "402D", "G-12", "Tower B / 1104"]) {
    assert.equal(ent.sanitizeOffice({ name: "Aditya Gateway", address: "MR-10, Indore", unit }).unit, unit);
  }
  assert.equal(require("../src/models/EnterpriseOffice").schema.path("unit").instance, "String");
  assert.doesNotMatch(front("modules/enterprise/enterpriseForms.jsx"), /label="Unit \/ suite"[^>]*type="number"/);
  assert.match(front("modules/enterprise/enterpriseForms.jsx"), /label="Unit \/ suite" value=\{form\.unit\} onChange=\{set\("unit"\)\} placeholder="e\.g\. 607A"/);
});

test("2.2 'Office Name / Address' read 'Building Name / Address'; units of one building group together", () => {
  assert.throws(() => ent.sanitizeOffice({ address: "MR-10, Indore" }), /building name/i);
  assert.throws(() => ent.sanitizeOffice({ name: "Aditya Gateway" }), /building address/i);
  const a = ent.sanitizeOffice({ name: "Aditya Gateway", address: "MR-10, Indore", unit: "607A" });
  const b = ent.sanitizeOffice({ name: "  aditya   GATEWAY ", address: "MR-10, Indore", unit: "807B" });
  assert.equal(a.buildingKey, b.buildingKey, "607A and 807B are units of the same building");
  assert.equal(ent.officeDisplayName({ name: "Aditya Gateway", unit: "607A" }), "Aditya Gateway – 607A");
  for (const file of ["modules/enterprise/enterpriseForms.jsx", "modules/enterprise/EnterpriseOfficePage.jsx"]) {
    const ui = front(file);
    assert.match(ui, /label="Building name"/, file);
    assert.match(ui, /label="Building address"/, file);
    assert.doesNotMatch(ui, /label="Office name"|label="Office address"/, file);
  }
  assert.match(src("routes/enterprise.routes.js"), /router\.get\("\/buildings"/);
});

/* -------------------------------------------------------- 3. landlord KYC -- */

test("3 landlord KYC: PAN, Aadhaar, then company documents from the existing company checklist", async () => {
  assert.deepEqual(E.OWNER_PERSON_ITEMS.map((i) => i.label), ["PAN card", "Aadhaar card"]);
  assert.ok(E.DOCUMENT_SCOPES.includes("OWNER"));
  assert.equal(require("../src/models/EnterpriseDocument").schema.path("ownerId").options.ref, "EnterpriseOwner");
  const Checklist = require("../src/models/EnterpriseChecklist");
  const original = Checklist.findOne;
  Checklist.findOne = () => ({ lean: async () => null }); // no Admin edit: the company handout defaults apply
  try {
    const company = await ent.ownerChecklistItems("c1", { entityType: "COMPANY" });
    const keys = company.map((i) => i.key);
    for (const k of ["ownerPan", "ownerAadhaar", "coi", "companyPan", "authorisationLetter"]) assert.ok(keys.includes(k), k);
    assert.ok(company.every((i) => i.scope === "OWNER"));
    // Only the company's own ENTITY items are used - no new list is invented.
    const fromHandout = E.DEFAULT_CHECKLISTS.COMPANY.filter((i) => i.scope === "ENTITY").map((i) => i.key);
    assert.deepEqual(keys.slice(2), fromHandout);
    assert.deepEqual((await ent.ownerChecklistItems("c1", { entityType: "INDIVIDUAL" })).map((i) => i.key), ["ownerPan", "ownerAadhaar"]);
  } finally { Checklist.findOne = original; }
  // Restricted and audited: protected folder, logged downloads, logged KYC views.
  assert.ok(require("../src/services/documentAccess.service").isProtectedClientDocument("enterprise-documents/pan.pdf"));
  assert.match(src("routes/enterprise.routes.js"), /ENTERPRISE_OWNER_KYC_VIEWED/);
  assert.match(src("routes/enterprise.routes.js"), /ENTERPRISE_DOCUMENT_UPLOADED/);
});

/* ------------------------------------------------- 4. lease and agreement -- */

test("4.1 maintenance: ₹4 per sq ft × 1,000 sq ft = ₹4,000 a month; fixed amounts still work", () => {
  assert.equal(F.maintenanceMonthly({ method: "PER_SQFT", rate: 4, area: 1000 }), 4000);
  assert.equal(F.maintenanceMonthly({ method: "FIXED", amount: 4000 }), 4000);
  assert.equal(F.maintenanceMonthly({ method: "INCLUDED" }), 0);
  // The office area fills in when the agreement gives only the rate.
  const derived = ent.deriveAgreement({ maintenance: { method: "PER_SQFT", rate: 4, area: null } }, { area: 1000 });
  assert.equal(derived.maintenance.area, 1000);
  assert.equal(derived.maintenance.amount, 4000);
  assert.throws(() => ent.deriveAgreement({ maintenance: { method: "PER_SQFT", rate: 4 } }, {}), /area/i);
  const rows = F.buildSchedule(owner({ maintenance: { method: "PER_SQFT", rate: 4, area: 1000 }, endDate: d("2026-02-28") }));
  assert.ok(rows.filter((r) => r.chargeType === "MAINTENANCE").every((r) => r.gross === 4000));
  assert.ok(E.MAINTENANCE_METHODS.includes("PER_SQFT"));
});

test("4.2 escalation: % every N years, revised rent worked out, history kept", () => {
  const a = owner({ endDate: d("2029-11-30"), escalationRule: { percent: 5, everyMonths: 12, firstEffectiveDate: d("2026-12-01") }, escalations: [{ effectiveDate: d("2026-06-01"), method: "AMOUNT", value: 0, note: "typed by hand" }] });
  const merged = F.mergeEscalations(a);
  assert.deepEqual(merged.filter((e) => e.auto).map((e) => day(e.effectiveDate)), ["2026-12-01", "2027-12-01", "2028-12-01"]);
  assert.ok(merged.some((e) => e.note === "typed by hand"), "hand-entered escalations are kept");
  const withRows = { ...a, escalations: merged };
  assert.equal(F.rentOn(withRows, d("2026-11-30")), 30000);
  assert.equal(F.rentOn(withRows, d("2026-12-01")), 31500);
  assert.equal(F.rentOn(withRows, d("2027-12-01")), 33075);
  assert.equal(F.rentOn(withRows, d("2028-12-01")), 34728.75);
  const history = F.escalationSchedule(withRows).filter((e) => e.auto);
  assert.deepEqual(history.map((e) => [e.rentBefore, e.rentAfter]), [[30000, 31500], [31500, 33075], [33075, 34728.75]]);
  // Every 2 years; and removing the rule removes only its rows.
  assert.equal(F.expandEscalationRule({ ...a, escalationRule: { percent: 10, everyMonths: 24, firstEffectiveDate: d("2026-12-01") } }).length, 2);
  const cleared = ent.deriveAgreement({ ...withRows, escalationRule: { percent: null } }, {});
  // Removing the rule drops only its future rows; any already in effect stay as history.
  assert.ok(cleared.escalations.filter((e) => e.auto).every((e) => new Date(e.effectiveDate) <= new Date()));
  // The schedule bills the revised rent.
  const rent = F.buildSchedule(withRows).filter((r) => r.chargeType === "RENT");
  assert.equal(rent.find((r) => day(r.periodStart) === "2026-12-01").gross, 31500);
});

test("4.3 tenure and lock-in in years and months; dates worked out, a typed date wins", () => {
  const cases = [[11, "2026-11-30"], [23, "2027-11-30"], [35, "2028-11-30"], [42, "2029-06-30"], [108, "2034-12-31"]];
  for (const [months, end] of cases) assert.equal(day(F.endAfterMonths(d("2026-01-01"), months)), end, `${F.tenureLabel(months)}`);
  assert.equal(F.tenureLabel(23), "1 year 11 months");
  assert.equal(F.tenureLabel(108), "9 years");
  const filled = ent.deriveAgreement({ commencementDate: d("2026-01-01"), tenureMonths: 35, lockInMonths: 11 }, {});
  assert.equal(day(filled.endDate), "2028-11-30");
  assert.equal(day(filled.lockInEndDate), "2026-11-30");
  const typed = ent.deriveAgreement({ commencementDate: d("2026-01-01"), tenureMonths: 35, endDate: d("2028-12-15"), lockInMonths: 11, lockInEndDate: d("2026-12-31") }, {});
  assert.equal(typed.endDate, undefined, "contract wording wins");
  assert.equal(typed.lockInEndDate, undefined);
  // Landlord and tenant agreements are separate records with their own tenure and lock-in.
  const A = require("../src/models/EnterpriseAgreement").schema;
  for (const p of ["tenureMonths", "lockInMonths", "lockInEndDate", "side"]) assert.ok(A.path(p), p);
});

test("4.4 agreement documents: renewals, addendums and supplementary agreements", () => {
  for (const c of ["LEASE_DEED", "RENEWAL", "ADDENDUM", "SUPPLEMENTARY", "AMENDMENT"]) assert.ok(E.DOCUMENT_CATEGORIES.includes(c), c);
});

test("4.5 registration and stamp duty: by side, with totals; counted once in profit / loss", () => {
  assert.deepEqual(E.AGREEMENT_EXPENSE_TYPES.slice(0, 2), ["REGISTRATION", "STAMP_DUTY"]);
  const st = F.officeStatement({
    office: { createdAt: d("2026-01-01") },
    ledger: [
      { kind: "AGREEMENT_EXPENSE", side: "OWNER", expenseType: "REGISTRATION", amount: 12000, date: d("2026-01-05") },
      { kind: "AGREEMENT_EXPENSE", side: "OWNER", expenseType: "STAMP_DUTY", amount: 8000, date: d("2026-01-05") },
      { kind: "AGREEMENT_EXPENSE", side: "TENANT", expenseType: "REGISTRATION", amount: 5000, date: d("2026-04-02") },
    ],
    today: d("2026-06-30"),
  });
  assert.deepEqual([st.registration.owner, st.registration.tenant, st.registration.total], [20000, 5000, 25000]);
  assert.equal(st.expenses.total, 0, "registration is not an operating expense");
  assert.equal(st.profitLoss, -25000);
});

/* ------------------------------------------------------- 5. electricity -- */

test("5.1 no electricity connection: its expense is part of the setup investment", () => {
  const fit = F.fitOutSummary({ fitOutBudget: 500000, electricityConnection: "NO", electricityConnectionCost: 25000 }, [{ kind: "EXPENSE", category: "INTERIORS", amount: 400000, amountPaid: 400000 }]);
  assert.equal(fit.electricityConnection, 25000);
  assert.equal(fit.totalInvestment, 425000);
  assert.equal(F.fitOutSummary({ electricityConnection: "YES", electricityConnectionCost: 25000 }, []).totalInvestment, 0, "Yes needs no cost");
  const clean = ent.sanitizeOffice({ name: "B", address: "A", electricityConnection: "YES", electricityConnectionCost: 9 });
  assert.equal(clean.electricityConnectionCost, null);
});

test("5.2 electricity while vacant counts in holding cost and stops at tenant handover", () => {
  const office = { electricity: { applicable: true, billingType: "FIXED", monthlyAmount: 1500 }, otherMonthlyExpense: 0 };
  assert.equal(F.monthlyHoldingCost({ office, ownerAgreement: owner(), date: d("2026-02-10") }).electricity, 1500);
  const handedOver = tenant({ possessionDate: d("2026-03-20") });
  assert.equal(F.monthlyHoldingCost({ office, ownerAgreement: owner(), tenantAgreement: handedOver, date: d("2026-03-25") }).electricity, 0);
  assert.equal(F.monthlyHoldingCost({ office, ownerAgreement: owner(), tenantAgreement: handedOver, date: d("2026-03-19") }).electricity, 1500);
  // Bills: an unpaid bill past its due date is flagged.
  const alerts = F.officeAlerts({ office: { _id: "o", operationalStatus: "READY_VACANT" }, ledger: [{ kind: "ELECTRICITY", amount: 1500, amountPaid: 0, paymentStatus: "OUTSTANDING", dueDate: d("2026-02-15") }], today: d("2026-02-20") });
  assert.ok(alerts.some((a) => a.type === "ELECTRICITY_DUE" && a.severity === "high" && a.amount === 1500));
});

test("5.3 IVRS: feasibility written up; bills record the portal amount for a manual check", () => {
  const note = fs.readFileSync(path.join(__dirname, "..", "..", "docs", "IVRS_ELECTRICITY_FEASIBILITY.md"), "utf8");
  assert.match(note, /BBPS/);
  assert.match(note, /manual verification workflow/i);
  const L = require("../src/models/EnterpriseLedgerEntry").schema;
  assert.ok(L.path("portalAmount") && L.path("billingMonth"));
  assert.ok(require("../src/models/EnterpriseOffice").schema.path("electricity.consumerNumber"));
});

/* ------------------------------------------------------------ 6, 7. tax -- */

test("6.1 tenant escalation contact is its own role", () => {
  assert.ok(E.TENANT_CONTACT_ROLES.includes("ESCALATION"));
});

test("6.2 tenant TDS: rent ₹50,000, TDS 10% = ₹5,000, net received ₹45,000", () => {
  const ob = F.buildSchedule(tenant({ tdsPercent: 10, endDate: d("2026-04-30") }))[0];
  assert.equal(ob.gross, 50000);
  assert.equal(ob.tdsExpected, 5000);
  const st = F.officeStatement({ office: {}, obligations: [{ ...ob, direction: "RECEIVABLE", paidTds: 5000 }], from: d("2026-04-01"), to: d("2026-04-30"), today: d("2026-05-15") });
  assert.equal(st.revenue.rent, 50000, "revenue is the gross rent - TDS is not a cost");
  assert.equal(st.tax.tdsByTenantsExpected, 5000);
  assert.equal(st.netRentReceivable, 45000);
  const fy = F.taxSummary([{ ...ob, direction: "RECEIVABLE", paidTds: 5000 }]);
  assert.deepEqual([fy[0].side, fy[0].financialYear, fy[0].gross, fy[0].tdsExpected, fy[0].net], ["TENANT", "2026-27", 50000, 5000, 45000]);
});

test("7.1 landlord TDS: lease rent ₹30,000, TDS 10% = ₹3,000, net paid ₹27,000", () => {
  const ob = F.buildSchedule(owner({ tdsPercent: 10, maintenance: { method: "INCLUDED" }, endDate: d("2025-12-31") }))[0];
  assert.equal(ob.tdsExpected, 3000);
  const st = F.officeStatement({ office: {}, obligations: [{ ...ob, direction: "PAYABLE" }], today: d("2026-01-15") });
  assert.equal(st.netPayableToLandlord, 27000);
  assert.equal(st.expenses.rent, 30000);
});

test("7.2 GST both sides: configurable, Yes/No, never in revenue or contribution, no rate hardcoded", () => {
  assert.ok(F.buildSchedule(tenant({ gstPercent: 18, endDate: d("2026-04-30") }))[0].taxAmount === 9000);
  assert.ok(F.buildSchedule(tenant({ gstApplicable: false, gstPercent: 18, endDate: d("2026-04-30") })).every((r) => r.taxAmount === 0));
  assert.ok(F.buildSchedule(tenant({ endDate: d("2026-04-30") })).every((r) => r.taxAmount === 0 && r.tdsExpected === 0), "no rate is assumed");
  const ob = { ...F.buildSchedule(tenant({ gstPercent: 18, endDate: d("2026-04-30") }))[0], direction: "RECEIVABLE" };
  const st = F.officeStatement({ office: {}, obligations: [ob], today: d("2026-05-01") });
  assert.equal(st.revenue.total, 50000);
  assert.equal(st.tax.gstCollected, 9000);
  assert.equal(st.contribution, 50000);
  const svc = src("services/enterpriseFinance.service.js") + src("services/enterprise.service.js");
  assert.doesNotMatch(svc, /gstPercent\s*[:=]\s*18|tdsPercent\s*[:=]\s*10\b/, "no tax rate written into the code");
  assert.ok(E.TAX_STATUSES.includes("VERIFIED") && E.TAX_STATUSES.includes("MISMATCH"));
});

/* --------------------------------------------------- 8. vacancy holding -- */

test("8.1 holding cost: ₹30,000 + ₹4,000 + ₹1,500 + ₹500 = ₹36,000 a month; 3 months = ₹1,08,000", () => {
  const office = {
    createdAt: d("2025-12-01"), operationalStatus: "OCCUPIED", otherMonthlyExpense: 500,
    electricity: { applicable: true, billingType: "FIXED", monthlyAmount: 1500 },
    statusHistory: [
      { status: "READY_VACANT", from: d("2026-01-01"), to: d("2026-03-31") },
      { status: "OCCUPIED", from: d("2026-04-01"), to: null },
    ],
  };
  const month = F.monthlyHoldingCost({ office, ownerAgreement: owner(), date: d("2026-02-10") });
  assert.deepEqual(month, { rent: 30000, maintenance: 4000, electricity: 1500, other: 500, total: 36000 });
  const v = F.vacancyCost({ office, ownerAgreement: owner(), today: d("2026-06-30") });
  assert.equal(v.days, 90);
  assert.equal(v.accumulated, 108000);
  assert.equal(v.currentlyVacant, false);
  // Clipped to a date range: February only.
  assert.equal(F.vacancyCost({ office, ownerAgreement: owner(), from: d("2026-02-01"), to: d("2026-02-28"), today: d("2026-06-30") }).accumulated, 36000);
});

test("8.1 rent is tracked for all 10 offices while only the 8 occupied ones earn", () => {
  const offices = Array.from({ length: 10 }, (_, i) => ({ _id: `o${i}`, operationalStatus: i < 8 ? "OCCUPIED" : "READY_VACANT", createdAt: d("2026-01-01") }));
  const metrics = offices.map((o, i) => F.officeMetrics({ office: o, ownerAgreement: owner({ maintenance: { method: "INCLUDED" } }), tenantAgreement: i < 8 ? tenant({ commencementDate: d("2026-01-01"), rentCommencementDate: d("2026-01-01") }) : null, today: d("2026-05-01") }));
  assert.equal(metrics.reduce((a, m) => a + m.ownerRentMonthly, 0), 300000, "rent payable on all 10");
  assert.equal(metrics.reduce((a, m) => a + m.tenantRentMonthly, 0), 400000, "rent earned on 8");
  const occupied = offices.filter((o) => ["OCCUPIED", "NOTICE_EXIT"].includes(o.operationalStatus)).length;
  assert.equal((occupied / offices.length) * 100, 80);
  assert.match(src("services/enterprise.service.js"), /occupancyPercent: pctOf\(occupied\), vacancyPercent: pctOf\(vacant\)/);
});

test("8.2 statuses: the six of the brief, dated; notice period is not a holding cost", () => {
  for (const s of ["READY_VACANT", "FIT_OUT", "OCCUPIED", "NOTICE_EXIT", "UNDER_MAINTENANCE"]) assert.ok(E.OPERATIONAL_STATUSES.includes(s), s);
  assert.ok(!E.HOLDING_STATUSES.includes("NOTICE_EXIT"), "the outgoing tenant still pays during notice");
  assert.ok(E.HOLDING_STATUSES.includes("FIT_OUT") && E.HOLDING_STATUSES.includes("UNDER_MAINTENANCE"));
  const office = { operationalStatus: "FIT_OUT", createdAt: d("2026-01-01"), statusHistory: [{ status: "FIT_OUT", from: d("2026-01-01"), to: null }], history: [], markModified() {} };
  ent.setOfficeStatus(office, "READY_VACANT", { _id: "u", name: "Asha" }, { date: d("2026-03-01") });
  assert.equal(office.operationalStatus, "READY_VACANT");
  assert.equal(day(office.statusHistory[0].to), "2026-02-28");
  assert.equal(day(office.statusHistory[1].from), "2026-03-01");
  assert.equal(ent.setOfficeStatus(office, "READY_VACANT", null, { date: d("2026-03-05") }), false, "same status adds no row");
  // Rent-free months from the landlord cost no rent.
  const free = owner({ rentFreePeriods: [{ startDate: d("2026-01-01"), endDate: d("2026-01-31") }] });
  assert.equal(F.monthlyHoldingCost({ office: {}, ownerAgreement: free, date: d("2026-01-15") }).rent, 0);
});

/* ------------------------------------------------- 9, 10. fit-out, reports -- */

test("10.3 contribution: ₹50,000 − ₹30,000 − ₹4,000 − ₹1,000 = ₹15,000; vacant = minus holding cost", () => {
  const office = { otherMonthlyExpense: 1000, electricity: { applicable: true, monthlyAmount: 1500 } };
  const let_ = F.officeMetrics({ office, ownerAgreement: owner(), tenantAgreement: tenant({ commencementDate: d("2026-01-01"), rentCommencementDate: d("2026-01-01") }), today: d("2026-05-01") });
  assert.equal(let_.operatingContributionMonthly, 15000, "electricity is the tenant's once let");
  const vacant = F.officeMetrics({ office, ownerAgreement: owner(), today: d("2026-05-01") });
  assert.equal(vacant.operatingContributionMonthly, -36500);
  assert.equal(vacant.operatingContributionMonthly, -vacant.holdingCostMonthly);
});

test("10.4 statement keeps revenue, expenses, tax, cash, deposits and investment apart; periods by FY", () => {
  const obligations = [
    { direction: "RECEIVABLE", chargeType: "RENT", periodStart: d("2026-04-01"), dueDate: d("2026-04-05"), gross: 50000, taxAmount: 9000, tdsExpected: 5000, paidTds: 5000 },
    { direction: "PAYABLE", chargeType: "RENT", periodStart: d("2026-04-01"), dueDate: d("2026-04-05"), gross: 30000, taxAmount: 0, tdsExpected: 3000, paidTds: 3000 },
    { direction: "PAYABLE", chargeType: "MAINTENANCE", periodStart: d("2026-04-01"), dueDate: d("2026-04-05"), gross: 4000, taxAmount: 0, tdsExpected: 0 },
    { direction: "RECEIVABLE", chargeType: "RENT", periodStart: d("2026-03-01"), dueDate: d("2026-03-05"), gross: 50000, taxAmount: 0, tdsExpected: 0 },
  ];
  const ledger = [
    { kind: "DEPOSIT", side: "TENANT", entryType: "COLLECTED", amount: 150000, date: d("2026-04-01") },
    { kind: "DEPOSIT", side: "OWNER", entryType: "PAID", amount: 90000, date: d("2026-04-01") },
    { kind: "EXPENSE", category: "FURNITURE", amount: 200000, amountPaid: 200000, date: d("2026-04-10") },
    { kind: "ELECTRICITY", billingMonth: d("2026-04-01"), amount: 1500, amountPaid: 1500, date: d("2026-04-28") },
  ];
  const transactions = [{ direction: "RECEIVABLE", date: d("2026-04-06"), amount: 54000 }, { direction: "PAYABLE", date: d("2026-04-06"), amount: 31000 }];
  const range = F.financialYearRange("2026-27");
  const st = F.officeStatement({ office: { otherMonthlyExpense: 0, createdAt: d("2026-01-01") }, obligations, ledger, transactions, ...range, today: d("2026-04-30") });
  assert.equal(st.revenue.total, 50000, "March belongs to FY 2025-26; GST and TDS are not revenue");
  assert.equal(st.expenses.total, 35500);
  assert.equal(st.contribution, 14500);
  assert.equal(st.deposits.collectedFromTenant, 150000);
  assert.equal(st.deposits.paidToLandlord, 90000);
  assert.equal(st.investment.total, 200000);
  assert.equal(st.profitLoss, 14500 - 200000, "deposits are not profit");
  assert.deepEqual([st.cash.received, st.cash.paid], [54000, 31000]);
  assert.equal(F.financialYearOf(d("2026-03-31")), "2025-26");
  assert.equal(F.financialYearOf(d("2026-04-01")), "2026-27");
  const total = F.addStatements([st, st]);
  assert.equal(total.contribution, 29000);
  assert.equal(total.revenue.total, 100000);
});

/* --------------------------------------------------------- 11. notice -- */

test("11 notice from 1 December: status on that date, vacating date worked out, alert and upcoming vacancy", () => {
  assert.equal(day(F.noticeEndDate(d("2026-12-01"), { months: 1 })), "2026-12-31");
  assert.equal(day(F.noticeEndDate(d("2026-12-01"), { months: 3 })), "2027-02-28");
  assert.equal(day(F.noticeEndDate(d("2026-12-01"), { days: 30 })), "2026-12-30");
  const t = tenant({ commencementDate: d("2026-01-01"), endDate: d("2027-12-31"), notice: { status: "ACTIVE", activationDate: d("2026-12-01"), expectedVacatingDate: d("2026-12-31") } });
  const alerts = F.officeAlerts({ office: { _id: "o", operationalStatus: "NOTICE_EXIT" }, ownerAgreement: owner(), tenantAgreement: t, today: d("2026-12-01") });
  assert.ok(alerts.some((a) => a.type === "NOTICE_ACTIVATED" && day(a.date) === "2026-12-01"));
  assert.ok(alerts.some((a) => a.type === "UPCOMING_VACANCY" && day(a.date) === "2026-12-31"));
  assert.ok(!alerts.some((a) => a.type === "VACANT_EXPOSURE"), "an office on notice still earns rent");
  for (const type of ["NOTICE_ACTIVATED", "UPCOMING_VACANCY"]) assert.ok(E.REMINDER_TYPES.includes(type), type);
  assert.match(src("services/enterprise.service.js"), /await activateDueNotices\(\{ companyId: cid, today \}\)/, "the sweep starts notices on their date");
  assert.match(src("services/enterprise.service.js"), /setOfficeStatus\(office, "NOTICE_EXIT"/);
  assert.match(src("routes/enterprise.routes.js"), /router\.post\("\/agreements\/:id\/notice"/);
});

test("11 Co-working uses the same notice rule, and alerts the day it starts", async () => {
  const util = await import(pathToFileURL(path.join(__dirname, "..", "..", "frontend", "src", "utils", "noticePeriod.js")).href);
  for (const [start, opts] of [["2026-12-01", { months: 1 }], ["2026-12-01", { days: 30 }], ["2026-01-31", { months: 1 }]]) {
    assert.equal(util.noticeEndDate(start, opts), day(F.noticeEndDate(d(start), opts)), `${start} ${JSON.stringify(opts)}`);
  }
  assert.equal(util.endAfterMonths("2026-01-01", 23), day(F.endAfterMonths(d("2026-01-01"), 23)));
  assert.equal(util.noticeStatus({ activationDate: "2026-12-01" }, "2026-11-30"), "SCHEDULED");
  assert.equal(util.noticeStatus({ activationDate: "2026-12-01" }, "2026-12-01"), "ACTIVE");
  const { startedNotices } = require("../src/services/coworkingNotice.service");
  const cabins = [
    { code: "C1", label: "Cabin 1", client: { id: "k1", name: "Kiran Labs" }, contract: { notice: { activationDate: "2026-12-01", expectedVacatingDate: "2026-12-30" } } },
    { code: "C2", label: "Cabin 2", client: { id: "k1", name: "Kiran Labs" }, contract: { notice: { activationDate: "2026-12-01", expectedVacatingDate: "2026-12-30" } } },
    { code: "C3", label: "Cabin 3", client: { id: "k2", name: "Later Ltd" }, contract: { notice: { activationDate: "2026-12-20" } } },
    { code: "C4", label: "Cabin 4", client: { id: "k3", name: "Gone" }, contract: { notice: { activationDate: "2026-12-01", status: "WITHDRAWN" } } },
  ];
  const started = startedNotices(cabins, d("2026-12-01"));
  assert.equal(started.length, 1);
  assert.deepEqual(started[0].cabins, ["Cabin 1", "Cabin 2"]);
  const board = front("modules/coworking/booking/boardStore.js");
  assert.match(board, /case "GIVE_NOTICE"/);
  assert.match(board, /notice: cabin\.contract\.notice/, "notice is kept in the client's history");
  assert.match(src("server.js"), /runCoworkingNoticeAlerts/);
});

/* ------------------------------------------------------ 12. history -- */

test("12 tenant replacement: separate periods, nothing overwritten (ABC → XYZ → PQR at Aditya Gateway 607A)", () => {
  const today = d("2026-12-15");
  const abc = tenant({ _id: "a", tenantId: "t1", commencementDate: d("2025-01-01"), endDate: d("2025-12-31"), status: "EXPIRED" });
  const xyz = tenant({ _id: "b", tenantId: "t2", commencementDate: d("2026-01-01"), endDate: d("2026-12-31"), status: "TERMINATED", occupancyEndedAt: d("2026-11-30"), vacatingDate: d("2026-11-30") });
  const pqr = tenant({ _id: "c", tenantId: "t3", commencementDate: d("2026-12-01"), endDate: d("2027-11-30"), status: "ACTIVE" });
  const rows = ent.occupancyRows({
    agreements: [abc, xyz, pqr].map((a) => ({ ...a, officeId: "o", agreementCode: a._id })),
    tenants: [{ _id: "t1", legalName: "ABC Pvt. Ltd." }, { _id: "t2", legalName: "XYZ Solutions" }, { _id: "t3", legalName: "PQR Technologies" }],
    obligations: [{ _id: "x1", agreementId: "b", direction: "RECEIVABLE", gross: 50000, taxAmount: 0, tdsExpected: 0, dueDate: d("2026-02-05"), settlements: [{ cash: 45000, tds: 5000 }], adjustments: [] }],
    transactions: [], ledger: [{ kind: "DEPOSIT", side: "TENANT", entryType: "COLLECTED", amount: 100000, agreementId: "b", date: d("2026-01-01") }],
    today,
  });
  assert.deepEqual(rows.map((r) => [r.tenantName, r.status]), [["PQR Technologies", "ACTIVE"], ["XYZ Solutions", "PREVIOUS"], ["ABC Pvt. Ltd.", "PREVIOUS"]]);
  const x = rows.find((r) => r.tenantName === "XYZ Solutions");
  assert.equal(day(x.to), "2026-11-30");
  assert.deepEqual([x.billed, x.received, x.tdsByTenant, x.deposit.collected], [50000, 45000, 5000, 100000], "money, TDS and deposit stay with the period");
  const svc = src("services/enterprise.service.js");
  const end = svc.slice(svc.indexOf("const endOccupancy"), svc.indexOf("const occupancyRows"));
  assert.doesNotMatch(end, /deleteOne|deleteMany|findOneAndDelete|remove\(/, "ending an occupancy deletes nothing");
  assert.match(end, /isManager\(user\)/, "only authorised users end an occupancy");
  assert.match(svc, /End their occupancy first/, "a different tenant moves in only after the current one is ended");
  assert.match(src("routes/enterprise.routes.js"), /router\.get\("\/occupancy"/);
});

/* --------------------------------------------------- 15. acceptance -- */

test("15 rupees everywhere, configurable rates, role checks and audit on the new actions", () => {
  const routes = src("routes/enterprise.routes.js");
  for (const a of ["ENTERPRISE_NOTICE_RECORDED", "ENTERPRISE_OCCUPANCY_ENDED", "ENTERPRISE_LEDGER_UPDATED", "ENTERPRISE_TAX_RECORD", "ENTERPRISE_ELECTRICITY_BILL", "ENTERPRISE_AGREEMENT_EXPENSE"]) assert.match(routes, new RegExp(a), a);
  assert.match(src("services/enterprise.service.js"), /Only Admin or Manager can mark a TDS \/ GST record verified/);
  assert.match(front("modules/database/dbHelpers.js"), /₹\$\{Number\(v\)\.toLocaleString\("en-IN"/);
});

test("follow-up: separate 'Vacant (not ready)' status; recorded electricity bills replace the estimate", () => {
  assert.ok(E.OPERATIONAL_STATUSES.includes("VACANT") && E.HOLDING_STATUSES.includes("VACANT"));
  assert.match(front("modules/enterprise/enterpriseHelpers.js"), /VACANT: "Vacant \(not ready\)"/);
  const office = { operationalStatus: "VACANT", otherMonthlyExpense: 500, electricity: { applicable: true, monthlyAmount: 1500 }, statusHistory: [{ status: "VACANT", from: d("2026-02-01"), to: d("2026-02-28") }, { status: "OCCUPIED", from: d("2026-03-01") }] };
  const est = F.vacancyCost({ office, ownerAgreement: owner(), today: d("2026-04-01") });
  assert.equal(est.accumulated, 36000);
  const billed = F.vacancyCost({ office, ownerAgreement: owner(), ledger: [{ kind: "ELECTRICITY", billingMonth: d("2026-02-01"), amount: 2100 }], today: d("2026-04-01") });
  assert.equal(billed.lines.electricity, 2100);
  assert.equal(billed.accumulated, 36600);
});

test("follow-up from the live run: status history never goes backwards; occupancy ends only once the tenant has left", () => {
  const office = { operationalStatus: "FIT_OUT", statusHistory: [{ status: "FIT_OUT", from: d("2026-11-30"), to: null }], markModified() {} };
  ent.setOfficeStatus(office, "OCCUPIED", null, { date: d("2026-04-01") });
  assert.deepEqual(office.statusHistory.map((h) => day(h.from)), ["2026-11-30", "2026-11-30"]);
  assert.ok(F.statusPeriods(office, d("2026-12-05")).every((p, i, all) => !i || p.from >= all[i - 1].from));
  assert.match(src("services/enterprise.service.js"), /The tenant hasn't vacated yet/);
});

test("owners and tenants open a page with all their details; the Agreements and Documents pages are gone", () => {
  const app = front("App.jsx");
  assert.match(app, /path="\/enterprise\/owners\/:partyId"/);
  assert.match(app, /path="\/enterprise\/tenants\/:partyId"/);
  assert.match(app, /path="\/enterprise\/agreements" element=\{<Navigate to="\/enterprise\/owners" replace \/>\}/);
  const nav = front("components/workbench/workbenchNavigation.js");
  assert.doesNotMatch(nav, /label: "Agreements", path: "\/enterprise|label: "Documents", path: "\/enterprise/);
  const ws = front("modules/enterprise/EnterpriseWorkspacePage.jsx");
  assert.match(ws, /navigate\(`\/enterprise\/owners\/\$\{o\._id\}`\)/);
  assert.match(ws, /navigate\(`\/enterprise\/tenants\/\$\{t\._id\}`\)/);
  assert.match(src("routes/enterprise.routes.js"), /router\.get\("\/owners\/:id\/detail"/);
  assert.match(src("routes/enterprise.routes.js"), /router\.get\("\/tenants\/:id\/detail"/);
  assert.equal(typeof ent.partyDetail, "function");
});

test("2.2 one building record, many units: units link to the Database Building; edits go to every unit", async () => {
  const Building = require("../src/models/Building");
  const Office = require("../src/models/EnterpriseOffice");
  const DbCounter = require("../src/models/DbCounter");
  assert.equal(Office.schema.path("buildingId").options.ref, "Building");
  const saved = [];
  const store = [{ _id: "6b0000000000000000000001", name: "Aditya Gateway", aliases: ["AG Tower"], address: "MR-10, Indore" }];
  const doc = (b) => ({ ...b, save: async function save() { saved.push(this.name); return this; } });
  const orig = { find: Building.find, findOne: Building.findOne, findById: Building.findById, next: DbCounter.nextCode, proto: Building.prototype.save };
  Building.find = () => ({ select: () => ({ lean: async () => store }) });
  Building.findById = async (id) => doc(store.find((b) => b._id === String(id)));
  Building.findOne = async (q) => (store.find((b) => b._id === String(q._id)) ? doc(store.find((b) => b._id === String(q._id))) : null);
  DbCounter.nextCode = async () => "BLD-0099";
  Building.prototype.save = async function save() { saved.push(`new:${this.name}`); return this; };
  try {
    const user = { companyId: "c1", _id: "u1" };
    // Typing the name of a building on file (any case, or an alias) links that record and takes its address.
    const a = await ent.resolveBuilding({ user, clean: { name: "aditya  GATEWAY", address: "typed elsewhere", unit: "607A" } });
    assert.equal(String(a.buildingId), "6b0000000000000000000001");
    assert.equal(a.name, "Aditya Gateway");
    assert.equal(a.address, "MR-10, Indore");
    assert.equal(a.unit, "607A", "the unit keeps its own number");
    const b = await ent.resolveBuilding({ user, clean: { name: "AG Tower", address: "", unit: "807B" } });
    assert.equal(String(b.buildingId), String(a.buildingId), "607A and 807B share one building record");
    // Choosing the building by id works the same way.
    const c = await ent.resolveBuilding({ user, clean: { buildingId: "6b0000000000000000000001", name: "x", unit: "301C" } });
    assert.equal(c.name, "Aditya Gateway");
    // A new name creates the building record once.
    const d2 = await ent.resolveBuilding({ user, clean: { name: "Gravity Mall", address: "Vijay Nagar, Indore", unit: "402D" } });
    assert.ok(saved.includes("new:Gravity Mall"));
    assert.equal(d2.address, "Vijay Nagar, Indore");
  } finally {
    Object.assign(Building, { find: orig.find, findOne: orig.findOne, findById: orig.findById });
    DbCounter.nextCode = orig.next; Building.prototype.save = orig.proto;
  }
  const routes = src("routes/enterprise.routes.js");
  assert.match(routes, /router\.patch\("\/buildings\/:id"/);
  assert.match(src("server.js"), /linkOfficesToBuildings/);
  assert.match(src("services/database.service.js"), /enterpriseUnits/);
  const ws = front("modules/enterprise/EnterpriseWorkspacePage.jsx");
  assert.match(ws, /Edit building/);
  assert.match(ws, /Add unit/);
});

test("3 landlord area: lease agreements with renewals in the KYC area; file links only for authorised users; changes audited", () => {
  const routes = src("routes/enterprise.routes.js");
  assert.match(routes, /redactFiles\(req\.user, await ent\.ownerKyc/);
  assert.match(routes, /redactFiles\(req\.user, await ent\.partyDetail\(\{ user: req\.user, kind: "owner"/);
  assert.match(routes, /ENTERPRISE_OWNER_UPDATED/);
  assert.match(routes, /ENTERPRISE_OWNER_KYC_VIEWED/);
  assert.match(routes, /ENTERPRISE_DOCUMENT_UPLOADED/);
  assert.match(routes, /ENTERPRISE_DOCUMENT_REVIEWED/);
  assert.ok(require("../src/models/EnterpriseOwner").schema.path("history"), "owner profile changes are kept");
  const svc = src("services/enterprise.service.js");
  assert.match(svc, /leaseAgreements: leases\.map/);
  assert.match(svc, /owner\.history\.push\(\{ \.\.\.by\(user\), changes, before/);
  const ui = front("modules/enterprise/enterpriseForms.jsx");
  assert.match(ui, /Lease agreements · /);
  assert.match(ui, /uploaded version/);
  for (const t of ["LEASE_DEED", "RENEWAL", "SUPPLEMENTARY"]) assert.match(front("modules/enterprise/enterpriseDocUpload.js"), new RegExp(`value: "${t}"`));
  const access = require("../src/services/documentAccess.service");
  assert.ok(access.canDownloadClientDocuments({ role: "ADMIN" }));
  assert.ok(!access.canDownloadClientDocuments({ role: "MANAGER" }), "a manager without the download right sees statuses, not files");
});

test("4.2 escalations already in effect stay as history when the rule changes; 4.3 only managers correct worked-out dates; 4.4 lease papers link the landlord", () => {
  const a = owner({ endDate: d("2030-11-30"), escalationRule: { percent: 5, everyMonths: 12, firstEffectiveDate: d("2026-12-01") } });
  const firstRun = F.mergeEscalations(a, { today: d("2026-06-01") });
  // A year later the rule is changed to 10% every 2 years: Dec 2026 and Dec 2027 have happened and stay at 5%.
  const changed = F.mergeEscalations({ ...a, escalations: firstRun, escalationRule: { percent: 10, everyMonths: 24, firstEffectiveDate: d("2026-12-01") } }, { today: d("2028-01-15") });
  const rows = changed.map((e) => `${day(e.effectiveDate)}:${e.value}`);
  assert.deepEqual(rows, ["2026-12-01:5", "2027-12-01:5", "2028-12-01:10"]);
  assert.equal(F.rentOn({ ...a, escalations: changed }, d("2028-01-15")), 33075, "the rent already paid is not recalculated");
  const start = d("2026-01-01");
  const typed = { commencementDate: start, tenureMonths: 35, endDate: d("2028-12-15"), lockInMonths: 11, lockInEndDate: d("2026-11-30") };
  assert.throws(() => ent.checkDateCorrections({ role: "EXECUTIVE" }, typed), /Only an Admin or Manager/);
  assert.deepEqual(ent.checkDateCorrections({ role: "MANAGER" }, typed), ["expiry date"]);
  assert.deepEqual(ent.checkDateCorrections({ role: "EXECUTIVE" }, { ...typed, endDate: d("2028-11-30") }), [], "worked-out dates need no rights");
  assert.match(src("services/enterprise.service.js"), /if \(a\.side === "OWNER"\) query\.ownerId = a\.enterpriseOwnerId/);
  assert.match(front("modules/enterprise/EnterpriseOfficePage.jsx"), /Mark paid<\/Btn> : null\) },\n        \]\} \/>\n        \{regs\.some/);
  assert.match(front("modules/enterprise/enterpriseForms.jsx"), /const MaintenanceFields/);
});

test("5 electricity: connection cost shown in setup investment; hand-over date from the agreement; full portal check recorded", () => {
  const office = { electricity: { applicable: true, monthlyAmount: 1500 } };
  const t = tenant({ commencementDate: d("2026-04-01"), possessionDate: d("2026-03-20"), electricityHandoverDate: d("2026-03-10") });
  assert.equal(F.monthlyHoldingCost({ office, ownerAgreement: owner(), tenantAgreement: t, date: d("2026-03-12") }).electricity, 0, "the agreement's hand-over date wins");
  assert.equal(F.monthlyHoldingCost({ office, ownerAgreement: owner(), tenantAgreement: t, date: d("2026-03-09") }).electricity, 1500);
  const noPossession = tenant({ commencementDate: d("2026-04-01"), possessionDate: null });
  assert.equal(day(F.electricityHandover(noPossession)), "2026-04-01", "falls back to commencement");
  assert.equal(F.electricityHandover({ ...noPossession, status: "DRAFT" }), null, "a draft agreement hands nothing over");
  const L = require("../src/models/EnterpriseLedgerEntry").schema;
  for (const f of ["portalAmount", "portalOutstanding", "portalBillingPeriod", "portalDueDate", "portalConsumerName"]) assert.ok(L.path(f), f);
  assert.ok(require("../src/models/EnterpriseOffice").schema.path("electricity.portalUrl"));
  assert.ok(require("../src/models/EnterpriseAgreement").schema.path("electricityHandoverDate"));
  const page = front("modules/enterprise/EnterpriseOfficePage.jsx");
  assert.match(page, /Total setup investment/);
  assert.match(front("modules/enterprise/enterpriseForms.jsx"), /const PortalCheckDialog/);
  assert.match(fs.readFileSync(path.join(__dirname, "..", "..", "docs", "IVRS_ELECTRICITY_FEASIBILITY.md"), "utf8"), /outstanding amount/);
});

test("6.2 TDS by quarter: ₹50,000 rent, 10% TDS = ₹5,000, net ₹45,000; deducted vs expected; certificate status per quarter", () => {
  const ob = (start, paidCash, paidTds) => ({ direction: "RECEIVABLE", periodStart: d(start), dueDate: d(start), gross: 50000, tdsExpected: 5000, paidCash, paidTds });
  const rows = F.tdsQuarters([ob("2026-04-01", 45000, 5000), ob("2026-05-01", 45000, 5000), ob("2026-06-01", 50000, 0), ob("2026-07-01", 0, 0)], [
    { kind: "TAX", taxType: "TDS", side: "TENANT", financialYear: "2026-27", period: "Q1", taxStatus: "CERTIFICATE_RECEIVED", attachments: [{ url: "x" }] },
  ]);
  const q1 = rows.find((r) => r.quarter === "Q1");
  assert.deepEqual([q1.gross, q1.tdsExpected, q1.netReceivable, q1.tdsDeducted, q1.netCash, q1.tdsDifference], [150000, 15000, 135000, 10000, 140000, 5000], "June's TDS was not deducted - flagged short");
  assert.equal(q1.certificateStatus, "CERTIFICATE_RECEIVED");
  assert.equal(q1.certificates, 1);
  assert.equal(rows.find((r) => r.quarter === "Q2").certificateStatus, "NONE");
  assert.deepEqual([F.quarterOf(d("2026-04-30")), F.quarterOf(d("2026-10-01")), F.quarterOf(d("2027-03-31"))], ["Q1", "Q3", "Q4"]);
  assert.match(front("modules/enterprise/enterpriseForms.jsx"), /role: "ESCALATION", name: tenant\.escalationName/);
  assert.match(front("modules/enterprise/enterpriseForms.jsx"), /\{ role: "ESCALATION", name: "", designation: "", phone: "", email: "" \}/);
  assert.match(front("modules/enterprise/EnterprisePartyPage.jsx"), /TDS deducted by this tenant/);
});

/* ---- Section 7: landlord-side TDS and GST on both sides ---- */
test("7.1 landlord TDS: 30,000 lease, 10% -> 3,000 TDS, 27,000 net; monthly challans counted", () => {
  const ob = (m, paid) => ({ direction: "PAYABLE", periodStart: new Date(`2026-${m}-01T00:00:00Z`), dueDate: new Date(`2026-${m}-05T00:00:00Z`), gross: 30000, tdsExpected: 3000, paidTds: paid ? 3000 : 0, paidCash: paid ? 27000 : 0, taxAmount: 0 });
  const recs = [
    { kind: "TAX", taxType: "TDS", side: "OWNER", financialYear: "2026-27", period: "2026-07", taxStatus: "DEPOSITED", attachments: [{ url: "x" }] },
    { kind: "TAX", taxType: "TDS", side: "OWNER", financialYear: "2026-27", period: "2026-08", taxStatus: "PENDING" },
    { kind: "TAX", taxType: "TDS", side: "TENANT", financialYear: "2026-27", period: "2026-07", taxStatus: "DEPOSITED" },
  ];
  const [q] = F.tdsQuarters([ob("07", true), ob("08", true), ob("09", false)], recs);
  assert.equal(q.side, "OWNER"); assert.equal(q.quarter, "Q2");
  assert.equal(q.gross, 90000); assert.equal(q.tdsExpected, 9000); assert.equal(q.netReceivable, 81000);
  assert.equal(q.tdsDeducted, 6000); assert.equal(q.netCash, 54000);
  assert.equal(q.records, 2); assert.equal(q.monthsDeposited, 1); assert.equal(q.certificateStatus, "DEPOSITED");
  assert.equal(F.periodInQuarter("2027-02", "2026-27", "Q4"), true);
  assert.equal(F.periodInQuarter("2026-02", "2026-27", "Q4"), false);
});

test("7.2 GST by month on both sides, with collected / paid / part / pending status", () => {
  const past = (m) => new Date(`2026-${m}-01T00:00:00Z`);
  const obs = [
    { direction: "RECEIVABLE", periodStart: past("08"), dueDate: past("08"), gross: 50000, taxAmount: 9000, paidCash: 54000, paidTds: 5000, adjusted: 0 },
    { direction: "RECEIVABLE", periodStart: past("09"), dueDate: past("09"), gross: 50000, taxAmount: 9000, paidCash: 29500, paidTds: 0, adjusted: 0 },
    { direction: "PAYABLE", periodStart: past("08"), dueDate: past("08"), gross: 30000, taxAmount: 5400, paidCash: 0, paidTds: 0, adjusted: 0 },
    { direction: "PAYABLE", periodStart: past("08"), dueDate: past("08"), gross: 30000, taxAmount: 0, paidCash: 30000 },
  ];
  const rows = F.gstMonths(obs, [{ kind: "TAX", taxType: "GST", side: "TENANT", financialYear: "2026-27", period: "2026-08", taxStatus: "FILED", attachments: [{}, {}] }]);
  const get = (s, m) => rows.find((r) => r.side === s && r.month === m);
  const aug = get("TENANT", "2026-08");
  assert.deepEqual([aug.taxable, aug.gst, aug.total, aug.status, aug.recordStatus, aug.files], [50000, 9000, 59000, "COLLECTED", "FILED", 2]);
  assert.equal(get("TENANT", "2026-09").status, "PART"); assert.equal(get("TENANT", "2026-09").gstSettled, 4500);
  const own = get("OWNER", "2026-08");
  assert.deepEqual([own.taxable, own.gst, own.total, own.status, own.recordStatus], [30000, 5400, 35400, "PENDING", "NONE"]);
  assert.equal(rows.length, 3, "a bill without GST adds no GST row");
});

test("7 GST and TDS never hardcoded: rates come from the agreement only", () => {
  const src = fs.readFileSync(path.join(__dirname, "../src/services/enterpriseFinance.service.js"), "utf8");
  assert.doesNotMatch(src, /(gst|tds)(Rate|Percent)\s*[:=]\s*\d/i);
});

/* ---- Section 8 re-check: holding cost per status period, current vacancy, liability vs income ---- */
test("8.2 each status period is costed on its own dates and lease terms; the current vacancy is shown apart", () => {
  const office = { operationalStatus: "READY_VACANT", otherMonthlyExpense: 500, electricity: { applicable: true, monthlyAmount: 1500 }, statusHistory: [
    { status: "FIT_OUT", from: d("2026-01-01"), to: d("2026-01-31") },
    { status: "OCCUPIED", from: d("2026-02-01"), to: d("2026-02-28") },
    { status: "VACANT", from: d("2026-03-01"), to: d("2026-03-31") },
    { status: "READY_VACANT", from: d("2026-04-01") },
  ] };
  const free = owner({ rentFreePeriods: [{ startDate: d("2026-01-01"), endDate: d("2026-01-31") }] });
  const v = F.vacancyCost({ office, ownerAgreement: free, today: d("2026-04-30") });
  assert.deepEqual(v.byStatus.map((r) => [r.status, r.days, r.rentFreeDays, r.rent, r.total]), [
    ["FIT_OUT", 31, 31, 0, 6000],
    ["VACANT", 31, 0, 30000, 36000],
    ["READY_VACANT", 30, 0, 30000, 36000],
  ], "rent-free fit-out costs no rent; the occupied month is not vacancy");
  assert.equal(v.accumulated, 78000);
  assert.deepEqual([v.current.days, v.current.accumulated, day(v.current.since)], [61, 72000, "2026-03-01"], "current stretch starts after the last tenant left");
  const ds = src("services/enterprise.service.js");
  assert.match(ds, /rentOnEmptyOffices/);
  assert.match(front("modules/enterprise/EnterpriseDashboard.jsx"), /Rent liability vs rental income/);
});

/* ---- Section 9: fit-out budget by head, approval, variance, bills, total setup investment ---- */
test("9 fit-out: budget by head with variance, bills counted, connection never counted twice", () => {
  const office = { electricityConnection: "NO", electricityConnectionCost: 25000, fitOutBudget: null,
    fitOutBudgetLines: [{ category: "INTERIORS", amount: 200000 }, { category: "FURNITURE", amount: 100000 }, { category: "CIVIL", amount: 50000 }],
    fitOutBudgetApproval: { byName: "Asha", at: d("2026-03-01") } };
  const exp = [
    { kind: "EXPENSE", category: "INTERIORS", amount: 210000, amountPaid: 210000, attachments: [{ url: "a" }] },
    { kind: "EXPENSE", category: "FURNITURE", amount: 90000, amountPaid: 0, attachments: [] },
    { kind: "EXPENSE", category: "ELECTRICAL", amount: 30000, amountPaid: 30000, attachments: [{ url: "b" }] },
  ];
  const f = F.fitOutSummary(office, exp);
  assert.equal(f.budget, 350000, "no total given: the heads add up to the budget");
  assert.equal(f.actual, 330000);
  assert.equal(f.electricityConnection, 25000);
  assert.equal(f.totalInvestment, 355000);
  assert.equal(f.totalVariance, -5000);
  assert.equal(f.withoutBill, 1);
  assert.equal(f.approval.byName, "Asha");
  const row = (c) => f.categories.find((r) => r.category === c);
  assert.deepEqual([row("INTERIORS").variance, row("FURNITURE").variance, row("CIVIL").actual, row("ELECTRICAL").budget, row("ELECTRICITY_CONNECTION").actual], [-10000, 10000, 0, null, 25000]);
  // The connection bill entered as an expense replaces the office's cost field - not added again.
  const both = F.fitOutSummary(office, [...exp, { kind: "EXPENSE", category: "ELECTRICITY_CONNECTION", amount: 25000, attachments: [] }]);
  assert.equal(both.totalInvestment, 355000);
  assert.equal(both.electricityConnection, 25000);
  const st = F.officeStatement({ office, ledger: [{ kind: "EXPENSE", category: "ELECTRICITY_CONNECTION", amount: 25000, date: d("2026-03-01") }], today: d("2026-04-01") });
  assert.equal(st.investment.total, 25000);
  const svc = src("services/enterprise.service.js");
  assert.match(svc, /Only Admin or Manager can approve or change the fit-out budget/);
  assert.match(svc, /setupInvestment: s\.fitOut\.totalInvestment/);
  assert.match(front("modules/enterprise/EnterpriseDashboard.jsx"), /Total setup investment/);
});

/* ---- Section 10 re-check: any month / FY quarter filter; dashboard groups kept apart ---- */
test("10.4 filters: a chosen month, a chosen FY quarter, a financial year, custom dates", () => {
  const today = d("2026-12-04");
  const r = (q) => { const x = ent.periodRange(q, today); return [day(x.from), day(x.to)]; };
  assert.deepEqual(r({ period: "MONTH", month: "2026-02" }), ["2026-02-01", "2026-02-28"]);
  assert.deepEqual(r({ period: "MONTH" }), ["2026-12-01", "2026-12-31"]);
  assert.deepEqual(r({ period: "QUARTER", financialYear: "2026-27", quarter: "Q1" }), ["2026-04-01", "2026-06-30"]);
  assert.deepEqual(r({ period: "QUARTER", financialYear: "2026-27", quarter: "Q4" }), ["2027-01-01", "2027-03-31"]);
  assert.deepEqual(r({ period: "QUARTER" }), ["2026-10-01", "2026-12-31"]);
  assert.deepEqual(r({ period: "FY", financialYear: "2025-26" }), ["2025-04-01", "2026-03-31"]);
  assert.deepEqual(r({ period: "CUSTOM", from: "2026-05-10", to: "2026-06-15" }), ["2026-05-10", "2026-06-15"]);
  assert.throws(() => ent.periodRange({ period: "QUARTER", quarter: "Q5" }, today));
  const dash = front("modules/enterprise/EnterpriseDashboard.jsx");
  for (const g of ["Rental revenue", "Operating expenses", "Tax liabilities and credits", "Cash", "Security deposits", "Capital investment", "Contribution and profit / loss"]) assert.ok(dash.includes(`title="${g}"`), g);
});

/* ---- Section 11 re-check: co-working notice gets months, given-by, document, and the responsible employee ---- */
test("11 co-working notice: months or days, document, given by; the recording employee is alerted with management", () => {
  const { startedNotices } = require("../src/services/coworkingNotice.service");
  const id = "5f8d0d55b54764421b7156c3";
  const cabins = [
    { code: "C1", label: "Cabin 1", client: { id: "c1", name: "Acme" }, contract: { notice: { activationDate: "2026-12-01", durationMonths: 1, expectedVacatingDate: "2026-12-31", status: "ACTIVE", recordedById: id } } },
    { code: "C2", label: "Cabin 2", client: { id: "c1", name: "Acme" }, contract: { notice: { activationDate: "2026-12-01", durationMonths: 1, expectedVacatingDate: "2026-12-31", status: "ACTIVE", recordedById: id } } },
  ];
  const [n] = startedNotices(cabins, d("2026-12-01"));
  assert.deepEqual([n.cabins, n.responsible, n.expectedVacatingDate], [["Cabin 1", "Cabin 2"], [id], "2026-12-31"]);
  assert.equal(require("node:path") && front("modules/coworking/booking/boardStore.js").includes("durationMonths: months"), true);
  const panel = front("modules/coworking/booking/components/CabinDetailPanel.jsx");
  assert.match(panel, /Notice document \(letter \/ email\)/);
  assert.match(panel, /Notice given by/);
  assert.match(panel, /<option value="MONTHS">months<\/option>/);
  assert.match(src("services/coworkingNotice.service.js"), /sentTo: to/);
});

/* ---- Section 12 re-check: TDS/GST per period; co-working keeps the whole agreement of each stay ---- */
test("12 history: TDS/GST records stay with their period; co-working stays keep the full agreement and open the former client", () => {
  const rows = ent.occupancyRows({
    agreements: [tenant({ _id: "b", tenantId: "t2", commencementDate: d("2026-01-01"), endDate: d("2026-12-31"), status: "TERMINATED", notice: { status: "COMPLETED", activationDate: d("2026-11-01"), expectedVacatingDate: d("2026-11-30"), documentId: "doc1" } })].map((a) => ({ ...a, officeId: "o" })),
    tenants: [{ _id: "t2", legalName: "XYZ Solutions" }], obligations: [], transactions: [],
    ledger: [{ kind: "TAX", taxType: "TDS", side: "TENANT", agreementId: "b" }, { kind: "TAX", taxType: "GST", side: "TENANT", agreementId: "b" }, { kind: "TAX", agreementId: "other" }],
    today: d("2026-12-15"),
  });
  assert.equal(rows[0].taxRecords, 2);
  assert.equal(rows[0].noticeDocument, true);
  const board = front("modules/coworking/booking/boardStore.js");
  assert.match(board, /contract: JSON\.parse\(JSON\.stringify\(cabin\.contract\)\)/, "the whole agreement is copied, not shared with the next client");
  assert.match(board, /archiveClient\(item, action\.reason\)/);
  assert.match(front("modules/coworking/booking/components/CabinDetailPanel.jsx"), /onOpenFormerClient\?\.\(/);
  assert.match(front("modules/coworking/clients/components/ClientProfile.jsx"), /Stay details/);
  assert.match(front("modules/enterprise/EnterpriseOfficePage.jsx"), /to=\{`\/enterprise\/tenants\/\$\{r\.tenantId\}`\}/);
});

/* ---- Section 13: linked records - renewals as their own linked agreement, the operator on every agreement ---- */
test("13 renewal: a new agreement linked to the old, terms carried, rent as at the end, deposit follows the chain", () => {
  const old = owner({ _id: "old1", agreementCode: "MLA-0001", enterpriseOwnerId: "o1", commencementDate: d("2025-12-01"), endDate: d("2028-11-30"), tenureMonths: 36, lockInMonths: 12, baseRent: 30000, escalationRule: { percent: 5, everyMonths: 12, firstEffectiveDate: d("2026-12-01") }, depositRequired: 90000, tdsPercent: 10, taxConfirmed: true, taxApprovalRef: "CA-1" });
  const body = ent.renewalBody(old, { tenureMonths: 24 });
  assert.equal(day(body.commencementDate), "2028-12-01");
  assert.equal(body.baseRent, F.rentOn(old, d("2028-11-30")));
  assert.equal(body.tenureMonths, 24);
  assert.deepEqual([body.depositRequired, body.tdsPercent, body.taxApprovalRef, body.enterpriseOwnerId, body.status], [90000, 10, "CA-1", "o1", "DRAFT"]);
  assert.equal(day(body.escalationRule.firstEffectiveDate), "2029-12-01", "escalation restarts from the renewal's own start");
  const clean = ent.sanitizeAgreement({ ...body }, { side: "OWNER" });
  const derived = ent.deriveAgreement(clean, {});
  assert.equal(day(derived.endDate), "2030-11-30");
  assert.throws(() => ent.renewalBody({ ...old, endDate: null }, {}), /start date/);
  // The deposit paid under the first agreement is still held once the renewal takes over.
  const chain = ent.renewalChain([{ _id: "a1" }, { _id: "a2", renewalOfAgreementId: "a1" }, { _id: "a3", renewalOfAgreementId: "a2" }], { _id: "a3", renewalOfAgreementId: "a2" });
  assert.deepEqual(chain, ["a3", "a2", "a1"]);
  const dep = F.depositLedger([{ side: "OWNER", entryType: "PAID", amount: 90000, agreementId: "a1", date: d("2025-12-01") }], "OWNER", 90000, chain);
  assert.equal(dep.outstanding, 90000);
});

test("13 data relationships: operator on agreements, renewal links, linked-records summary, audited routes", () => {
  const model = src("models/EnterpriseAgreement.js");
  assert.match(model, /renewalOfAgreementId: \{ type: mongoose\.Schema\.Types\.ObjectId, ref: "EnterpriseAgreement"/);
  assert.match(model, /renewedByAgreementId/);
  assert.match(model, /operator: \{/);
  const svc = src("services/enterprise.service.js");
  assert.match(svc, /operator: await getOperator\(user\.companyId\)/, "operator copied onto each agreement");
  assert.match(svc, /await switchDueRenewals\(\{ companyId: cid, today \}\)/, "renewals take over on their start date");
  for (const k of ["building", "landlord", "ownerAgreements", "tenantAgreements", "renewals", "notices", "transactions", "deposits", "electricityBills", "fitOutExpenses", "registrationExpenses", "taxRecords", "documents"]) assert.ok(svc.includes(`${k}:`), k);
  assert.match(svc, /Only Admin or Manager can change the operator details/);
  const routes = src("routes/enterprise.routes.js");
  assert.match(routes, /ENTERPRISE_AGREEMENT_RENEWED/);
  assert.match(routes, /ENTERPRISE_OPERATOR_UPDATED/);
  assert.match(front("modules/enterprise/EnterpriseOfficePage.jsx"), /title="Linked records"/);
});

/* ---- Section 14, priority 4: agreement / lock-in / expiry alerts; a renewed agreement raises no false expiry ---- */
test("14 P4 alerts: expiry, lock-in, escalation and notice-deadline fire; none for an agreement already renewed", () => {
  const today = d("2026-12-04");
  const a = tenant({ _id: "t1", commencementDate: d("2024-03-01"), endDate: d("2027-02-28"), lockInEndDate: d("2027-01-31"), noticePeriodMonths: 2, escalations: [{ effectiveDate: d("2027-01-01"), percent: 5 }] });
  const types = (agr) => F.officeAlerts({ office: { _id: "o", name: "607A", operationalStatus: "OCCUPIED" }, tenantAgreement: agr, today }).map((x) => x.type);
  const live = types(a);
  for (const k of ["LEASE_EXPIRY", "LOCK_IN_END", "ESCALATION", "NOTICE_DEADLINE", "UPCOMING_VACANCY"]) assert.ok(live.includes(k), k);
  const renewed = types({ ...a, renewedByAgreementId: "t2" });
  for (const k of ["LEASE_EXPIRY", "NOTICE_DEADLINE", "UPCOMING_VACANCY"]) assert.ok(!renewed.includes(k), `no ${k} once renewed`);
  assert.ok(renewed.includes("ESCALATION") && renewed.includes("LOCK_IN_END"), "rent and lock-in dates still apply until the renewal starts");
  // Alert windows are settings, not fixed numbers.
  assert.match(src("constants/enterprise.constants.js"), /ENTERPRISE_EXPIRY_ALERT_DAYS/);
  assert.match(src("constants/enterprise.constants.js"), /ENTERPRISE_LOCKIN_ALERT_DAYS/);
});

/* ---- Section 15: sample landlord + tenant agreements, end to end, and the dashboard reconciles with the records ---- */
test("15 sample agreements: schedule → payments → statement → portfolio, reconciled with transactions", () => {
  const today = d("2026-12-04");
  const may = { from: d("2026-05-01"), to: d("2026-05-31") };
  const tax = { gstPercent: 18, tdsPercent: 10, taxConfirmed: true, taxApprovalRef: "CA-2026-01" };
  let n = 0;
  const rows = (a, officeId, direction) => F.buildSchedule(a, { today }).map((r) => ({ ...r, _id: `ob${n += 1}`, officeId, agreementId: a._id, direction, settlements: [], adjustments: [] }));
  // Office A, let: landlord ₹30,000 + ₹4,000 maintenance; tenant ₹50,000; GST 18%, TDS 10% both sides; ₹1,000 other costs a month.
  const ownA = owner({ _id: "oa", ...tax });
  const tenA = tenant({ _id: "ta", endDate: d("2027-03-31"), ...tax });
  const officeA = { _id: "A", createdAt: d("2025-12-01"), otherMonthlyExpense: 1000, operationalStatus: "OCCUPIED" };
  const obA = [...rows(ownA, "A", "PAYABLE"), ...rows(tenA, "A", "RECEIVABLE")];
  const pick = (dir, type) => obA.find((o) => o.direction === dir && o.chargeType === type && day(o.periodStart) === "2026-05-01");
  const tMay = pick("RECEIVABLE", "RENT"); const oRent = pick("PAYABLE", "RENT"); const oMaint = pick("PAYABLE", "MAINTENANCE");
  assert.deepEqual([tMay.gross, tMay.taxAmount, tMay.tdsExpected], [50000, 9000, 5000]);
  assert.deepEqual([oRent.gross, oRent.taxAmount, oRent.tdsExpected, oMaint.gross], [30000, 5400, 3000, 4000]);
  // Tenant pays ₹59,000 due less ₹5,000 TDS = ₹54,000 cash; we pay the landlord ₹35,400 + ₹4,720 less ₹3,400 TDS = ₹36,720.
  tMay.settlements.push({ cash: 54000, tds: 5000, transactionId: "tx1" });
  oRent.settlements.push({ cash: 32400, tds: 3000, transactionId: "tx2" });
  oMaint.settlements.push({ cash: 4320, tds: 400, transactionId: "tx2" });
  const txA = [
    { _id: "tx1", officeId: "A", direction: "RECEIVABLE", date: d("2026-05-06"), amount: 54000, tdsAmount: 5000, allocations: [{ obligationId: tMay._id, cash: 54000, tds: 5000 }] },
    { _id: "tx2", officeId: "A", direction: "PAYABLE", date: d("2026-05-05"), amount: 36720, tdsAmount: 3400, allocations: [{ obligationId: oRent._id, cash: 32400, tds: 3000 }, { obligationId: oMaint._id, cash: 4320, tds: 400 }] },
  ];
  const ledA = [{ kind: "DEPOSIT", side: "TENANT", entryType: "COLLECTED", amount: 100000, agreementId: "ta", date: d("2026-05-02"), officeId: "A" }];
  // Office B, vacant: landlord ₹30,000 + ₹4,000, electricity bill ₹1,500, ₹500 other costs.
  const ownB = owner({ _id: "ob" });
  const officeB = { _id: "B", createdAt: d("2025-12-01"), otherMonthlyExpense: 500, operationalStatus: "READY_VACANT", electricity: { applicable: true, monthlyAmount: 1500 } };
  const obB = rows(ownB, "B", "PAYABLE");
  const ledB = [{ kind: "ELECTRICITY", billingMonth: d("2026-05-01"), date: d("2026-05-10"), amount: 1500, officeId: "B" }];

  const view = (list) => list.map((o) => F.obligationView(o, today));
  const stA = F.officeStatement({ office: officeA, ownerAgreement: ownA, tenantAgreement: tenA, obligations: view(obA), transactions: txA, ledger: ledA, ...may, today });
  const stB = F.officeStatement({ office: officeB, ownerAgreement: ownB, obligations: view(obB), transactions: [], ledger: ledB, ...may, today });
  assert.equal(stA.revenue.total, 50000);
  assert.equal(stA.expenses.total, 35000);
  assert.equal(stA.contribution, 15000, "₹50,000 − ₹30,000 − ₹4,000 − ₹1,000 = ₹15,000 (10.3)");
  assert.equal(stB.contribution, -36000, "vacant office = minus its holding cost ₹36,000 (8.1, 10.3)");
  assert.deepEqual([stA.tax.gstCollected, stA.tax.gstPaid, stA.tax.tdsByTenantsRecorded, stA.tax.tdsWeDeductRecorded], [9000, 6120, 5000, 3400], "tax kept apart");
  assert.equal(stA.deposits.collectedFromTenant, 100000);
  assert.equal(stA.revenue.total, 50000, "the deposit is not revenue");

  const portfolio = F.addStatements([stA, stB]);
  assert.equal(portfolio.contribution, -21000);
  const rec = F.reconcile({ statement: portfolio, officeStatements: [stA, stB], obligations: [...obA, ...obB], transactions: txA, ledger: [...ledA, ...ledB], ...may });
  assert.ok(rec.ok, JSON.stringify(rec.checks.filter((c) => !c.ok)));
  assert.equal(rec.checks.find((c) => c.label === "Cash received").source, 54000);
  assert.equal(rec.unallocatedCash, 0);

  // A payment recorded on one side only is caught.
  const broken = F.reconcile({ statement: portfolio, obligations: [...obA, ...obB], transactions: [...txA, { _id: "tx3", direction: "RECEIVABLE", date: d("2026-05-20"), amount: 1000, allocations: [{ obligationId: tMay._id, cash: 1000 }] }], ledger: [...ledA, ...ledB], ...may });
  assert.equal(broken.ok, false);
  assert.ok(broken.checks.find((c) => c.label.startsWith("Cash allocated")).ok === false);
  assert.ok(broken.checks.find((c) => c.label === "Cash received").ok === false);
});

test("15 acceptance: rupees, no hard deletes of enterprise records, shared notice helpers, reconciliation shown", () => {
  assert.match(front("modules/database/dbHelpers.js"), /₹\$\{Number\(v\)\.toLocaleString\("en-IN"/);
  assert.match(front("utils/format.js"), /currency: "INR"/);
  assert.doesNotMatch(src("routes/enterprise.routes.js"), /router\.delete\(/, "no delete route for enterprise records");
  for (const f of ["modules/enterprise/enterpriseForms.jsx", "modules/coworking/booking/components/CabinDetailPanel.jsx", "modules/coworking/booking/boardStore.js"]) assert.match(front(f), /utils\/noticePeriod/, f);
  assert.match(src("services/enterprise.service.js"), /reconciliation: F\.reconcile\(/);
  assert.match(front("modules/enterprise/EnterpriseWorkspacePage.jsx"), /Reconciliation · /);
});
