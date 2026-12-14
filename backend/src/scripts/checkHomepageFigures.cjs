/*
 * Homepage check (14 Dec 2026, client PDF: "homepage figures must match the records").
 *
 * READ ONLY. Asks the CRM for each figure the homepage shows, exactly as the page does, then counts
 * the same figure again straight from the records with plain arithmetic, and prints both. It writes
 * nothing, makes no index and sends nothing.
 *
 *   node src/scripts/checkHomepageFigures.cjs                  # every active company
 *   node src/scripts/checkHomepageFigures.cjs --company <id>   # one company
 *
 * Checked for the Admin's homepage and for each active sales person's own. Exit code 1 = a figure
 * does not match. Records changed by someone during the run can show as a difference of 1 or 2; run
 * it again before believing one.
 */
const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");
const { USER_ROLES } = require("../constants/role.constants");

const TERMINAL = ["CLOSED", "LOST", "INVALID", "REQUIREMENT_FULFILLED"];
const INVENTORY_STATUSES = ["Available", "Blocked", "Sold", "Unavailable"];
const staleAfterDays = () => Number(process.env.INVENTORY_STALE_AFTER_DAYS) || 30; // the same setting the CRM reads
const IST_MS = 330 * 60 * 1000;
const DAY_MS = 86400000;
const isDate = (value) => value instanceof Date && !Number.isNaN(value.getTime());
const istDay = (date) => new Date(date.getTime() + IST_MS).toISOString().slice(0, 10);
const same = (a, b) => Math.abs(Number(a || 0) - Number(b || 0)) < 0.01;

/* The homepage's lead figures, counted one lead at a time. */
const countLeads = (leads, now) => {
  const today = istDay(now);
  const month = today.slice(0, 7);
  const out = { total: 0, open: 0, closed: 0, untouched: 0, pendingFirstCalls: 0, followUpsToday: 0, followUpsDue: 0, newThisMonth: 0, closedThisMonth: 0, revenueThisMonth: 0 };
  const notes = { closedNoBrokerage: 0, closedNoDate: 0, noStatus: 0 };
  for (const lead of leads) {
    const status = lead.status || "";
    const open = !TERMINAL.includes(status);
    out.total += 1;
    if (open) out.open += 1;
    if (status === "NEW" && !lead.firstTouchAt) out.untouched += 1;
    if ((status === "NEW" || !status) && !isDate(lead.lastContactedAt)) out.pendingFirstCalls += 1;
    if (isDate(lead.nextFollowUp)) {
      if (istDay(lead.nextFollowUp) === today) out.followUpsToday += 1;
      if (open && lead.nextFollowUp <= now) out.followUpsDue += 1;
    }
    if (isDate(lead.createdAt) && istDay(lead.createdAt).startsWith(month)) out.newThisMonth += 1;
    if (status === "CLOSED") {
      out.closed += 1;
      const closedOn = lead.brokerageClosedAt || lead.updatedAt;
      if (isDate(closedOn) && istDay(closedOn).startsWith(month)) {
        out.closedThisMonth += 1;
        out.revenueThisMonth += Number(lead.brokerageReceived || 0);
      }
      if (!Number(lead.brokerageReceived || 0)) notes.closedNoBrokerage += 1;
      if (!lead.brokerageClosedAt) notes.closedNoDate += 1;
    }
    if (!status) notes.noStatus += 1;
  }
  return { figures: out, notes };
};

const countInventory = (rows, now) => {
  const cutoff = new Date(now.getTime() - staleAfterDays() * DAY_MS);
  const recent = (row) => [row.lastConfirmedAt, ...(row.sourceLinks || []).map((link) => link?.confirmedAt)].some((date) => isDate(date) && date >= cutoff);
  return {
    total: rows.length,
    ...Object.fromEntries(INVENTORY_STATUSES.map((status) => [status, rows.filter((row) => row.status === status).length])),
    stale: rows.filter((row) => !recent(row)).length,
    other: rows.filter((row) => !INVENTORY_STATUSES.includes(row.status)).length,
  };
};

/* Runs one of the CRM's own endpoints as a person, without the network. */
const ask = async (handler, user, query) => {
  let code = 200;
  let body = null;
  const res = { status(value) { code = value; return this; }, json(value) { body = value; return this; }, set() { return this; }, setHeader() {} };
  await handler({ user, query, params: {}, headers: {}, body: {}, requestId: "homepage-check" }, res);
  if (code !== 200) throw new Error(body?.message || `the CRM answered ${code}`);
  return body;
};

const totalOf = (body) => Number(body?.pagination?.totalCount ?? body?.count ?? 0);

const LEAD_FIELDS = { status: 1, createdAt: 1, updatedAt: 1, nextFollowUp: 1, lastContactedAt: 1, firstTouchAt: 1, brokerageReceived: 1, brokerageClosedAt: 1, assignedTo: 1 };

// The server loads every model as its routes load; on its own the property list cannot find them all.
const loadModels = () => {
  const dir = path.join(__dirname, "..", "models");
  fs.readdirSync(dir).filter((file) => file.endsWith(".js")).forEach((file) => require(path.join(dir, file)));
};

