const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const mongoose = require("mongoose");

// Enterprise offices -> BillStack's Enterprise inbox, and the enterprise WhatsApp messages (owner's
// yes, 3 Dec 2026), against a real MongoDB and stand-ins for BillStack and the WhatsApp app.
// Set TEST_MONGO_URI_ENTERPRISE_BILLSTACK to point elsewhere; without a database these tests are skipped.
const TEST_MONGO_URI = process.env.TEST_MONGO_URI_ENTERPRISE_BILLSTACK || "mongodb://127.0.0.1:27027/crm_enterprise_billstack_test?replicaSet=rs0";
const DESK_SECRET = "desk-test-secret-0123456789-abcdefgh";
process.env.WHATSAPP_DASHBOARD_SECRET = DESK_SECRET;
process.env.ENTERPRISE_BILLSTACK_FROM = "2026-11-01";
process.env.ENTERPRISE_BILLSTACK_LEAD_DAYS = "7";

const Sync = require("../src/models/EnterpriseBillstackSync");
const Office = require("../src/models/EnterpriseOffice");
const Agreement = require("../src/models/EnterpriseAgreement");
const Tenant = require("../src/models/EnterpriseTenant");
const Owner = require("../src/models/EnterpriseOwner");
const Obligation = require("../src/models/EnterpriseObligation");
const Ledger = require("../src/models/EnterpriseLedgerEntry");
const Transaction = require("../src/models/EnterpriseTransaction");
const Company = require("../src/models/Company");
const User = require("../src/models/User");
const CustomerMessage = require("../src/models/CustomerMessage");
const sync = require("../src/services/enterpriseBillstack.service");
const wa = require("../src/services/enterpriseWhatsApp.service");
const { verifySignature } = require("../src/services/whatsappDashboard.service");

const NOW = new Date("2026-12-03T06:00:00Z");
const D = (s) => new Date(`${s}T00:00:00+05:30`);
let reachable = true;
let books;
let desk;
const ids = {};
let companyId;

const listen = (handler) => new Promise((resolve) => { const s = http.createServer(handler); s.listen(0, "127.0.0.1", () => resolve(s)); });
const readBody = (req) => new Promise((resolve) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => resolve(b)); });

/** BillStack stand-in: records what arrives, answers one row per item (posted numbers set by the test). */
const startBooks = async () => {
  const state = { received: [], statusCalls: 0, posted: new Map(), failNext: 0, known: new Set() };
  const server = await listen(async (req, res) => {
    const body = JSON.parse((await readBody(req)) || "{}");
    res.setHeader("content-type", "application/json");
    if (req.headers["x-billstack-api-key"] !== "toor-test-key") { res.statusCode = 401; return res.end("{}"); }
    if (state.failNext > 0) { state.failNext -= 1; res.statusCode = 503; return res.end("{}"); }
    const row = (ref) => {
      const posted = state.posted.get(`${ref.type}:${ref.id}`);
      return { ref, ok: true, outcome: "created", status: posted ? "POSTED" : "PENDING", changedAfterPosting: false, posted: posted || null };
    };
    if (req.url === "/api/integrations/enterprise/items") {
      state.received.push(...body.items);
      body.items.forEach((i) => state.known.add(`${i.ref.type}:${i.ref.id}`));
      return res.end(JSON.stringify({ data: body.items.map((i) => (i.office?.id ? row(i.ref) : { ref: i.ref, ok: false, error: "Office is missing" })) }));
    }
    if (req.url === "/api/integrations/enterprise/status") {
      state.statusCalls += 1;
      return res.end(JSON.stringify({ data: body.refs.map((r) => (state.known.has(`${r.type}:${r.id}`) ? row(r) : { ref: r, ok: false, error: "Not received" })) }));
    }
    res.statusCode = 404; return res.end("{}");
  });
  return { server, url: `http://127.0.0.1:${server.address().port}`, state };
};

/** WhatsApp app stand-in. */
const startDesk = async () => {
  const requests = [];
  const server = await listen(async (req, res) => {
    const raw = await readBody(req);
    const valid = req.headers["x-oor-caller"] === "crm" && verifySignature(DESK_SECRET, req.headers["x-oor-timestamp"], raw, req.headers["x-oor-signature"]);
    const body = JSON.parse(raw || "{}");
    requests.push({ path: req.url.replace("/integrations/v1", ""), valid, body });
    res.setHeader("content-type", "application/json");
    res.statusCode = 201;
    return res.end(JSON.stringify({ data: { key: body.key, status: "queued", reason: "" } }));
  });
  return { server, url: `http://127.0.0.1:${server.address().port}`, requests };
};

