const express = require("express");
const authMiddleware = require("../middleware/auth.middleware");
const companyMiddleware = require("../middleware/company.middleware");
const { checkRoleOrPageAccess, requirePageAccess, requirePageActionForMethod } = require("../middleware/pageAccess.middleware");
const { writeLimiter } = require("../middleware/rateLimit.middleware");
const { writeAuditLog } = require("../services/auditLog.service");
const ent = require("../services/enterprise.service");
const E = require("../constants/enterprise.constants");

/*
 * Enterprise leasing (Developmental Updates Oct 2026 - Update 02). Admin and
 * Manager by default; anyone else only with the "enterprise" page granted.
 * Verifying documents, waiving amounts and changing checklists are checked
 * again inside the service, so a page grant alone never allows them.
 */
const router = express.Router();
router.use(authMiddleware.protect);
router.use(companyMiddleware.requireCompanyContext);
router.use(checkRoleOrPageAccess(E.ENTERPRISE_ROLES, "enterprise"));
router.use(requirePageAccess("enterprise"));
router.use(requirePageActionForMethod("enterprise"));

const send = (fn, status = 200) => async (req, res) => {
  try {
    return res.status(status).json(await fn(req));
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });
    if (error.name === "ValidationError" || error.name === "CastError") return res.status(400).json({ message: error.message });
    if (error.code === 11000) return res.status(409).json({ message: "That record already exists" });
    req.log?.error?.(error);
    return res.status(500).json({ message: "Something went wrong in Enterprise Leasing" });
  }
};
const audit = (req, action, entityType, entityId, metadata = {}) => writeAuditLog({ companyId: req.user.companyId, actor: req.user, action, entityType, entityId, metadata, req }).catch(() => {});
/*
 * Sensitive KYC files (3): users who may not open client documents get the
 * list and statuses but no file links. The file route refuses them too, and
 * every download is logged there.
 */
const { canDownloadClientDocuments } = require("../services/documentAccess.service");
const redactFiles = (user, data) => {
  if (canDownloadClientDocuments(user)) return data;
  const strip = (v) => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === "object" && !(v instanceof Date) && !(v?._bsontype)) {
      const out = {};
      Object.entries(v).forEach(([k, x]) => { out[k] = k === "url" && typeof x === "string" && x.includes("enterprise-documents") ? "" : strip(x); });
      return out;
    }
    return v;
  };
  return strip(JSON.parse(JSON.stringify(data)));
};
const today = (req) => (req.query.asOf && !Number.isNaN(new Date(req.query.asOf).getTime()) ? new Date(req.query.asOf) : new Date());

router.get("/meta", (req, res) => res.json({
  operationalStatuses: E.OPERATIONAL_STATUSES, fitOutStatuses: E.FIT_OUT_STATUSES, agreementStatuses: E.AGREEMENT_STATUSES,
  entityTypes: E.ENTITY_TYPES, tenantContactRoles: E.TENANT_CONTACT_ROLES, ownerContactRoles: E.OWNER_CONTACT_ROLES, maintenanceMethods: E.MAINTENANCE_METHODS,
  chargeTypes: E.CHARGE_TYPES, chargeFrequencies: E.CHARGE_FREQUENCIES, escalationMethods: E.ESCALATION_METHODS,
  paymentModes: E.PAYMENT_MODES, depositEntryTypes: E.DEPOSIT_ENTRY_TYPES, expenseCategories: E.EXPENSE_CATEGORIES,
  documentStatuses: E.DOCUMENT_STATUSES, documentCategories: E.DOCUMENT_CATEGORIES, alertWindows: E.ALERT_WINDOWS,
  holdingStatuses: E.HOLDING_STATUSES, agreementExpenseTypes: E.AGREEMENT_EXPENSE_TYPES, electricityBillingTypes: E.ELECTRICITY_BILLING_TYPES,
  taxTypes: E.TAX_TYPES, taxStatuses: E.TAX_STATUSES, noticeStatuses: E.NOTICE_STATUSES, upcomingVacancyDays: E.UPCOMING_VACANCY_DAYS,
  canManage: E.ENTERPRISE_ROLES.includes(String(req.user.role).toUpperCase()), isAdmin: String(req.user.role).toUpperCase() === "ADMIN",
}));