const checkCompany = async (companyId, { now = new Date() } = {}) => {
  loadModels();
  const Lead = require("../models/Lead");
  const Inventory = require("../models/Inventory");
  const User = require("../models/User");
  const leadController = require("../controllers/lead.controller");
  const inventoryController = require("../controllers/inventory.controller");
  const rows = [];
  const notes = [];
  const compare = (who, figure, shown, counted) => rows.push({ who, figure, shown: Number(shown || 0), counted: Number(counted || 0), ok: same(shown, counted) });

  // Straight from the collections, so no CRM code stands between the records and the count.
  const leads = await Lead.collection.find({ companyId }, { projection: LEAD_FIELDS }).toArray();
  const inventory = await Inventory.collection.find({ companyId }, { projection: { status: 1, lastConfirmedAt: 1, "sourceLinks.confirmedAt": 1 } }).toArray();
  const people = await User.find({ companyId, isActive: { $ne: false } });

  const checkLeads = async (who, user, own, scope) => {
    const { figures, notes: found } = countLeads(own, now);
    const summary = (await ask(leadController.getLeadSummary, user, scope)).summary;
    const thisMonth = summary.monthly[summary.monthly.length - 1] || {};
    compare(who, "Leads in all", summary.total, figures.total);
    compare(who, "Open leads", summary.open, figures.open);
    compare(who, "Deals closed", summary.closed, figures.closed);
    compare(who, "The stages added up", Object.values(summary.byStatus).reduce((sum, count) => sum + count, 0), figures.total);
    compare(who, "First calls pending", summary.pendingFirstCalls, figures.pendingFirstCalls);
    compare(who, "Follow-ups today", summary.followUpsToday, figures.followUpsToday);
    compare(who, "Follow-ups due", summary.followUpsDue, figures.followUpsDue);
    compare(who, "New leads this month", thisMonth.newLeads, figures.newThisMonth);
    compare(who, "Closed this month", thisMonth.closed, figures.closedThisMonth);
    compare(who, "Brokerage received this month", thisMonth.revenue, figures.revenueThisMonth);
    const untouched = await ask(leadController.getAllLeads, user, { ...scope, touchState: "UNTOUCHED", limit: "1", page: "1", fields: "_id" });
    compare(who, "Untouched leads", totalOf(untouched), figures.untouched);
    return found;
  };

  const admin = people.find((person) => person.role === USER_ROLES.ADMIN);
  if (!admin) notes.push("No active Admin, so the Admin's homepage was not checked.");
  else {
    const found = await checkLeads("Admin", admin, leads, {});
    const counted = countInventory(inventory, now);
    const list = (query) => ask(inventoryController.getInventory, admin, { limit: "1", page: "1", fields: "_id", ...query }).then(totalOf);
    compare("Admin", "Properties in all", await list({}), counted.total);
    for (const status of INVENTORY_STATUSES) compare("Admin", `Properties: ${status}`, await list({ status }), counted[status]);
    compare("Admin", "Properties to re-verify", await list({ stale: "true" }), counted.stale);
    if (counted.other) notes.push(`${counted.other} properties have none of the four statuses, so the chart does not add up to the total.`);
    if (found.closedNoBrokerage) notes.push(`${found.closedNoBrokerage} closed deals have no brokerage entered; they count as closed but add nothing to revenue.`);
    if (found.closedNoDate) notes.push(`${found.closedNoDate} closed deals have no closing date; the month is taken from the last change to the lead.`);
    if (found.noStatus) notes.push(`${found.noStatus} leads have no status; the homepage shows them as New.`);
  }

  const sales = [USER_ROLES.EXECUTIVE, USER_ROLES.INSIDE_EXECUTIVE, USER_ROLES.FIELD_EXECUTIVE];
  for (const person of people.filter((user) => sales.includes(user.role))) {
    const own = leads.filter((lead) => String(lead.assignedTo || "") === String(person._id));
    await checkLeads(person.name, person, own, { assignedTo: String(person._id) });
  }
  return { rows, notes };
};

const print = (name, { rows, notes }) => {
  const wrong = rows.filter((row) => !row.ok);
  console.log(`\n${name}: ${rows.length} figures checked, ${wrong.length} do not match`);
  rows.filter((row) => row.who === "Admin").forEach((row) => console.log(`  ${row.ok ? "ok   " : "WRONG"} ${row.figure.padEnd(32)} homepage ${row.shown}  records ${row.counted}`));
  const people = [...new Set(rows.map((row) => row.who))].filter((who) => who !== "Admin");
  people.forEach((who) => {
    const bad = wrong.filter((row) => row.who === who);
    console.log(`  ${bad.length ? "WRONG" : "ok   "} ${who}${bad.length ? "" : ": all figures match"}`);
    bad.forEach((row) => console.log(`        ${row.figure}: homepage ${row.shown}, records ${row.counted}`));
  });
  notes.forEach((note) => console.log(`  note  ${note}`));
  return wrong.length;
};

const run = async () => {
  require("dotenv").config();
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing");
  // Reading only: opening the models must not create collections or indexes on the live database.
  mongoose.set("autoIndex", false);
  mongoose.set("autoCreate", false);
  await mongoose.connect(process.env.MONGO_URI, { maxPoolSize: 5, serverSelectionTimeoutMS: 10000 });
  const Company = require("../models/Company");
  const at = process.argv.indexOf("--company");
  const only = at > -1 ? String(process.argv[at + 1] || "") : "";
  if (at > -1 && !mongoose.isValidObjectId(only)) throw new Error("--company needs a company id");
  const companies = await Company.find(only ? { _id: only } : { status: "ACTIVE" }).select("name").lean();
  let wrong = 0;
  for (const company of companies) wrong += print(company.name, await checkCompany(company._id));
  if (!companies.length) console.log("No company found.");
  return wrong;
};

module.exports = { checkCompany, countLeads, countInventory };

if (require.main === module) {
  run()
    .then(async (wrong) => { await mongoose.disconnect(); process.exit(wrong ? 1 : 0); })
    .catch(async (error) => { console.error(`Homepage check stopped: ${error.message}`); await mongoose.disconnect().catch(() => {}); process.exit(2); });
}
