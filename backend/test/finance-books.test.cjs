// Finance beside the books, and Enterprise figures from the Enterprise module (14 Dec 2026).
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const mongoose = require("mongoose");

const TEST_MONGO_URI = process.env.TEST_MONGO_URI || "mongodb://127.0.0.1:27027/crm_finance_books_test?replicaSet=rs0&directConnection=true";
const { buildRevenueReport, fromEnterpriseModule } = require("../src/services/revenue.service");
const { buildBooksView, getFinanceBooks } = require("../src/services/financeBooks.service");

const row = (over = {}) => ({ invoices: 0, invoiced: 0, taxable: 0, tax: 0, received: 0, tds: 0, outstanding: 0, overdue: 0, ...over });
const books = (over = {}) => {
  const streams = { COWORKING: row(), ENTERPRISE: row(), BROKERAGE: row(), OTHER: row(), ...over };
  const total = row();
  Object.values(streams).forEach((r) => Object.keys(total).forEach((k) => { total[k] += r[k]; }));
  return { streams, total };
};
const range = { from: "2026-12-01", to: "2026-12-31" };

test("the two companies' books add up, and the CRM's own figures stay beside them", () => {
  const view = buildBooksView({
    range,
    companies: [
      { name: "The Office On Rent", summary: books({ COWORKING: row({ invoices: 2, invoiced: 23600, taxable: 20000, tax: 3600, received: 11800 }) }) },
      { name: "Goldhawk", summary: books({ BROKERAGE: row({ invoices: 1, invoiced: 50000, taxable: 50000, received: 50000 }) }) },
    ],
    crm: { rental: { coworking: { invoiced: 0, collected: 0 }, enterprise: { clientRent: 100000 } }, brokerage: { brokerageReceived: 50000 } },
  });
  assert.equal(view.total.invoiced, 73600);
  assert.equal(view.streams.BROKERAGE.received, 50000);
  assert.deepEqual(view.crm.coworking, { invoiced: 0, received: 0 });
  assert.equal(view.complete, true);
});

test("one company's books unread: the other still shows, and it says so", () => {
  const view = buildBooksView({ range, companies: [{ name: "The Office On Rent", summary: books() }, { name: "Goldhawk", error: "BillStack is unavailable; retry shortly" }] });
  assert.equal(view.available, true);
  assert.equal(view.complete, false);
  assert.equal(view.companies[1].error, "BillStack is unavailable; retry shortly");
});

test("enterprise rows come from the module's own statement", () => {
  const rows = fromEnterpriseModule({
    offices: [{ office: "ENT-001 Gravity Mall", officeId: "o1", tenant: "Acme", ownerRent: 80000, tenantRent: 120000, contribution: 35000, receivableOverdue: 5000 }],
    statements: [{ officeId: "o1", revenue: { total: 120000 }, expenses: { total: 88400 }, contribution: 31600 }],
  });
  const report = buildRevenueReport({ range, enterpriseRows: rows, enterpriseInventories: [{ _id: "old", enterpriseDetails: { clientRent: 999999, leaseRent: 1 } }] });
  assert.equal(report.rental.enterprise.source, "ENTERPRISE_MODULE");
  assert.equal(report.rental.enterprise.clientRent, 120000, "the old inventory rent is not counted as well");
  assert.equal(report.rental.enterprise.profit, 31600);
  assert.equal(report.summary.netRevenue, 31600);
  assert.equal(report.enterprise[0].paymentStatus, "OVERDUE");
});