/* ---- dashboard, report ---- */
router.get("/dashboard", send((req) => ent.dashboard({ user: req.user, query: req.query, today: today(req) })));
router.get("/report", send(async (req) => {
  const out = await ent.report({ user: req.user, query: req.query, today: today(req) });
  await audit(req, "ENTERPRISE_REPORT_EXPORTED", "EnterpriseOffice", req.query.officeId || "all", { from: req.query.from || null, to: req.query.to || null });
  return out;
}));

/* ---- buildings (one building, many units) and occupancy history ---- */
router.get("/buildings", send((req) => ent.listBuildings({ companyId: req.user.companyId })));
// Edit a building once; its name and address change on every unit in it.
router.patch("/buildings/:id", writeLimiter, send(async (req) => {
  const out = await ent.updateBuildingForUnits({ user: req.user, id: req.params.id, body: req.body || {} });
  await audit(req, "ENTERPRISE_BUILDING_UPDATED", "Building", out.building._id, { units: out.units, fields: Object.keys(req.body || {}) });
  return out;
}));
router.get("/occupancy", send((req) => ent.occupancyHistory({ user: req.user, query: req.query, today: today(req) })));

/* ---- offices ---- */
router.get("/offices", send((req) => ent.listOffices({ user: req.user, today: today(req) })));
router.get("/agreements", send((req) => ent.listAgreements({ companyId: req.user.companyId })));
router.post("/offices", writeLimiter, send(async (req) => {
  const office = await ent.createOffice({ user: req.user, body: req.body || {} });
  await audit(req, "ENTERPRISE_OFFICE_CREATED", "EnterpriseOffice", office._id, { officeCode: office.officeCode, name: office.name });
  return { office };
}, 201));
router.get("/offices/:id", send((req) => ent.officeDetail({ user: req.user, id: req.params.id, today: today(req) })));
router.patch("/offices/:id", writeLimiter, send(async (req) => {
  const office = await ent.updateOffice({ user: req.user, id: req.params.id, body: req.body || {} });
  await audit(req, "ENTERPRISE_OFFICE_UPDATED", "EnterpriseOffice", office._id, { fields: Object.keys(req.body || {}) });
  return { office };
}));

/* ---- BillStack (the books): where each charge, deposit, cost and payment of the office stands ---- */
router.get("/offices/:id/books", send(async (req) => {
  const office = await require("../models/EnterpriseOffice").findOne({ _id: req.params.id, companyId: req.user.companyId }).select("_id").lean().catch(() => null);
  if (!office) throw new ent.EnterpriseError(404, "Enterprise office not found");
  const { isBillstackEnabled } = require("../config/billstack");
  const enabled = isBillstackEnabled(req.user.companyId);
  return { enabled, rows: enabled ? await require("../services/enterpriseBillstack.service").officeBooks({ companyId: req.user.companyId, officeId: office._id }) : [] };
}));
// Send to BillStack now (it also runs on its own every 10 minutes).
router.post("/books/sync", writeLimiter, send(async (req) => {
  if (!E.ENTERPRISE_ROLES.includes(String(req.user.role).toUpperCase())) throw new ent.EnterpriseError(403, "Only Admin or Manager can send to BillStack");
  const { configuredCompany } = require("../config/billstack");
  if (String(configuredCompany() || "") !== String(req.user.companyId)) throw new ent.EnterpriseError(409, "BillStack is not set up for this company");
  const result = await require("../services/enterpriseBillstack.service").runSync();
  await audit(req, "ENTERPRISE_BILLSTACK_SYNC", "EnterpriseOffice", null, { sent: result.sent || 0, failed: result.failed || 0 });
  return result;
}));

