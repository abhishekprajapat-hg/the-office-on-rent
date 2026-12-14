// Reports, Finance, Leaderboard and My Team figures counted on the server (14 Dec 2026):
// right past 5,000 leads, deals dated by their closing date, revenue = brokerage received.
// Uses a throwaway MongoDB; without a reachable one these tests are skipped.
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const TEST_MONGO_URI = process.env.TEST_MONGO_URI || "mongodb://127.0.0.1:27027/crm_lead_figures_test?replicaSet=rs0&directConnection=true";

const Lead = require("../src/models/Lead");
const User = require("../src/models/User");
const leadController = require("../src/controllers/lead.controller");
const userController = require("../src/controllers/user.controller");
const { closedOn, closedBetween } = require("../src/utils/leadClosing");
const { parseReportRanges } = require("../src/services/leadReport.service");

test("a deal sits on its closing date; the last edit counts only when none was recorded", () => {
  const edited = new Date("2026-12-10T00:00:00Z");
  assert.equal(closedOn({ brokerageClosedAt: "2026-11-02T00:00:00Z", updatedAt: edited }).toISOString(), "2026-11-02T00:00:00.000Z");
  assert.equal(closedOn({ updatedAt: edited }).getTime(), edited.getTime());
  assert.equal(closedOn({}), null);
  assert.deepEqual(closedBetween(), { status: "CLOSED" });
});

test("a wrong report date is refused", () => {
  assert.throws(() => parseReportRanges({ from: "yesterday-ish" }), (e) => e.statusCode === 400);
  assert.throws(() => parseReportRanges({ from: "2026-12-31", to: "2026-12-01" }), (e) => e.statusCode === 400);
  assert.equal(parseReportRanges({ from: "2026-12-01" }).previous, null);
});

let reachable = true;
const companyId = new mongoose.Types.ObjectId();
const otherCompany = new mongoose.Types.ObjectId();
const ids = { admin: new mongoose.Types.ObjectId(), a: new mongoose.Types.ObjectId(), b: new mongoose.Types.ObjectId(), partner: new mongoose.Types.ObjectId() };
const BULK = 5200;
const now = new Date();
const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 10);
const thisMonth = new Date(Math.min(now.getTime(), monthStart.getTime() + 3600 * 1000));

const call = async (handler, user, query = {}) => {
  const res = { code: 200, status(c) { this.code = c; return this; }, json(body) { this.body = body; return this; } };
  await handler({ user, query, params: {}, body: {} }, res);
  return res;
};
const lead = (over = {}) => ({
  companyId, name: "L", phone: String(9000000000 + Math.floor(Math.random() * 999999999)), status: "NEW", source: "MANUAL",
  assignedTo: ids.a, createdBy: ids.admin, createdAt: thisMonth, updatedAt: thisMonth, assignmentHistory: [], relatedInventoryIds: [], ...over,
});

test.before(async () => {
  try {
    await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 2000 });
  } catch (_error) {
    reachable = false;
    return;
  }
  assert.match(mongoose.connection.name, /test/, "never run against a real database");
  await mongoose.connection.db.dropDatabase();
  await User.collection.insertMany([
    { _id: ids.admin, companyId, name: "Admin", email: "ad@t.test", role: "ADMIN", isActive: true },
    { _id: ids.a, companyId, name: "Asha", email: "a@t.test", role: "EXECUTIVE", roleType: "COMMERCIAL", isActive: true },
    { _id: ids.b, companyId, name: "Bharat", email: "b@t.test", role: "EXECUTIVE", roleType: "COMMERCIAL", isActive: true },
    { _id: ids.partner, companyId, name: "Partner", email: "p@t.test", role: "CHANNEL_PARTNER", isActive: true },
  ]);
  await Lead.collection.insertMany(Array.from({ length: BULK }, (_, i) => lead({ name: `Bulk ${i}`, source: i % 2 ? "META" : "WEBSITE" })));
  await Lead.collection.insertMany([
    // Closed this month on a lead from last month: this month's deal, last month's lead.
    lead({ status: "CLOSED", assignedTo: ids.b, createdAt: lastMonth, brokerageClosedAt: thisMonth, brokerageReceived: 80000 }),
    // Closed last month and edited this month: it must stay last month's.
    lead({ status: "CLOSED", assignedTo: ids.b, createdAt: lastMonth, brokerageClosedAt: lastMonth, updatedAt: thisMonth, brokerageReceived: 50000 }),
    // Closed this month, brokerage not entered yet.
    lead({ status: "CLOSED", assignedTo: ids.b, createdAt: thisMonth, brokerageClosedAt: thisMonth, brokerageReceived: null }),
    lead({ status: "LOST", createdAt: lastMonth, updatedAt: thisMonth }),
    lead({ status: "SITE_VISIT", createdBy: ids.partner, assignmentHistory: [{ action: "MANUAL_TRANSFER", createdAt: thisMonth }] }),
    lead({ status: "CONTACTED", createdAt: lastMonth, updatedAt: lastMonth, assignmentHistory: [{ action: "MANUAL_TRANSFER", createdAt: lastMonth }] }),
    // A payment waiting since long ago, on a lead nobody has touched.
    lead({ status: "REQUESTED", createdAt: new Date("2025-01-05"), updatedAt: new Date("2025-01-05"), dealPayment: { mode: "UPI", approvalStatus: "PENDING" } }),
    { ...lead({ status: "CLOSED", brokerageClosedAt: thisMonth, brokerageReceived: 999999 }), companyId: otherCompany },
  ]);
});
test.after(async () => {
  if (mongoose.connection.readyState === 1) { await mongoose.connection.db.dropDatabase(); await mongoose.disconnect(); }
});