test("against a BillStack: the key and dates go out, and a problem is a message, not a failed page", async (t) => {
  try { await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 2000 }); } catch (_error) { return t.skip("no test MongoDB"); }
  assert.match(mongoose.connection.name, /test/);
  const companyId = new mongoose.Types.ObjectId();
  const seen = [];
  let answer = 200;
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, key: req.headers["x-billstack-api-key"], method: req.method });
    res.writeHead(answer, { "content-type": "application/json" });
    res.end(JSON.stringify(answer === 200 ? { data: books({ COWORKING: row({ invoices: 1, invoiced: 11800, received: 11800 }) }) } : { message: "no" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const keep = { ...process.env };
  Object.assign(process.env, {
    BILLSTACK_BASE_URL: `http://127.0.0.1:${server.address().port}`, BILLSTACK_FRONTEND_URL: "http://127.0.0.1:5998/", BILLSTACK_API_KEY: "toor-test-key", BILLSTACK_COMPANY_ID: String(companyId),
  });
  delete process.env.BILLSTACK_GOLDHAWK_API_KEY;
  t.after(async () => {
    server.close();
    for (const key of ["BILLSTACK_BASE_URL", "BILLSTACK_FRONTEND_URL", "BILLSTACK_API_KEY", "BILLSTACK_COMPANY_ID", "BILLSTACK_GOLDHAWK_API_KEY"]) {
      if (keep[key] === undefined) delete process.env[key]; else process.env[key] = keep[key];
    }
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  });

  // A real office with rent both ways: Finance must show what the Enterprise dashboard shows.
  const at = new Date("2026-11-01T00:00:00Z");
  const D = (d) => new Date(`${d}T00:00:00Z`);
  const insert = async (model, doc) => { const _id = new mongoose.Types.ObjectId(); await require(`../src/models/${model}`).collection.insertOne({ _id, companyId, createdAt: at, updatedAt: at, ...doc }); return _id; };
  const officeId = new mongoose.Types.ObjectId();
  const tenantId = await insert("EnterpriseTenant", { tenantCode: "T-1", legalName: "Acme Tech Pvt Ltd", contacts: [] });
  const terms = { officeId, startDate: D("2026-11-01"), endDate: D("2027-10-31"), gstApplicable: true, gstPercent: 18 };
  const tenantAgreementId = await insert("EnterpriseAgreement", { ...terms, side: "TENANT", agreementCode: "TA-1", tenantId });
  const ownerAgreementId = await insert("EnterpriseAgreement", { ...terms, side: "OWNER", agreementCode: "OA-1" });
  await insert("EnterpriseOffice", { _id: officeId, name: "Gravity Mall", officeCode: "ENT-001", operationalStatus: "OCCUPIED", tenantAgreementId, ownerAgreementId });
  const due = { officeId, chargeType: "RENT", label: "Rent", periodStart: D("2026-12-01"), periodEnd: D("2026-12-31"), dueDate: D("2026-12-05"), tdsExpected: 0, settlements: [], adjustments: [], disputed: false };
  await insert("EnterpriseObligation", { ...due, direction: "RECEIVABLE", agreementId: tenantAgreementId, gross: 100000, taxAmount: 18000 });
  await insert("EnterpriseObligation", { ...due, direction: "PAYABLE", agreementId: ownerAgreementId, gross: 70000, taxAmount: 12600 });
  const { getRevenueReport } = require("../src/services/revenue.service");
  const revenue = await getRevenueReport({ companyId, query: { from: "2026-12-01", to: "2026-12-14" } });
  const module = await require("../src/services/enterprise.service").dashboard({ user: { companyId }, query: { from: "2026-12-01", to: "2026-12-14" } });
  assert.equal(revenue.rental.enterprise.source, "ENTERPRISE_MODULE");
  assert.equal(revenue.rental.enterprise.clientRent, 100000, "rent before GST");
  assert.equal(revenue.rental.enterprise.clientRent, module.statement.revenue.total);
  assert.equal(revenue.rental.enterprise.profit, module.statement.contribution);
  assert.equal(revenue.enterprise[0].client, "Acme Tech Pvt Ltd");

  const query = { from: "2026-12-01", to: "2026-12-14" };
  const ok = await getFinanceBooks({ companyId, query });
  assert.equal(seen[0].method, "GET");
  assert.equal(seen[0].url, "/api/integrations/books/summary?from=2026-12-01&to=2026-12-14");
  assert.equal(seen[0].key, "toor-test-key");
  assert.equal(ok.total.received, 11800);
  assert.equal(ok.goldhawkConnected, false);
  assert.equal(ok.crm.coworking.received, 0);

  answer = 404;
  const old = await getFinanceBooks({ companyId, query });
  assert.equal(old.available, false);
  assert.match(old.companies[0].error, /next update/);

  process.env.BILLSTACK_API_KEY = "";
  assert.equal((await getFinanceBooks({ companyId, query })).configured, false);
});