/* ---- Enterprise owner directory (independent from CRM Owner Database) ---- */
router.get("/owners", send(async (req) => ({ owners: await require("../models/EnterpriseOwner").find({ companyId: req.user.companyId }).sort({ name: 1 }).lean() })));
router.post("/owners", writeLimiter, send(async (req) => {
  const owner = await ent.createEnterpriseOwner({ user: req.user, body: req.body || {} });
  await audit(req, "ENTERPRISE_OWNER_CREATED", "EnterpriseOwner", owner._id, { ownerCode: owner.ownerCode, name: owner.name });
  return { owner };
}, 201));
// One owner / tenant with everything linked to them (Enhancement Nov 2026).
router.get("/owners/:id/detail", send(async (req) => redactFiles(req.user, await ent.partyDetail({ user: req.user, kind: "owner", id: req.params.id, today: today(req) }))));
router.get("/tenants/:id/detail", send(async (req) => redactFiles(req.user, await ent.partyDetail({ user: req.user, kind: "tenant", id: req.params.id, today: today(req) }))));
// Landlord KYC (PAN, Aadhaar, company documents). Files stay in the protected folder; downloads are logged.
router.get("/owners/:id/kyc", send(async (req) => {
  const owner = await require("../models/EnterpriseOwner").findOne({ _id: req.params.id, companyId: req.user.companyId }).lean();
  if (!owner) throw new ent.EnterpriseError(404, "Enterprise Owner not found");
  await audit(req, "ENTERPRISE_OWNER_KYC_VIEWED", "EnterpriseOwner", owner._id, {});
  return redactFiles(req.user, await ent.ownerKyc({ companyId: req.user.companyId, owner }));
}));
router.patch("/owners/:id", writeLimiter, send(async (req) => {
  const owner = await ent.updateEnterpriseOwner({ user: req.user, id: req.params.id, body: req.body || {} });
  const changes = owner.$locals?.changes || [];
  if (changes.length) await audit(req, "ENTERPRISE_OWNER_UPDATED", "EnterpriseOwner", owner._id, { changes });
  return { owner };
}));

/* ---- agreements ---- */
router.post("/offices/:id/agreements", writeLimiter, send(async (req) => {
  const out = await ent.createAgreement({ user: req.user, officeId: req.params.id, body: req.body || {} });
  await audit(req, "ENTERPRISE_AGREEMENT_CREATED", "EnterpriseAgreement", out.agreement._id, { side: out.agreement.side, code: out.agreement.agreementCode });
  return out;
}, 201));
router.patch("/agreements/:id", writeLimiter, send(async (req) => {
  const out = await ent.updateAgreement({ user: req.user, id: req.params.id, body: req.body || {} });
  await audit(req, "ENTERPRISE_AGREEMENT_AMENDED", "EnterpriseAgreement", out.agreement._id, { changes: out.changes, schedule: out.schedule });
  return out;
}));

/* ---- notice period and ending an occupancy ---- */
router.get("/operator", send(async (req) => ({ operator: await ent.getOperator(req.user.companyId) })));
router.patch("/operator", writeLimiter, send(async (req) => {
  const out = await ent.updateOperator({ user: req.user, body: req.body || {} });
  await audit(req, "ENTERPRISE_OPERATOR_UPDATED", "Company", req.user.companyId, { before: out.before, after: out.operator });
  return { operator: out.operator };
}));
router.post("/agreements/:id/renew", writeLimiter, send(async (req) => {
  const out = await ent.renewAgreement({ user: req.user, id: req.params.id, body: req.body || {} });
  await audit(req, "ENTERPRISE_AGREEMENT_RENEWED", "EnterpriseAgreement", out.agreement._id, { renewalOf: out.renewed._id, code: out.agreement.agreementCode });
  return { agreement: out.agreement, renewed: out.renewed };
}));
router.post("/agreements/:id/notice", writeLimiter, send(async (req) => {
  const agreement = await ent.recordNotice({ user: req.user, agreementId: req.params.id, body: req.body || {}, today: today(req) });
  await audit(req, req.body?.withdraw ? "ENTERPRISE_NOTICE_WITHDRAWN" : "ENTERPRISE_NOTICE_RECORDED", "EnterpriseAgreement", agreement._id, { notice: agreement.notice });
  return { agreement };
}));
router.post("/offices/:id/end-occupancy", writeLimiter, send(async (req) => {
  const out = await ent.endOccupancy({ user: req.user, officeId: req.params.id, body: req.body || {} });
  await audit(req, "ENTERPRISE_OCCUPANCY_ENDED", "EnterpriseAgreement", out.agreement._id, { officeId: out.office._id, vacatingDate: out.agreement.vacatingDate, reason: out.agreement.occupancyEndReason });
  return out;
}));