const insert = async (Model, doc) => { const _id = new mongoose.Types.ObjectId(); await Model.collection.insertOne({ _id, companyId, createdAt: NOW, updatedAt: NOW, ...doc }); return _id; };
const sent = () => books.state.received;
const waitFor = async (check, what) => {
  for (let i = 0; i < 100; i += 1) { if (await check()) return; await new Promise((r) => setTimeout(r, 20)); }
  assert.fail(`timed out waiting for ${what}`);
};

test.before(async () => {
  try { await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 2000 }); } catch (_e) { reachable = false; return; }
  await mongoose.connection.db.dropDatabase();
  await Promise.all([Sync.createIndexes(), CustomerMessage.createIndexes()]);
  books = await startBooks();
  desk = await startDesk();
  companyId = new mongoose.Types.ObjectId();
  await Company.collection.insertOne({ _id: companyId, name: "The Office on Rent", legalName: "TOOR Workspaces", subdomain: "oor", status: "ACTIVE", createdAt: NOW });
  Object.assign(process.env, {
    BILLSTACK_BASE_URL: books.url, BILLSTACK_FRONTEND_URL: "http://127.0.0.1:5998/", BILLSTACK_API_KEY: "toor-test-key", BILLSTACK_COMPANY_ID: String(companyId),
  });

  ids.tenant = await insert(Tenant, { tenantCode: "T-1", legalName: "Acme Tech Pvt Ltd", entityType: "PRIVATE_LIMITED", gstin: "23AAACA1234A1Z5", pan: "AAACA1234A", registeredAddress: "Indore", contacts: [{ role: "PRIMARY", name: "Ravi", phone: "9811111111", email: "ravi@acme.test" }] });
  ids.owner = await insert(Owner, { ownerCode: "O-1", name: "Mr Landlord", entityName: "", phone: "9822222222", pan: "ABCPL1234L", gstin: "", contacts: [] });
  ids.office = new mongoose.Types.ObjectId();
  ids.tenantAgreement = await insert(Agreement, { side: "TENANT", agreementCode: "TA-1", officeId: ids.office, tenantId: ids.tenant, gstApplicable: true, gstPercent: 18, tdsPercent: 10 });
  ids.ownerAgreement = await insert(Agreement, { side: "OWNER", agreementCode: "OA-1", officeId: ids.office, enterpriseOwnerId: ids.owner, gstApplicable: false, gstPercent: 0, tdsPercent: 10 });
  await Office.collection.insertOne({ _id: ids.office, companyId, name: "Gravity Mall", unit: "407", officeCode: "ENT-001", tenantAgreementId: ids.tenantAgreement, ownerAgreementId: ids.ownerAgreement, createdAt: NOW, updatedAt: NOW });

  const ob = (fields) => insert(Obligation, { officeId: ids.office, chargeType: "RENT", label: "Rent", gross: 100000, taxAmount: 0, tdsExpected: 10000, settlements: [], adjustments: [], disputed: false, ...fields });
  ids.rentDue = await ob({ direction: "RECEIVABLE", agreementId: ids.tenantAgreement, periodStart: D("2026-12-01"), periodEnd: D("2026-12-31"), dueDate: D("2026-12-05"), taxAmount: 18000 });
  ids.rentLater = await ob({ direction: "RECEIVABLE", agreementId: ids.tenantAgreement, periodStart: D("2027-02-01"), periodEnd: D("2027-02-28"), dueDate: D("2027-02-05") });
  ids.rentOld = await ob({ direction: "RECEIVABLE", agreementId: ids.tenantAgreement, periodStart: D("2026-09-01"), periodEnd: D("2026-09-30"), dueDate: D("2026-09-05") });
  ids.landlordRent = await ob({ direction: "PAYABLE", agreementId: ids.ownerAgreement, periodStart: D("2026-12-01"), periodEnd: D("2026-12-31"), dueDate: D("2026-12-07") });
  ids.waived = await ob({ direction: "RECEIVABLE", agreementId: ids.tenantAgreement, chargeType: "PARKING", label: "Parking", gross: 2000, tdsExpected: 0, periodStart: D("2026-12-01"), dueDate: D("2026-12-05"), adjustments: [{ amount: 2000, kind: "WAIVER", reason: "Goodwill" }] });

  const led = (fields) => insert(Ledger, { officeId: ids.office, date: D("2026-11-20"), amount: 0, notes: "", ...fields });
  ids.depRequired = await led({ kind: "DEPOSIT", side: "TENANT", entryType: "REQUIRED", amount: 300000, agreementId: ids.tenantAgreement });
  ids.depCollected = await led({ kind: "DEPOSIT", side: "TENANT", entryType: "COLLECTED", amount: 300000, agreementId: ids.tenantAgreement, mode: "BANK_TRANSFER", reference: "UTR1" });
  ids.electricity = await led({ kind: "ELECTRICITY", amount: 8400, billingMonth: D("2026-11-01"), dueDate: D("2026-12-10"), provider: "MPPKVVCL", amountPaid: 0 });
  ids.tax = await led({ kind: "TAX", amount: 10000, taxType: "TDS" });

  ids.payment = await insert(Transaction, { officeId: ids.office, direction: "PAYABLE", date: D("2026-12-02"), amount: 90000, tdsAmount: 10000, mode: "BANK_TRANSFER", reference: "", bankReference: "UTR-LL-1", allocations: [{ obligationId: ids.landlordRent, cash: 90000, tds: 10000 }] });
});

