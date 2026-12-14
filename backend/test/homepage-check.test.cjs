// The read-only homepage check (14 Dec 2026): its own count agrees with the homepage, and it does
// report a figure that is wrong. Uses a throwaway MongoDB; skipped without one.
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { checkCompany, countLeads, countInventory } = require("../src/scripts/checkHomepageFigures.cjs");

const TEST_MONGO_URI = process.env.TEST_MONGO_URI || "mongodb://127.0.0.1:27027/crm_homepage_check_test?replicaSet=rs0&directConnection=true";

test("the month and the day are India's", () => {
  const now = new Date("2026-12-01T03:00:00Z"); // 1 Dec, 8:30 am in India
  const { figures } = countLeads([
    { status: "NEW", createdAt: new Date("2026-11-30T19:00:00Z"), nextFollowUp: new Date("2026-12-01T18:00:00Z") }, // 1 Dec 00:30; due 1 Dec 23:30
    { status: "CLOSED", createdAt: new Date("2026-10-01T00:00:00Z"), updatedAt: now, brokerageClosedAt: new Date("2026-11-30T10:00:00Z"), brokerageReceived: 9000 },
  ], now);
  assert.equal(figures.newThisMonth, 1);
  assert.equal(figures.followUpsToday, 1);
  assert.equal(figures.followUpsDue, 0);
  assert.equal(figures.closedThisMonth, 0, "closed on 30 Nov, whatever was edited later");
  assert.equal(figures.revenueThisMonth, 0);
});

test("a property is re-verified when it or any source was confirmed lately", () => {
  const now = new Date("2026-12-14T00:00:00Z");
  const counted = countInventory([
    { status: "Available", lastConfirmedAt: new Date("2026-12-10") },
    { status: "Sold", sourceLinks: [{ confirmedAt: new Date("2026-12-01") }] },
    { status: "Blocked", lastConfirmedAt: new Date("2026-09-01") },
    { status: "Odd" },
  ], now);
  assert.deepEqual(counted, { total: 4, Available: 1, Blocked: 1, Sold: 1, Unavailable: 0, stale: 2, other: 1 });
});

test("against real records: every figure matches, nothing is written, and a wrong one is reported", async (t) => {
  try { await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 2000 }); } catch (_error) { return t.skip("no test MongoDB"); }
  assert.match(mongoose.connection.name, /test/);
  t.after(async () => { await mongoose.connection.db.dropDatabase(); await mongoose.disconnect(); });
  await mongoose.connection.db.dropDatabase();
  const Lead = require("../src/models/Lead");
  const User = require("../src/models/User");
  const Inventory = require("../src/models/Inventory");
  const companyId = new mongoose.Types.ObjectId();
  const other = new mongoose.Types.ObjectId();
  const [admin, exec] = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
  const now = new Date();
  const day = (n) => new Date(now.getTime() + n * 86400000);
  const person = (_id, role, name) => ({ _id, companyId, role, name, email: `${name}@example.com`, isActive: true, roleType: "COMMERCIAL", createdAt: day(-90), updatedAt: day(-90) });
  await User.collection.insertMany([person(admin, "ADMIN", "asha"), person(exec, "EXECUTIVE", "dev")]);
  const statuses = ["NEW", "NEW", "CONTACTED", "INTERESTED", "SITE_VISIT_SCHEDULED", "CLOSED", "CLOSED", "LOST", "REQUIREMENT_FULFILLED"];
  let phone = 9000000000;
  const lead = (over) => { phone += 1; return { companyId, name: "L", phone: String(phone), source: "MANUAL", assignedTo: null, createdAt: now, updatedAt: now, assignmentHistory: [], ...over }; };
  await Lead.collection.insertMany([
    ...Array.from({ length: 180 }, (_, i) => {
      const status = statuses[i % statuses.length];
      return lead({
        status, assignedTo: i % 2 ? exec : null, createdAt: day(-i), nextFollowUp: i % 3 ? day((i % 5) - 2) : null,
        ...(i % 4 === 0 ? { firstTouchAt: day(-i), lastContactedAt: day(-i) } : {}),
        ...(status === "CLOSED" ? { brokerageReceived: i % 5 ? 1000 * i : 0, ...(i % 2 ? { brokerageClosedAt: day(-i / 2) } : {}) } : {}),
      });
    }),
    lead({ companyId: other, status: "CLOSED", brokerageReceived: 999999 }),
  ]);
  await Inventory.collection.insertMany(["Available", "Available", "Sold", "Blocked", "Unavailable"].map((status, i) => ({
    companyId, propertyId: `P-${i}`, projectName: "Tower", status, createdAt: now, updatedAt: now, ...(i % 2 ? { lastConfirmedAt: now } : {}),
  })));

  const snapshot = async () => JSON.stringify(await Promise.all([Lead, User, Inventory].map((model) => model.collection.find({}).sort({ _id: 1 }).toArray())));
  const before = await snapshot();
  const { rows, notes } = await checkCompany(companyId, { now });
  assert.deepEqual(rows.filter((row) => !row.ok), []);
  assert.ok(rows.some((row) => row.who === "dev"), "a sales person's own homepage is checked too");
  assert.equal(rows.find((row) => row.who === "Admin" && row.figure === "Leads in all").counted, 180);
  assert.ok(notes.some((note) => /no brokerage/.test(note)));
  assert.equal(await snapshot(), before, "the check changes no record");

  // A homepage that miscounts must show up.
  const controller = require("../src/controllers/lead.controller");
  const real = controller.getLeadSummary;
  t.after(() => { controller.getLeadSummary = real; });
  controller.getLeadSummary = (req, res) => real(req, { ...res, json: (body) => res.json({ summary: { ...body.summary, open: body.summary.open + 3 } }) });
  const wrong = (await checkCompany(companyId, { now })).rows.filter((row) => !row.ok);
  assert.deepEqual([...new Set(wrong.map((row) => row.figure))], ["Open leads"]);
});