/* ---- tenants ---- */
router.get("/tenants", send(async (req) => ({ tenants: await require("../models/EnterpriseTenant").find({ companyId: req.user.companyId }).sort({ legalName: 1 }).lean() })));
router.post("/tenants", writeLimiter, send(async (req) => {
  const tenant = await ent.createTenant({ user: req.user, body: req.body || {} });
  await audit(req, "ENTERPRISE_TENANT_CREATED", "EnterpriseTenant", tenant._id, { legalName: tenant.legalName });
  return { tenant };
}, 201));
router.patch("/tenants/:id", writeLimiter, send(async (req) => ({ tenant: await ent.updateTenant({ user: req.user, id: req.params.id, body: req.body || {} }) })));
router.get("/tenants/:id/checklist", send(async (req) => {
  const tenant = await require("../models/EnterpriseTenant").findOne({ _id: req.params.id, companyId: req.user.companyId }).lean();
  if (!tenant) throw new ent.EnterpriseError(404, "Tenant not found");
  return ent.tenantChecklist({ companyId: req.user.companyId, tenant, agreementId: req.query.agreementId || null });
}));

/* ---- document checklists (Admin edits; everyone with the page reads) ---- */
router.get("/checklists", send(async (req) => ({ checklists: await Promise.all(E.ENTITY_TYPES.map((t) => ent.checklistFor(req.user.companyId, t))) })));
router.put("/checklists/:entityType", writeLimiter, send(async (req) => {
  const out = await ent.saveChecklist({ user: req.user, entityType: req.params.entityType, body: req.body || {} });
  await audit(req, "ENTERPRISE_CHECKLIST_UPDATED", "EnterpriseChecklist", out._id, { entityType: out.entityType, items: out.items.length });
  return { checklist: out };
}));

/* ---- documents ---- */
router.get("/documents", send((req) => ent.listDocuments({ companyId: req.user.companyId })));
router.post("/documents", writeLimiter, send(async (req) => {
  const doc = await ent.uploadDocument({ user: req.user, body: req.body || {} });
  await audit(req, "ENTERPRISE_DOCUMENT_UPLOADED", "EnterpriseDocument", doc._id, { label: doc.label, version: doc.versions.length });
  return { document: doc };
}, 201));
router.patch("/documents/:id/status", writeLimiter, send(async (req) => {
  const doc = await ent.reviewDocument({ user: req.user, id: req.params.id === "new" ? null : req.params.id, body: req.body || {}, rowContext: req.body?.row || null });
  await audit(req, "ENTERPRISE_DOCUMENT_REVIEWED", "EnterpriseDocument", doc._id, { status: doc.status });
  return { document: doc };
}));