const admin = { _id: ids.admin, companyId, role: "ADMIN" };
const reportQuery = {
  from: monthStart.toISOString(), to: now.toISOString(),
  previousFrom: new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString(), previousTo: new Date(monthStart.getTime() - 1).toISOString(),
  tzOffsetMinutes: String(now.getTimezoneOffset()),
};

test("reports count every lead past 5,000, with deals on their closing date", async (t) => {
  if (!reachable) return t.skip("no test MongoDB");
  const res = await call(leadController.getLeadReportSummary, admin, reportQuery);
  assert.equal(res.code, 200, JSON.stringify(res.body));
  const { report } = res.body;
  assert.equal(report.current.received, BULK + 2);
  assert.equal(report.current.closed, 2);
  assert.equal(report.current.revenue, 80000, "brokerage received only; the other company never leaks in");
  assert.equal(report.current.closedWithoutBrokerage, 1);
  assert.equal(report.current.visits, 1);
  assert.equal(report.previous.received, 4);
  assert.equal(report.previous.closed, 1);
  assert.equal(report.previous.revenue, 50000, "editing an old deal does not move it into this month");
  assert.equal(report.transferred, 1);
  assert.deepEqual(report.lost, [{ status: "LOST", count: 1 }]);
  assert.equal(report.people[0].name, "Bharat");
  assert.equal(report.people[0].closed, 2);
  assert.equal(report.people.find((p) => p.name === "Asha").leads, BULK + 1);
  assert.equal(report.sources.reduce((sum, row) => sum + row.count, 0), report.current.received);
  assert.equal(report.monthly.length, 6);
  assert.deepEqual([report.monthly[5].received, report.monthly[5].closed, report.monthly[4].received, report.monthly[4].closed], [BULK + 2, 2, 4, 1]);
});

test("an executive's report covers only their own leads", async (t) => {
  if (!reachable) return t.skip("no test MongoDB");
  const res = await call(leadController.getLeadReportSummary, { _id: ids.b, companyId, role: "EXECUTIVE", roleType: "COMMERCIAL" }, reportQuery);
  assert.equal(res.body.report.current.received, 1);
  assert.equal(res.body.report.current.closed, 2);
  assert.deepEqual(res.body.report.people.map((p) => p.name), ["Bharat"]);
});

test("the Finance list holds only the leads with money on them, and every waiting payment", async (t) => {
  if (!reachable) return t.skip("no test MongoDB");
  const since = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}-01`;
  const res = await call(leadController.getAllLeads, admin, { financeSince: since, limit: "200" });
  assert.equal(res.code, 200, JSON.stringify(res.body));
  assert.equal(res.body.pagination.totalCount, 4, "three deals closed plus the old payment still waiting");
  assert.equal((await call(leadController.getAllLeads, admin, { financeSince: "soon" })).code, 400);
});

test("several statuses, and the calendar's own list, filter on the server", async (t) => {
  if (!reachable) return t.skip("no test MongoDB");
  const two = await call(leadController.getAllLeads, admin, { statuses: "SITE_VISIT,CONTACTED" });
  assert.equal(two.body.pagination.totalCount, 2);
  assert.equal((await call(leadController.getAllLeads, admin, { statuses: "SITE_VISIT,NOPE" })).code, 400);
  const calendar = await call(leadController.getAllLeads, admin, { schedulable: "1" });
  assert.equal(calendar.body.pagination.totalCount, BULK + 3, "closed and lost leads carry no follow-up");
});

test("My Team counts by assignee and, on request, by who added the lead", async (t) => {
  if (!reachable) return t.skip("no test MongoDB");
  const plain = await call(leadController.getLeadTeamSummary, admin, {});
  assert.equal(plain.body.creators, undefined);
  assert.equal(plain.body.totalLeads, BULK + 7);
  const full = await call(leadController.getLeadTeamSummary, admin, { creators: "1" });
  assert.equal(full.body.creators.find((row) => row.userId === String(ids.partner)).total, 1);
  assert.equal(full.body.members.find((row) => row.userId === String(ids.b)).total, 3);
});

test("the leaderboard counts a deal in the window it closed in", async (t) => {
  if (!reachable) return t.skip("no test MongoDB");
  const days = Math.max(1, Math.ceil((now - monthStart) / 86400000));
  const handler = userController.getRoleLeaderboard;
  assert.equal(typeof handler, "function");
  const res = await call(handler, { ...admin, name: "Admin" }, { role: "EXECUTIVE", windowDays: String(days) });
  assert.equal(res.code, 200, JSON.stringify(res.body));
  const rows = res.body.leaderboard || res.body.rows || [];
  assert.equal(rows.find((row) => String(row.userId) === String(ids.b)).closedLeads, 2, "not 3: one was closed last month and only edited now");
});