test.after(async () => {
  if (!reachable) return;
  books.server.close();
  desk.server.close();
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
});

const skip = (t) => { if (!reachable) { t.skip("MongoDB test replica set is not reachable"); return true; } return false; };

test("first sync sends what is due, deposits, costs and payments; nothing older or later", async (t) => {
  if (skip(t)) return;
  const result = await sync.runSync({ now: NOW });
  assert.equal(result.failed, 0);
  const byRef = new Map(sent().map((i) => [i.ref.id, i]));
  const has = (id) => byRef.has(String(id));
  assert.ok(has(ids.rentDue) && has(ids.landlordRent) && has(ids.waived) && has(ids.depCollected) && has(ids.electricity) && has(ids.payment));
  assert.ok(!has(ids.rentLater), "due beyond the 7-day window");
  assert.ok(!has(ids.rentOld), "before ENTERPRISE_BILLSTACK_FROM");
  assert.ok(!has(ids.depRequired) && !has(ids.tax), "REQUIRED deposits and TAX checks stay in the CRM");
  assert.equal(sent().length, 6);

  const rent = byRef.get(String(ids.rentDue));
  assert.equal(rent.kind, "TENANT_CHARGE");
  assert.deepEqual(rent.office, { id: String(ids.office), code: "ENT-001", name: "Gravity Mall – 407" });
  assert.equal(rent.party.name, "Acme Tech Pvt Ltd");
  assert.equal(rent.party.gstin, "23AAACA1234A1Z5");
  assert.equal(rent.party.email, "ravi@acme.test");
  assert.equal(rent.charge.amount, 100000);
  assert.equal(rent.charge.gstAmount, 18000);
  assert.equal(rent.charge.gstPercent, 18);
  assert.equal(rent.charge.periodStart, "2026-12-01", "dates as India reads them");
  assert.equal(rent.charge.dueDate, "2026-12-05");
  assert.equal(rent.cancelled, false);

  const landlord = byRef.get(String(ids.landlordRent));
  assert.equal(landlord.kind, "LANDLORD_CHARGE");
  assert.equal(landlord.party.side, "OWNER");
  assert.equal(landlord.party.name, "Mr Landlord");
  assert.equal(landlord.charge.gstPercent, 0);
  assert.equal(landlord.charge.tdsPercent, 10);

  assert.equal(byRef.get(String(ids.waived)).cancelled, true, "a fully waived charge goes as cancelled");
  const dep = byRef.get(String(ids.depCollected));
  assert.equal(dep.kind, "DEPOSIT");
  assert.equal(dep.deposit.entryType, "COLLECTED");
  assert.equal(dep.party.side, "TENANT");
  const elec = byRef.get(String(ids.electricity));
  assert.equal(elec.kind, "OFFICE_COST");
  assert.equal(elec.cost.type, "ELECTRICITY");
  assert.equal(elec.cost.vendor, "MPPKVVCL");
  assert.equal(elec.cost.billingMonth, "2026-11");
  const pay = byRef.get(String(ids.payment));
  assert.equal(pay.kind, "LANDLORD_PAYMENT");
  assert.deepEqual(pay.payment.allocations, [{ ref: { type: "OBLIGATION", id: String(ids.landlordRent) }, cash: 90000, tds: 10000 }]);
  assert.equal(pay.payment.reference, "UTR-LL-1");

  assert.equal(await Sync.countDocuments({ companyId, status: "SENT" }), 6);
});