/* ---- payables / receivables ---- */
router.post("/offices/:id/obligations", writeLimiter, send(async (req) => ({ obligation: await ent.createObligation({ user: req.user, officeId: req.params.id, body: req.body || {} }) }), 201));
router.post("/obligations/:id/recover", writeLimiter, send(async (req) => ({ obligation: await ent.recoverFromTenant({ user: req.user, obligationId: req.params.id, body: req.body || {} }) }), 201));
router.post("/obligations/:id/promise", writeLimiter, send(async (req) => ({ obligation: await ent.addPromise({ user: req.user, id: req.params.id, body: req.body || {} }) })));
router.post("/obligations/:id/follow-up", writeLimiter, send(async (req) => ({ obligation: await ent.addFollowUp({ user: req.user, id: req.params.id, body: req.body || {} }) })));
router.post("/obligations/:id/dispute", writeLimiter, send(async (req) => ({ obligation: await ent.setDispute({ user: req.user, id: req.params.id, body: req.body || {} }) })));
router.post("/obligations/:id/adjust", writeLimiter, send(async (req) => {
  const ob = await ent.addAdjustment({ user: req.user, id: req.params.id, body: req.body || {} });
  await audit(req, "ENTERPRISE_AMOUNT_ADJUSTED", "EnterpriseObligation", ob._id, { amount: req.body?.amount, reason: req.body?.reason });
  return { obligation: ob };
}));

/* ---- payments ---- */
router.post("/offices/:id/transactions", writeLimiter, send(async (req) => {
  const tx = await ent.recordTransaction({ user: req.user, officeId: req.params.id, body: req.body || {} });
  await audit(req, "ENTERPRISE_PAYMENT_RECORDED", "EnterpriseTransaction", tx._id, { direction: tx.direction, amount: tx.amount, tds: tx.tdsAmount });
  return { transaction: tx };
}, 201));
router.post("/transactions/:id/allocate", writeLimiter, send(async (req) => ({ transaction: await ent.allocateTransaction({ user: req.user, id: req.params.id, body: req.body || {} }) })));

/* ---- deposits and fit-out ---- */
router.post("/offices/:id/ledger", writeLimiter, send(async (req) => {
  const row = await ent.addLedgerEntry({ user: req.user, officeId: req.params.id, body: req.body || {} });
  const action = { DEPOSIT: "ENTERPRISE_DEPOSIT_ENTRY", EXPENSE: "ENTERPRISE_FITOUT_EXPENSE", AGREEMENT_EXPENSE: "ENTERPRISE_AGREEMENT_EXPENSE", ELECTRICITY: "ENTERPRISE_ELECTRICITY_BILL", TAX: "ENTERPRISE_TAX_RECORD" }[row.kind];
  await audit(req, action, "EnterpriseLedgerEntry", row._id, { amount: row.amount, entryType: row.entryType || row.category || row.expenseType || row.taxType });
  return { entry: row };
}, 201));
router.patch("/ledger/:id", writeLimiter, send(async (req) => {
  const entry = await ent.updateExpense({ user: req.user, id: req.params.id, body: req.body || {} });
  await audit(req, "ENTERPRISE_LEDGER_UPDATED", "EnterpriseLedgerEntry", entry._id, { fields: Object.keys(req.body || {}) });
  return { entry };
}));

/* ---- receipts / bills / proof on a payment or ledger entry ---- */
router.post("/attachments", writeLimiter, send(async (req) => {
  const body = req.body || {};
  const row = await ent.addAttachment({ user: req.user, target: body.target, id: body.id, body });
  await audit(req, "ENTERPRISE_PROOF_ATTACHED", body.target === "transaction" ? "EnterpriseTransaction" : "EnterpriseLedgerEntry", row._id, { name: body.name || "" });
  return { record: row };
}, 201));

/* ---- reminders ---- */
router.get("/reminders", send((req) => ent.listReminders({ user: req.user, query: req.query })));
router.post("/reminders/:id/done", writeLimiter, send(async (req) => ({ reminder: await ent.markReminderDone({ user: req.user, id: req.params.id, body: req.body || {} }) })));
// Run the reminder check now (it also runs on its own every hour).
router.post("/reminders/run", writeLimiter, send(async (req) => {
  if (!E.ENTERPRISE_ROLES.includes(String(req.user.role).toUpperCase())) throw new ent.EnterpriseError(403, "Only Admin or Manager can run reminders");
  return ent.runReminders({ companyId: req.user.companyId, today: today(req) });
}));

module.exports = router;
