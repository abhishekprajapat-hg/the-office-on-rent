// Enterprise Leasing -> BillStack (the books). Owner's decisions, 3 Dec 2026: the enterprise team
// types charges, deposits, costs and payments here; BillStack receives them in its Enterprise inbox
// and the accountant posts them (tenant invoices are drafts the accountant issues; fit-out is asset
// or expense as the accountant decides); everything is billed under TOOR.
//
// A sweep (every 10 minutes by default) sends what is new or changed, and reads back where each
// record stands in the books (waiting / the invoice or bill number). It reads the enterprise
// records only; the sync state lives in EnterpriseBillstackSync. What goes:
//   from ENTERPRISE_BILLSTACK_FROM (1 Dec 2026; earlier records are in the books by hand):
//   obligations due within ENTERPRISE_BILLSTACK_LEAD_DAYS (7) or already started, and any obligation
//     a payment settles -> TENANT_CHARGE (receivable) / LANDLORD_CHARGE (payable); fully waived = cancelled
//   ledger: DEPOSIT (not "REQUIRED"), EXPENSE (fit-out), AGREEMENT_EXPENSE, ELECTRICITY; TAX rows are
//     the CRM's own TDS / GST checks and are not sent
//   payments (transactions) -> TENANT_PAYMENT / LANDLORD_PAYMENT with their allocations (cash + TDS)
// A record that disappears (a regenerated schedule) is sent once more as cancelled.
const crypto = require("crypto");
const logger = require("../config/logger");
const Sync = require("../models/EnterpriseBillstackSync");
const Office = require("../models/EnterpriseOffice");
const Agreement = require("../models/EnterpriseAgreement");
const Tenant = require("../models/EnterpriseTenant");
const Owner = require("../models/EnterpriseOwner");
const Obligation = require("../models/EnterpriseObligation");
const Ledger = require("../models/EnterpriseLedgerEntry");
const Transaction = require("../models/EnterpriseTransaction");
const F = require("./enterpriseFinance.service");
const { configuredCompany, isBillstackEnabled } = require("../config/billstack");
const remote = require("./billstack.service");

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 100;
// Records dated before this are left to the accountant's own entries (the books already hold them).
const syncFrom = () => {
  const d = new Date(`${String(process.env.ENTERPRISE_BILLSTACK_FROM || "2026-12-01").slice(0, 10)}T00:00:00+05:30`);
  return Number.isNaN(d.getTime()) ? new Date("2026-12-01T00:00:00+05:30") : d;
};
const leadDays = () => Math.max(0, Math.min(60, Number(process.env.ENTERPRISE_BILLSTACK_LEAD_DAYS || 7)));
// Calendar dates as India reads them (a date saved as IST midnight is the previous day in UTC).
const IST_MS = 330 * 60 * 1000;
const iso = (d) => (d && !Number.isNaN(new Date(d).getTime()) ? new Date(new Date(d).getTime() + IST_MS).toISOString().slice(0, 10) : "");
const r2 = (v) => Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
const stable = (value) => {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(",")}}`;
  return JSON.stringify(value ?? null);
};
const fingerprint = (item) => crypto.createHash("sha256").update(stable({ ...item, updatedAt: null })).digest("hex");
const officeName = (o) => [o?.name, o?.unit].filter(Boolean).join(" – ") || o?.officeCode || "Office";

const tenantParty = (t) => (t ? {
  side: "TENANT", id: String(t._id), name: t.legalName || t.tradeName || "", gstin: t.gstin || "", pan: t.pan || "",
  address: t.registeredAddress || t.businessAddress || "",
  email: (t.contacts || []).find((c) => c.email)?.email || "", phone: (t.contacts || []).find((c) => c.phone)?.phone || "",
} : { side: "TENANT", name: "" });
const ownerParty = (o) => (o ? {
  side: "OWNER", id: String(o._id), name: o.entityName || o.name || "", gstin: o.gstin || "", pan: o.pan || "", address: o.address || "",
  email: o.email || (o.contacts || []).find((c) => c.email)?.email || "", phone: o.phone || (o.contacts || []).find((c) => c.phone)?.phone || "",
} : { side: "OWNER", name: "" });

/** Everything about the company's offices the items need, in one read. */
const loadContext = async (companyId) => {
  const [offices, agreements, tenants, owners] = await Promise.all([
    Office.find({ companyId }).lean(), Agreement.find({ companyId }).lean(), Tenant.find({ companyId }).lean(), Owner.find({ companyId }).lean(),
  ]);
  const byId = (rows) => new Map(rows.map((row) => [String(row._id), row]));
  return { offices: byId(offices), agreements: byId(agreements), tenants: byId(tenants), owners: byId(owners) };
};

const partyFor = (ctx, { office, agreementId, side }) => {
  const agreement = ctx.agreements.get(String(agreementId || "")) || ctx.agreements.get(String((side === "OWNER" ? office?.ownerAgreementId : office?.tenantAgreementId) || ""));
  const party = side === "OWNER" ? ownerParty(ctx.owners.get(String(agreement?.enterpriseOwnerId || ""))) : tenantParty(ctx.tenants.get(String(agreement?.tenantId || "")));
  return { agreement, party };
};
const officeRef = (office) => ({ id: String(office._id), code: office.officeCode || "", name: officeName(office) });
const agreementRef = (agreement) => (agreement ? { id: String(agreement._id), code: agreement.agreementCode || "" } : { id: "", code: "" });

const obligationItem = (ctx, ob) => {
  const office = ctx.offices.get(String(ob.officeId));
  if (!office) return null;
  const side = ob.direction === "RECEIVABLE" ? "TENANT" : "OWNER";
  const { agreement, party } = partyFor(ctx, { office, agreementId: ob.agreementId, side });
  const view = F.obligationView(ob);
  const gross = Number(ob.gross) || 0;
  const tax = Number(ob.taxAmount) || 0;
  const gstPercent = agreement?.gstApplicable === false ? 0 : (agreement?.gstPercent ?? (gross > 0 && tax > 0 ? r2((tax / gross) * 100) : null));
  const notes = [
    view.adjusted > 0 ? `Adjusted / waived in the CRM: ${view.adjusted} (${(ob.adjustments || []).map((a) => a.reason).filter(Boolean).join("; ").slice(0, 200)})` : "",
    ob.disputed ? `Disputed: ${ob.disputeReason || ""}` : "",
    ob.notes || "",
  ].filter(Boolean).join(" | ").slice(0, 500);
  return {
    ref: { type: "OBLIGATION", id: String(ob._id) },
    kind: ob.direction === "RECEIVABLE" ? "TENANT_CHARGE" : "LANDLORD_CHARGE",
    cancelled: view.status === "WAIVED_ADJUSTED",
    updatedAt: ob.updatedAt,
    office: officeRef(office), agreement: agreementRef(agreement), party,
    charge: {
      type: ob.chargeType || "OTHER", label: ob.label || "", periodStart: iso(ob.periodStart), periodEnd: iso(ob.periodEnd), dueDate: iso(ob.dueDate),
      amount: r2(gross), gstAmount: r2(tax), gstPercent, tdsPercent: agreement?.tdsPercent ?? null, tdsExpected: r2(ob.tdsExpected), billReference: ob.billReference || "",
    },
    notes,
  };
};

const COST_TYPE = { REGISTRATION: "REGISTRATION", STAMP_DUTY: "STAMP_DUTY", LEGAL_FEES: "LEGAL_FEES" };
const ledgerItem = (ctx, entry) => {
  const office = ctx.offices.get(String(entry.officeId));
  if (!office) return null;
  const base = { ref: { type: "LEDGER", id: String(entry._id) }, updatedAt: entry.updatedAt, office: officeRef(office), notes: (entry.notes || entry.reason || "").slice(0, 500) };
  if (entry.kind === "DEPOSIT") {
    if (!["COLLECTED", "PAID", "REFUND", "DEDUCTION", "ADJUSTMENT"].includes(entry.entryType)) return null;
    const { agreement, party } = partyFor(ctx, { office, agreementId: entry.agreementId, side: entry.side });
    return { ...base, kind: "DEPOSIT", agreement: agreementRef(agreement), party, deposit: { entryType: entry.entryType, amount: r2(entry.amount), date: iso(entry.date), mode: entry.mode || "BANK_TRANSFER", reference: entry.reference || "", expectedSettlementDate: iso(entry.expectedSettlementDate) } };
  }
  const cost = (type, extra = {}) => ({
    ...base, kind: "OFFICE_COST", party: { name: entry.vendor || entry.provider || "" },
    cost: { type, amount: r2(entry.amount), date: iso(entry.date), dueDate: iso(entry.dueDate), amountPaid: r2(entry.amountPaid), paymentDate: iso(entry.paymentDate), vendor: entry.vendor || entry.provider || "", billNumber: entry.reference || "", ...extra },
  });
  if (entry.kind === "EXPENSE") return cost("FIT_OUT", { label: `Fit-out: ${String(entry.category || "other").replace(/_/g, " ").toLowerCase()}`, details: entry.equipmentDetails || "" });
  if (entry.kind === "AGREEMENT_EXPENSE") return cost(COST_TYPE[entry.expenseType] || "OTHER", { label: String(entry.expenseType || "Agreement cost").replace(/_/g, " ").toLowerCase() });
  if (entry.kind === "ELECTRICITY") return cost("ELECTRICITY", { label: "Electricity", billingMonth: iso(entry.billingMonth).slice(0, 7) });
  return null; // TAX: the CRM's own TDS / GST checks
};

const transactionItem = (ctx, tx, obligationsById) => {
  const office = ctx.offices.get(String(tx.officeId));
  if (!office) return null;
  const side = tx.direction === "RECEIVABLE" ? "TENANT" : "OWNER";
  const firstOb = (tx.allocations || []).map((a) => obligationsById.get(String(a.obligationId))).find(Boolean);
  const { agreement, party } = partyFor(ctx, { office, agreementId: firstOb?.agreementId, side });
  return {
    ref: { type: "TRANSACTION", id: String(tx._id) },
    kind: tx.direction === "RECEIVABLE" ? "TENANT_PAYMENT" : "LANDLORD_PAYMENT",
    updatedAt: tx.updatedAt, office: officeRef(office), agreement: agreementRef(agreement), party,
    payment: {
      date: iso(tx.date), amount: r2(tx.amount), tdsAmount: r2(tx.tdsAmount), mode: tx.mode || "BANK_TRANSFER", reference: tx.reference || tx.bankReference || "",
      allocations: (tx.allocations || []).map((a) => ({ ref: { type: "OBLIGATION", id: String(a.obligationId) }, cash: r2(a.cash), tds: r2(a.tds) })),
    },
    notes: (tx.notes || "").slice(0, 500),
  };
};

/** The items for one company as they stand today (pure reads). */
const buildItems = async ({ companyId, today = new Date() }) => {
  const ctx = await loadContext(companyId);
  const horizon = new Date(today.getTime() + leadDays() * DAY_MS);
  const from = syncFrom();
  const [transactions, ledger] = await Promise.all([
    Transaction.find({ companyId, date: { $gte: from } }).lean(),
    Ledger.find({ companyId, kind: { $in: ["DEPOSIT", "EXPENSE", "AGREEMENT_EXPENSE", "ELECTRICITY"] }, date: { $gte: from } }).lean(),
  ]);
  const settledIds = transactions.flatMap((tx) => (tx.allocations || []).map((a) => a.obligationId));
  const obligations = await Obligation.find({
    companyId,
    $or: [{ dueDate: { $gte: from, $lte: horizon } }, { dueDate: { $gte: from }, periodStart: { $lte: today } }, { _id: { $in: settledIds } }],
  }).lean();
  const obligationsById = new Map(obligations.map((ob) => [String(ob._id), ob]));
  return [
    ...obligations.map((ob) => obligationItem(ctx, ob)),
    ...ledger.map((entry) => ledgerItem(ctx, entry)),
    ...transactions.map((tx) => transactionItem(ctx, tx, obligationsById)),
  ].filter(Boolean);
};

const labelOf = (item) => {
  if (item.charge) return `${item.charge.label || item.charge.type} ${item.charge.periodStart || item.charge.dueDate}`.trim();
  if (item.deposit) return `Deposit ${item.deposit.entryType.toLowerCase()} ${item.deposit.date}`;
  if (item.cost) return `${item.cost.label || item.cost.type} ${item.cost.billingMonth || item.cost.date}`.trim();
  return `Payment ${item.payment?.date || ""}`.trim();
};
const amountOf = (item) => r2(item.charge?.amount ?? item.deposit?.amount ?? item.cost?.amount ?? item.payment?.amount ?? 0);

/** Records which items are new or changed (and which disappeared), so the sender only sends those. */
const planSync = async ({ companyId, items, now = new Date() }) => {
  const rows = await Sync.find({ companyId }).lean();
  const byKey = new Map(rows.map((row) => [`${row.refType}:${row.refId}`, row]));
  const seen = new Set();
  let queued = 0;
  for (const item of items) {
    const key = `${item.ref.type}:${item.ref.id}`;
    seen.add(key);
    const hash = fingerprint(item);
    const row = byKey.get(key);
    if (row && row.fingerprint === hash) continue;
    // eslint-disable-next-line no-await-in-loop
    await Sync.updateOne(
      { companyId, refType: item.ref.type, refId: item.ref.id },
      { $set: { officeId: item.office.id, kind: item.kind, label: labelOf(item), amount: amountOf(item), payload: item, fingerprint: hash, status: "PENDING", attempts: 0, nextTryAt: now, lastError: "", cancelled: Boolean(item.cancelled) } },
      { upsert: true },
    );
    queued += 1;
  }
  for (const row of rows) {
    if (seen.has(`${row.refType}:${row.refId}`) || row.cancelled || !row.payload || row.status === "PENDING") continue;
    // Gone from the CRM (a regenerated schedule): tell BillStack once.
    const item = { ...row.payload, cancelled: true };
    // eslint-disable-next-line no-await-in-loop
    await Sync.updateOne({ _id: row._id }, { $set: { payload: item, fingerprint: fingerprint(item), status: "PENDING", attempts: 0, nextTryAt: now, cancelled: true } });
    queued += 1;
  }
  return queued;
};

/** Sends what is waiting, 100 at a time. A failed row retries with back-off. */
const sendPending = async ({ companyId, now = new Date() }) => {
  let sent = 0;
  let failed = 0;
  for (let round = 0; round < 20; round += 1) {
    // eslint-disable-next-line no-await-in-loop
    const rows = await Sync.find({ companyId, status: { $in: ["PENDING", "FAILED"] }, nextTryAt: { $lte: now } }).sort({ refType: 1, createdAt: 1 }).limit(BATCH).lean();
    if (!rows.length) break;
    let results;
    try {
      // eslint-disable-next-line no-await-in-loop
      results = await remote.sendEnterpriseItems(companyId, rows.map((row) => row.payload));
    } catch (error) {
      const retryIn = Math.min(60, 2 ** Math.min(rows[0].attempts || 0, 6)) * 60 * 1000;
      // eslint-disable-next-line no-await-in-loop
      await Sync.updateMany({ _id: { $in: rows.map((row) => row._id) } }, { $set: { status: "FAILED", lastError: String(error.message).slice(0, 300), nextTryAt: new Date(now.getTime() + retryIn) }, $inc: { attempts: 1 } });
      return { sent, failed: failed + rows.length, error: error.message };
    }
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const result = Array.isArray(results) ? results[i] : null;
      if (result?.ok) {
        // eslint-disable-next-line no-await-in-loop
        await Sync.updateOne({ _id: row._id, fingerprint: row.fingerprint }, { $set: { status: "SENT", sentAt: now, lastError: "", books: { status: result.status || "", type: result.posted?.type || "", number: result.posted?.number || "", changedAfterPosting: Boolean(result.changedAfterPosting), checkedAt: now } } });
        sent += 1;
      } else {
        // A row BillStack refuses (missing tenant on the agreement, ...) waits for the record to change, retried daily.
        // eslint-disable-next-line no-await-in-loop
        await Sync.updateOne({ _id: row._id }, { $set: { status: "FAILED", lastError: String(result?.error || "No answer for this row").slice(0, 300), nextTryAt: new Date(now.getTime() + DAY_MS) }, $inc: { attempts: 1 } });
        failed += 1;
      }
    }
  }
  return { sent, failed };
};

/** Reads back the invoice / bill numbers for records not yet posted (and flags changes after posting). */
const refreshBooks = async ({ companyId, now = new Date() }) => {
  const rows = await Sync.find({ companyId, status: "SENT", $or: [{ "books.status": { $ne: "POSTED" } }, { "books.changedAfterPosting": true }, { "books.checkedAt": { $lt: new Date(now.getTime() - DAY_MS) } }] }).limit(500).lean();
  if (!rows.length) return 0;
  const results = await remote.enterpriseStatus(companyId, rows.map((row) => ({ type: row.refType, id: row.refId })));
  let changed = 0;
  for (const result of Array.isArray(results) ? results : []) {
    const row = rows.find((r) => r.refType === result?.ref?.type && r.refId === result?.ref?.id);
    if (!row) continue;
    if (!result.ok) {
      // BillStack has no record of it (its data was restored from an older backup ...): send it again.
      // eslint-disable-next-line no-await-in-loop
      if (result.error === "Not received") await Sync.updateOne({ _id: row._id }, { $set: { status: "PENDING", attempts: 0, nextTryAt: now } });
      continue;
    }
    const books = { status: result.status || "", type: result.posted?.type || "", number: result.posted?.number || "", changedAfterPosting: Boolean(result.changedAfterPosting), checkedAt: now };
    if (books.status !== row.books?.status || books.number !== row.books?.number || books.changedAfterPosting !== row.books?.changedAfterPosting) changed += 1;
    // eslint-disable-next-line no-await-in-loop
    await Sync.updateOne({ _id: row._id }, { $set: { books } });
  }
  return changed;
};

/** One full pass for the company BillStack is bound to. Never throws. */
const runSync = async ({ now = new Date() } = {}) => {
  const companyId = configuredCompany();
  if (!companyId || !isBillstackEnabled(companyId)) return { skipped: "BillStack is not configured" };
  try {
    const items = await buildItems({ companyId, today: now });
    const queued = await planSync({ companyId, items, now });
    const result = await sendPending({ companyId, now });
    const posted = await refreshBooks({ companyId, now }).catch((error) => { logger.warn({ error: error.message, message: "BillStack enterprise status read failed" }); return 0; });
    return { queued, ...result, statusChanges: posted };
  } catch (error) {
    logger.error({ error: error.message, message: "Enterprise BillStack sync failed" });
    return { error: error.message };
  }
};

const BOOK_WORD = { INVOICE: "Invoice", EXPENSE: "Bill", FIXED_ASSET: "Asset", DEPOSIT: "Deposit", PAYMENT: "Receipt" };
/** For the office page: each record's place in the books. */
const officeBooks = async ({ companyId, officeId }) => {
  const rows = await Sync.find({ companyId, officeId }).sort({ updatedAt: -1 }).limit(300).lean();
  return rows.map((row) => ({
    refType: row.refType, refId: row.refId, kind: row.kind, label: row.label, amount: row.amount, cancelled: row.cancelled,
    sync: row.status, lastError: row.lastError, sentAt: row.sentAt,
    books: row.books?.status === "POSTED" ? `${BOOK_WORD[row.books.type] || "Posted"} ${row.books.number}`.trim() : row.books?.status === "SKIPPED" ? "Skipped by the accountant" : row.status === "SENT" ? "Waiting for the accountant" : row.status === "FAILED" ? "Not sent" : "Queued",
    changedAfterPosting: Boolean(row.books?.changedAfterPosting),
  }));
};

const startWorker = () => {
  if (String(process.env.ENTERPRISE_BILLSTACK_SYNC || "true").toLowerCase() === "false") return;
  const companyId = configuredCompany();
  if (!companyId) return;
  const intervalMs = Math.max(2 * 60 * 1000, Number(process.env.ENTERPRISE_BILLSTACK_SYNC_INTERVAL_MS) || 10 * 60 * 1000);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const result = await runSync();
      if (result.queued || result.sent || result.failed || result.statusChanges) logger.info({ ...result, message: "Enterprise BillStack sync" });
    } finally { running = false; }
  };
  const timer = setInterval(tick, intervalMs);
  if (typeof timer.unref === "function") timer.unref();
  setTimeout(tick, 30 * 1000).unref?.();
};

module.exports = { buildItems, planSync, sendPending, refreshBooks, runSync, officeBooks, startWorker, obligationItem, ledgerItem, transactionItem, fingerprint };