test("an unchanged record is not sent again; a changed one is", async (t) => {
  if (skip(t)) return;
  books.state.received.length = 0;
  await sync.runSync({ now: NOW });
  assert.equal(sent().length, 0);
  await Obligation.collection.updateOne({ _id: ids.rentDue }, { $set: { gross: 110000, updatedAt: new Date() } });
  await sync.runSync({ now: NOW });
  assert.equal(sent().length, 1);
  assert.equal(sent()[0].charge.amount, 110000);
});

test("a record that disappears (regenerated schedule) is sent once as cancelled", async (t) => {
  if (skip(t)) return;
  books.state.received.length = 0;
  await Obligation.collection.deleteOne({ _id: ids.landlordRent });
  // the payment's allocation still names it, so take the payment away too for this check
  await Transaction.collection.updateOne({ _id: ids.payment }, { $set: { allocations: [] } });
  await sync.runSync({ now: NOW });
  const gone = sent().find((i) => i.ref.id === String(ids.landlordRent));
  assert.ok(gone && gone.cancelled === true);
  books.state.received.length = 0;
  await sync.runSync({ now: NOW });
  assert.ok(!sent().some((i) => i.ref.id === String(ids.landlordRent)), "only once");
});

test("the books' numbers come back to the office page", async (t) => {
  if (skip(t)) return;
  books.state.posted.set(`OBLIGATION:${ids.rentDue}`, { type: "INVOICE", number: "TOOR/26-27/0042" });
  books.state.posted.set(`LEDGER:${ids.electricity}`, { type: "EXPENSE", number: "EXP-7" });
  await sync.runSync({ now: NOW });
  const rows = await sync.officeBooks({ companyId, officeId: ids.office });
  const of = (id) => rows.find((r) => r.refId === String(id));
  assert.equal(of(ids.rentDue).books, "Invoice TOOR/26-27/0042");
  assert.equal(of(ids.electricity).books, "Bill EXP-7");
  assert.equal(of(ids.depCollected).books, "Waiting for the accountant");
});

test("BillStack down: rows wait and retry later; a record BillStack lost is sent again", async (t) => {
  if (skip(t)) return;
  await Obligation.collection.updateOne({ _id: ids.rentDue }, { $set: { gross: 120000 } });
  books.state.failNext = 1;
  const result = await sync.runSync({ now: NOW });
  assert.ok(result.failed >= 1);
  const row = await Sync.findOne({ companyId, refId: String(ids.rentDue) }).lean();
  assert.equal(row.status, "FAILED");
  assert.ok(row.nextTryAt > NOW);
  assert.match(row.lastError, /unavailable/);
  const later = new Date(NOW.getTime() + 2 * 60 * 60 * 1000);
  await sync.runSync({ now: later });
  assert.equal((await Sync.findOne({ companyId, refId: String(ids.rentDue) }).lean()).status, "SENT");

  books.state.known.delete(`LEDGER:${ids.depCollected}`);
  await Sync.updateOne({ companyId, refId: String(ids.depCollected) }, { $set: { "books.checkedAt": new Date(0) } });
  books.state.received.length = 0;
  await sync.runSync({ now: later }); // status says "Not received" -> queued again
  await sync.runSync({ now: later });
  assert.ok(sent().some((i) => i.ref.id === String(ids.depCollected)));
});

test("WhatsApp: alerts go to the office's member at high severity; landlord advice never claims consent", async (t) => {
  if (skip(t)) return;
  process.env.WHATSAPP_DASHBOARD_URL = desk.url;
  assert.equal(wa.alertWanted("high"), true);
  assert.equal(wa.alertWanted("medium"), false);
  process.env.ENTERPRISE_WHATSAPP_ALERTS = "off";
  assert.equal(wa.alertWanted("high"), false);
  process.env.ENTERPRISE_WHATSAPP_ALERTS = "medium";
  assert.equal(wa.alertWanted("medium"), true);
  delete process.env.ENTERPRISE_WHATSAPP_ALERTS;

  const member = new mongoose.Types.ObjectId();
  const manager = new mongoose.Types.ObjectId();
  await User.collection.insertMany([
    { _id: member, companyId, name: "Neha", email: "neha@oor.test", phone: "9833333333", role: "EXECUTIVE", isActive: true },
    { _id: manager, companyId, name: "Boss", email: "boss@oor.test", phone: "9844444444", role: "MANAGER", isActive: true },
  ]);
  const office = await Office.findById(ids.office).lean();
  const reminder = { _id: new mongoose.Types.ObjectId(), severity: "high", message: "Tenant rent overdue", dueDate: D("2026-12-05"), amount: 118000 };
  assert.equal(await wa.alertTeam({ companyId, office: { ...office, assignedTo: member }, reminder, managerIds: [manager] }), 1);
  assert.equal(await wa.alertTeam({ companyId, office, reminder: { ...reminder, _id: new mongoose.Types.ObjectId() }, managerIds: [manager] }), 1, "no one assigned: the managers");
  assert.equal(await wa.alertTeam({ companyId, office, reminder: { ...reminder, severity: "low" }, managerIds: [manager] }), 0);
  await waitFor(async () => desk.requests.filter((r) => r.path === "/messages").length >= 2, "alerts handed to the WhatsApp app");
  const alerts = desk.requests.filter((r) => r.body.purpose === "enterprise_alert");
  assert.ok(alerts.every((r) => r.valid));
  assert.equal(alerts[0].body.to, "919833333333");
  assert.equal(alerts[0].body.variables.office, "Gravity Mall – 407");
  assert.equal(alerts[0].body.variables.amount, "1,18,000");
  assert.equal(alerts[0].body.ref.type, "enterprise_reminder");
  assert.equal(alerts[0].body.consent.given, true);
  assert.equal(alerts[1].body.to, "919844444444");

  // Landlord advice: no consent claimed by default; the setting claims it from the lease.
  const pay = { _id: new mongoose.Types.ObjectId(), officeId: ids.office, direction: "PAYABLE", date: D("2026-12-02"), amount: 90000, tdsAmount: 10000, bankReference: "UTR-9", allocations: [] };
  const rent = await insert(Obligation, { officeId: ids.office, direction: "PAYABLE", agreementId: ids.ownerAgreement, chargeType: "RENT", gross: 100000, periodStart: D("2026-12-01"), dueDate: D("2026-12-07") });
  pay.allocations = [{ obligationId: rent, cash: 90000, tds: 10000 }];
  const row = await wa.landlordPaymentAdvice({ companyId, tx: pay });
  assert.ok(row);
  await waitFor(async () => desk.requests.some((r) => r.body.purpose === "landlord_payment_advice"), "landlord advice");
  const advice = desk.requests.find((r) => r.body.purpose === "landlord_payment_advice").body;
  assert.equal(advice.to, "919822222222");
  assert.equal(advice.consent, undefined);
  assert.equal(advice.key, `ent-pay:${pay._id}`);
  assert.deepEqual({ ...advice.variables }, { name: "Mr Landlord", company: "TOOR Workspaces", office: "Gravity Mall – 407", period: "Dec 2026", amount: "90,000", tds: "10,000", date: "2 Dec 2026", reference: "UTR-9" });
  assert.equal(advice.ref.type, "enterprise_payment");
  const stored = await CustomerMessage.findOne({ key: `ent-pay:${pay._id}` }).lean();
  assert.equal(stored.lead, null);

  // The lease is never taken as consent (owner, 3 Dec 2026), whatever the server says.
  process.env.ENTERPRISE_LANDLORD_WHATSAPP_CONSENT = "agreement";
  const pay2 = { ...pay, _id: new mongoose.Types.ObjectId() };
  await wa.landlordPaymentAdvice({ companyId, tx: pay2 });
  await waitFor(async () => desk.requests.some((r) => r.body.key === `ent-pay:${pay2._id}`), "second advice");
  assert.equal(desk.requests.find((r) => r.body.key === `ent-pay:${pay2._id}`).body.consent, undefined);
  delete process.env.ENTERPRISE_LANDLORD_WHATSAPP_CONSENT;

  // Not a landlord payment, or no phone: nothing.
  assert.equal(await wa.landlordPaymentAdvice({ companyId, tx: { ...pay, direction: "RECEIVABLE" } }), null);
  delete process.env.WHATSAPP_DASHBOARD_URL;
});
