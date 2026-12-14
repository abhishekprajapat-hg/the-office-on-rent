/*
 * Enterprise leasing (Developmental Updates Oct 2026 - Update 02): offices,
 * the owner-side master lease and tenant-side agreements, tenants and their
 * contacts, expected payables / receivables, payments, deposits, fit-out,
 * documents, alerts and reports. The arithmetic lives in
 * enterpriseFinance.service.js; this file reads and writes records.
 */
const mongoose = require("mongoose");
const Office = require("../models/EnterpriseOffice");
const Agreement = require("../models/EnterpriseAgreement");
const Tenant = require("../models/EnterpriseTenant");
const EnterpriseOwner = require("../models/EnterpriseOwner");
const Company = require("../models/Company");
const Obligation = require("../models/EnterpriseObligation");
const Transaction = require("../models/EnterpriseTransaction");
const Ledger = require("../models/EnterpriseLedgerEntry");
const Doc = require("../models/EnterpriseDocument");
const Checklist = require("../models/EnterpriseChecklist");
const Reminder = require("../models/EnterpriseReminder");
const DbCounter = require("../models/DbCounter");
const Contact = require("../models/CrmContact");
const E = require("../constants/enterprise.constants");
const F = require("./enterpriseFinance.service");
const Files = require("./enterpriseFile.service");

class EnterpriseError extends Error {
  constructor(statusCode, message) { super(message); this.statusCode = statusCode; }
}

const text = (v, max = 300) => String(v ?? "").trim().slice(0, max);
const isId = (v) => mongoose.isValidObjectId(String(v || ""));
const has = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);
const enumOf = (value, allowed, label, fallback) => {
  const v = String(value ?? "").trim().toUpperCase();
  if (!v && fallback !== undefined) return fallback;
  if (!allowed.includes(v)) throw new EnterpriseError(400, `${label} must be one of ${allowed.join(", ")}`);
  return v;
};
const money = (v, label, { allowNull = true, max = 1e12 } = {}) => {
  if (v === "" || v === null || v === undefined) {
    if (allowNull) return null;
    throw new EnterpriseError(400, `${label} is required`);
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new EnterpriseError(400, `${label} must be 0 or more`);
  return F.round2(n);
};
const pct = (v, label) => {
  const n = money(v, label, { max: 100 });
  return n;
};
const dateOf = (v, label, { required = false } = {}) => {
  if (v === "" || v === null || v === undefined) {
    if (required) throw new EnterpriseError(400, `${label} is required`);
    return null;
  }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new EnterpriseError(400, `${label} is not a valid date`);
  return F.startOfDay(d);
};
const intOf = (v, label, max = 1200) => {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new EnterpriseError(400, `${label} must be a whole number`);
  return n;
};
const by = (user) => ({ by: user?._id || null, byName: user?.name || "" });
const isManager = (user) => E.ENTERPRISE_ROLES.includes(String(user?.role || "").toUpperCase());

const loadOffice = async (companyId, id) => {
  if (!isId(id)) throw new EnterpriseError(400, "Invalid office");
  const office = await Office.findOne({ _id: id, companyId });
  if (!office) throw new EnterpriseError(404, "Enterprise office not found");
  return office;
};

/* ------------------------------------------------------------ offices -- */

/* Units of one building group by this key: the building name, case and spacing ignored (2.2). */
const buildingKeyOf = (name) => String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 200);

const sanitizeOffice = (body = {}, { partial = false, requireAddress = true } = {}) => {
  const out = {};
  const take = (k) => !partial || has(body, k);
  if (take("name")) {
    out.name = text(body.name, 200);
    if (!out.name) throw new EnterpriseError(400, "Enter the building name");
    out.buildingKey = buildingKeyOf(out.name);
  }
  // Unit / suite is free text: letters and numbers both (607A, 807B) - 2.1.
  ["address", "floor", "unit", "areaBasis", "ownerConsentRef", "notes", "otherMonthlyExpenseNote"].forEach((k) => { if (take(k)) out[k] = text(body[k], k === "notes" ? 3000 : k === "address" ? 500 : k === "unit" ? 60 : 300); });
  if (!partial && requireAddress && !out.address) throw new EnterpriseError(400, "Enter the building address");
  if (take("electricityConnection")) out.electricityConnection = enumOf(body.electricityConnection, ["YES", "NO"], "Electricity connection", "");
  if (take("electricityConnectionCost")) out.electricityConnectionCost = money(body.electricityConnectionCost, "Electricity connection expense");
  if (out.electricityConnection === "YES") out.electricityConnectionCost = null;
  if (take("otherMonthlyExpense")) out.otherMonthlyExpense = money(body.otherMonthlyExpense, "Other monthly expenses") || 0;
  if (take("electricity")) {
    const e = body.electricity || {};
    const applicable = e.applicable === true || e.applicable === "true" || e.applicable === "YES";
    out.electricity = {
      applicable,
      billingType: applicable ? enumOf(e.billingType, E.ELECTRICITY_BILLING_TYPES, "Electricity billing type", "") : "",
      monthlyAmount: applicable ? money(e.monthlyAmount, "Monthly electricity amount") : null,
      provider: text(e.provider, 200),
      consumerNumber: text(e.consumerNumber, 60).toUpperCase(),
      portalUrl: /^https?:\/\//i.test(text(e.portalUrl, 300)) ? text(e.portalUrl, 300) : "",
    };
  }
  if (take("area")) out.area = money(body.area, "Area");
  if (take("fitOutBudget")) out.fitOutBudget = money(body.fitOutBudget, "Fit-out budget");
  if (take("fitOutBudgetLines")) {
    const seen = new Map();
    (Array.isArray(body.fitOutBudgetLines) ? body.fitOutBudgetLines : []).forEach((l) => {
      const category = enumOf(l?.category, E.EXPENSE_CATEGORIES, "Budget head", "");
      const amount = money(l?.amount, `${category || "Budget"} amount`);
      if (category && amount) seen.set(category, amount);
    });
    out.fitOutBudgetLines = [...seen].map(([category, amount]) => ({ category, amount }));
  }
  if (take("fitOutStatus")) out.fitOutStatus = enumOf(body.fitOutStatus, E.FIT_OUT_STATUSES, "Fit-out status", E.FIT_OUT_STATUSES[0]);
  if (take("operationalStatus")) out.operationalStatus = enumOf(body.operationalStatus, E.OPERATIONAL_STATUSES, "Operational status", E.OPERATIONAL_STATUSES[0]);
  ["fitOutStartDate", "fitOutExpectedEndDate", "fitOutActualEndDate"].forEach((k) => { if (take(k)) out[k] = dateOf(body[k], k); });
  if (take("buildingId")) {
    if (body.buildingId && !isId(body.buildingId)) throw new EnterpriseError(400, "Choose a valid building");
    out.buildingId = body.buildingId || null;
  }
  ["inventoryId", "assignedTo"].forEach((k) => {
    if (!take(k)) return;
    if (body[k] && !isId(body[k])) throw new EnterpriseError(400, `${k} is invalid`);
    out[k] = body[k] || null;
  });
  return out;
};

const checkOfficeLinks = async (companyId, clean, excludeId = null) => {
  if (clean.assignedTo && !(await require("../models/User").exists({ _id: clean.assignedTo, companyId }))) throw new EnterpriseError(400, "That employee isn't in this company");
  if (clean.inventoryId) {
    if (!(await require("../models/Inventory").exists({ _id: clean.inventoryId, companyId }))) throw new EnterpriseError(400, "That inventory unit doesn't exist");
    const taken = await Office.findOne({ companyId, inventoryId: clean.inventoryId, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }).select("officeCode name").lean();
    if (taken) throw new EnterpriseError(409, `That unit is already Enterprise office ${taken.officeCode} (${taken.name})`);
  }
};

/*
 * Change an office's status and keep the dates (8.2): the open period is
 * closed the day before the new one starts, so holding cost can use them.
 */
const setOfficeStatus = (office, status, user, { date = new Date(), note = "" } = {}) => {
  let day = F.startOfDay(date);
  const hist = office.statusHistory || [];
  if (!hist.length && office.operationalStatus) {
    hist.push({ status: office.operationalStatus, from: F.startOfDay(office.createdAt || day), to: null, byName: "" });
  }
  const open = hist.length ? hist[hist.length - 1] : null;
  // History runs forward: a back-dated change starts when the current status started.
  if (open && day < F.startOfDay(open.from)) day = F.startOfDay(open.from);
  if (open && open.status === status && !open.to) return false;
  if (open && !open.to) open.to = F.addDays(day, -1) < F.startOfDay(open.from) ? F.startOfDay(open.from) : F.addDays(day, -1);
  hist.push({ status, from: day, to: null, ...by(user), note: text(note, 300) });
  office.statusHistory = hist;
  office.operationalStatus = status;
  if (typeof office.markModified === "function") office.markModified("statusHistory");
  return true;
};

/*
 * One building, many units (2.2). A unit links to a Building record - the
 * one the Database module and Inventory already use. A chosen building gives
 * the unit its name and address; a typed name finds the building on file
 * with that name, or creates it. The unit keeps its own unit number and
 * office details.
 */
const resolveBuilding = async ({ user, clean }) => {
  const Building = require("../models/Building");
  let building = null;
  if (clean.buildingId) {
    building = await Building.findOne({ _id: clean.buildingId, companyId: user.companyId });
    if (!building) throw new EnterpriseError(404, "Building not found");
  } else if (clean.name) {
    const key = buildingKeyOf(clean.name);
    const candidates = await Building.find({ companyId: user.companyId, archived: { $ne: true } }).select("name aliases address").lean();
    const hit = candidates.find((b) => [b.name, ...(b.aliases || [])].some((n) => buildingKeyOf(n) === key));
    building = hit ? await Building.findById(hit._id) : null;
    if (!building) {
      if (!clean.address) throw new EnterpriseError(400, "Enter the building address");
      building = new Building({ companyId: user.companyId, name: clean.name, address: clean.address || "", createdBy: user._id, updatedBy: user._id, assignedTo: user._id });
      building.buildingCode = await DbCounter.nextCode(user.companyId, "BLD");
      await building.save();
    }
  }
  if (!building) return clean;
  // The building keeps one address; the first unit to give one fills it in.
  if (!building.address && clean.address) { building.address = clean.address; building.updatedBy = user._id; await building.save(); }
  return { ...clean, buildingId: building._id, name: building.name, address: building.address || clean.address || "", buildingKey: buildingKeyOf(building.name) };
};

/* Edit a building once: its name and address change on every unit in it (2.2). */
const updateBuildingForUnits = async ({ user, id, body = {}, skipOfficeId = null }) => {
  if (!isId(id)) throw new EnterpriseError(400, "Invalid building");
  const Building = require("../models/Building");
  const building = await Building.findOne({ _id: id, companyId: user.companyId });
  if (!building) throw new EnterpriseError(404, "Building not found");
  const name = has(body, "name") ? text(body.name, 200) : building.name;
  const address = has(body, "address") ? text(body.address, 500) : building.address;
  if (!name) throw new EnterpriseError(400, "Enter the building name");
  if (!address) throw new EnterpriseError(400, "Enter the building address");
  building.name = name; building.address = address; building.updatedBy = user._id;
  await building.save();
  const units = await Office.find({ companyId: user.companyId, buildingId: building._id, ...(skipOfficeId ? { _id: { $ne: skipOfficeId } } : {}) });
  for (const office of units) {
    const change = [office.name !== name ? `building name: ${office.name} -> ${name}` : "", office.address !== address ? "building address updated" : ""].filter(Boolean).join("; ");
    if (!change) continue;
    Object.assign(office, { name, address, buildingKey: buildingKeyOf(name) });
    office.history.push({ ...by(user), change });
    await office.save(); // eslint-disable-line no-await-in-loop
  }
  return { building, units: units.length };
};

/* Link offices saved before building records to the building on file with their name (or a new one). Safe to run again. */
/* Older owner-lease papers get their landlord link (4.4). Safe to run again. */
const linkLeaseDocsToOwners = async () => {
  const docs = await Doc.find({ scope: "AGREEMENT", ownerId: null, agreementId: { $ne: null } }).select("agreementId").lean();
  if (!docs.length) return 0;
  const owners = await Agreement.find({ _id: { $in: docs.map((d) => d.agreementId) }, side: "OWNER", enterpriseOwnerId: { $ne: null } }).select("enterpriseOwnerId").lean();
  for (const a of owners) await Doc.updateMany({ agreementId: a._id, ownerId: null }, { $set: { ownerId: a.enterpriseOwnerId } }); // eslint-disable-line no-await-in-loop
  return owners.length;
};

const linkOfficesToBuildings = async ({ companyId = null } = {}) => {
  await linkLeaseDocsToOwners();
  const filter = { buildingId: null, ...(companyId ? { companyId } : {}) };
  const offices = await Office.find(filter);
  let linked = 0;
  for (const office of offices) {
    const user = { companyId: office.companyId, _id: office.createdBy || null, name: "Building link" };
    // eslint-disable-next-line no-await-in-loop
    const out = await resolveBuilding({ user, clean: { name: office.name, address: office.address } });
    office.buildingId = out.buildingId; office.buildingKey = out.buildingKey;
    // eslint-disable-next-line no-await-in-loop
    await office.save();
    linked += 1;
  }
  return { linked };
};

const createOffice = async ({ user, body }) => {
  // A building on file brings its own address; a new building needs one typed.
  const clean = await resolveBuilding({ user, clean: sanitizeOffice(body, { requireAddress: false }) });
  if (!clean.address) throw new EnterpriseError(400, "Enter the building address");
  await checkOfficeLinks(user.companyId, clean);
  const office = new Office({ ...clean, companyId: user.companyId, createdBy: user._id, assignedTo: clean.assignedTo || user._id });
  office.officeCode = await DbCounter.nextCode(user.companyId, "ENT", 3);
  office.statusHistory = [{ status: office.operationalStatus, from: F.startOfDay(new Date()), to: null, ...by(user) }];
  office.history.push({ ...by(user), change: "Office created" });
  await office.save();
  return office;
};

const updateOffice = async ({ user, id, body }) => {
  const office = await loadOffice(user.companyId, id);
  let clean = sanitizeOffice(body, { partial: true });
  // Moving the unit to another building, or renaming it to one: link that building.
  const buildingChanged = (has(clean, "buildingId") && String(clean.buildingId || "") !== String(office.buildingId || ""))
    || (has(clean, "name") && !has(clean, "buildingId") && buildingKeyOf(clean.name) !== buildingKeyOf(office.name));
  if (buildingChanged) {
    const rest = { ...clean };
    if (!has(body, "buildingId") || !body.buildingId) delete rest.buildingId;
    clean = await resolveBuilding({ user, clean: { ...rest, address: has(clean, "address") ? clean.address : office.address } });
  } else if (office.buildingId && has(clean, "address") && clean.address !== office.address) {
    // The address is the building's: change it once for every unit in it.
    // This unit records its own change below; the building and its other units are updated here.
    await updateBuildingForUnits({ user, id: office.buildingId, body: { address: clean.address }, skipOfficeId: office._id });
  }
  if (!buildingChanged) { delete clean.buildingId; if (office.buildingId) delete clean.name; }
  // 9: the fit-out budget is an approved figure - only Admin / Manager set it, and who approved it is kept.
  const budgetChanged = (has(clean, "fitOutBudget") && (clean.fitOutBudget ?? null) !== (office.fitOutBudget ?? null))
    || (has(clean, "fitOutBudgetLines") && JSON.stringify(clean.fitOutBudgetLines) !== JSON.stringify((office.toObject().fitOutBudgetLines || []).map((l) => ({ category: l.category, amount: l.amount }))));
  if (budgetChanged) {
    if (!isManager(user)) throw new EnterpriseError(403, "Only Admin or Manager can approve or change the fit-out budget");
    clean.fitOutBudgetApproval = { byId: user._id || null, byName: user.name || user.email || "", at: new Date() };
  }
  await checkOfficeLinks(user.companyId, clean, office._id);
  const show = (v) => (v && typeof v === "object" ? JSON.stringify(v) : v ?? "-");
  const changes = Object.entries(clean).filter(([k, v]) => JSON.stringify(office.toObject()[k] ?? "") !== JSON.stringify(v ?? "")).map(([k, v]) => `${k}: ${show(office.toObject()[k])} -> ${show(v)}`);
  // A status change is dated (8.2): the date it took effect may be given.
  if (has(clean, "operationalStatus") && clean.operationalStatus !== office.operationalStatus) {
    setOfficeStatus(office, clean.operationalStatus, user, { date: dateOf(body.statusDate, "Status date") || new Date(), note: body.statusNote });
  }
  delete clean.operationalStatus;
  Object.assign(office, clean);
  if (changes.length) office.history = [...(office.history || []), { ...by(user), change: changes.join("; ") }];
  await office.save();
  return office;
};

/* --------------------------------------------------------- agreements -- */

const sanitizeAgreement = (body = {}, { partial = false, side } = {}) => {
  const out = {};
  const take = (k) => !partial || has(body, k);
  if (take("agreementType")) out.agreementType = text(body.agreementType, 120);
  if (take("status")) out.status = enumOf(body.status, E.AGREEMENT_STATUSES, "Agreement status", "DRAFT");
  ["signingDate", "possessionDate", "commencementDate", "rentCommencementDate", "endDate", "billingEndDate", "noticeDeadlineDate", "renewalDecisionDate", "lockInEndDate", "depositExpectedSettlementDate", "noticeReceivedDate", "noticeExpiryDate", "vacatingDate", "electricityHandoverDate"]
    .forEach((k) => { if (take(k)) out[k] = dateOf(body[k], k.replace(/([A-Z])/g, " $1").toLowerCase()); });
  if (take("lockInMonths")) out.lockInMonths = intOf(body.lockInMonths, "Lock-in months");
  if (take("tenureMonths")) out.tenureMonths = intOf(body.tenureMonths, "Agreement tenure (months)");
  if (take("gstApplicable")) out.gstApplicable = body.gstApplicable === null || body.gstApplicable === "" ? null : body.gstApplicable === true || body.gstApplicable === "true" || body.gstApplicable === "YES";
  if (take("escalationRule")) {
    const r = body.escalationRule || {};
    const percent = pct(r.percent, "Escalation %");
    out.escalationRule = percent ? {
      percent,
      everyMonths: intOf(r.everyMonths, "Escalation frequency (months)", 240) || null,
      firstEffectiveDate: dateOf(r.firstEffectiveDate, "First escalation date"),
    } : { percent: null, everyMonths: null, firstEffectiveDate: null };
    if (out.escalationRule.percent && (!out.escalationRule.everyMonths || !out.escalationRule.firstEffectiveDate)) throw new EnterpriseError(400, "A repeating escalation needs how often (e.g. every 12 months) and the first effective date");
  }
  if (take("noticePeriodMonths")) out.noticePeriodMonths = intOf(body.noticePeriodMonths, "Notice period months");
  if (take("baseRent")) out.baseRent = money(body.baseRent, "Base rent", { allowNull: false });
  if (take("rentDueDay")) { const d = intOf(body.rentDueDay, "Rent due day", 31); if (d === 0) throw new EnterpriseError(400, "Rent due day is 1-31"); out.rentDueDay = d; }
  if (take("proration")) out.proration = enumOf(body.proration, ["DAILY", "FULL_PERIOD"], "Proration", "DAILY");
  if (take("escalationTiming")) out.escalationTiming = enumOf(body.escalationTiming, ["EFFECTIVE_DATE", "PERIOD_START"], "Escalation timing", "EFFECTIVE_DATE");
  if (take("rentFreePeriods")) out.rentFreePeriods = (body.rentFreePeriods || []).map((r) => {
    const startDate = dateOf(r.startDate, "Rent-free start", { required: true });
    const endDate = dateOf(r.endDate, "Rent-free end", { required: true });
    if (endDate < startDate) throw new EnterpriseError(400, "Rent-free end must follow its start");
    return { startDate, endDate, note: text(r.note) };
  });
  if (take("recoverableChargeTypes")) out.recoverableChargeTypes = [...new Set((body.recoverableChargeTypes || []).map((v) => enumOf(v, ["PARKING", "UTILITIES", "REPAIRS", "OTHER"], "Recoverable charge")))];
  if (take("taxConfirmed")) out.taxConfirmed = body.taxConfirmed === true;
  if (take("taxApprovalRef")) out.taxApprovalRef = text(body.taxApprovalRef);
  if (take("gstPercent")) out.gstPercent = pct(body.gstPercent, "GST %");
  if (take("tdsPercent")) out.tdsPercent = pct(body.tdsPercent, "TDS %");
  if (take("depositRequired")) out.depositRequired = money(body.depositRequired, "Deposit required");
  ["renewalTerms", "terminationTerms", "closeOutNotes", "notes", "depositConditions"].forEach((k) => { if (take(k)) out[k] = text(body[k], 3000); });
  if (take("escalations")) {
    out.escalations = (Array.isArray(body.escalations) ? body.escalations : []).slice(0, 60).map((e, i) => ({
      effectiveDate: dateOf(e.effectiveDate, `Escalation ${i + 1} date`, { required: true }),
      method: enumOf(e.method, E.ESCALATION_METHODS, `Escalation ${i + 1} method`),
      value: money(e.value, `Escalation ${i + 1} value`, { allowNull: false }),
      base: enumOf(e.base, ["CURRENT_RENT", "BASE_RENT"], "Escalation base", "CURRENT_RENT"),
      note: text(e.note, 300),
      auto: e.auto === true,
    }));
  }
  if (take("maintenance")) {
    const m = body.maintenance || {};
    out.maintenance = {
      method: enumOf(m.method, E.MAINTENANCE_METHODS, "Maintenance method", "INCLUDED"),
      amount: money(m.amount, "Maintenance amount"),
      rate: money(m.rate, "Maintenance rate per sq ft"),
      area: money(m.area, "Maintenance area (sq ft)"),
      note: text(m.note, 300),
      passThroughAllowed: side === "TENANT" ? Boolean(m.passThroughAllowed) : false,
    };
    if (out.maintenance.method === "FIXED" && !out.maintenance.amount) throw new EnterpriseError(400, "A fixed maintenance charge needs an amount");
    if (out.maintenance.method === "PER_SQFT" && !out.maintenance.rate) throw new EnterpriseError(400, "Enter the maintenance rate per sq ft");
    if (out.maintenance.method !== "PER_SQFT") { out.maintenance.rate = null; out.maintenance.area = null; }
  }
  if (take("otherCharges")) {
    out.otherCharges = (Array.isArray(body.otherCharges) ? body.otherCharges : []).slice(0, 30).map((c, i) => {
      const label = text(c.label, 120);
      if (!label) throw new EnterpriseError(400, `Charge ${i + 1} needs a name`);
      return {
        chargeType: enumOf(c.chargeType, E.CHARGE_TYPES, "Charge type", "OTHER"),
        label,
        amount: money(c.amount, `${label} amount`, { allowNull: false }),
        frequency: enumOf(c.frequency, E.CHARGE_FREQUENCIES, "Frequency", "MONTHLY"),
        dueDate: dateOf(c.dueDate, `${label} due date`),
        note: text(c.note, 300),
      };
    });
  }
  if (take("enterpriseOwnerId")) out.enterpriseOwnerId = body.enterpriseOwnerId || null;
  if (take("otherContactIds")) out.otherContactIds = (Array.isArray(body.otherContactIds) ? body.otherContactIds : []).filter(isId).slice(0, 20);
  if (take("tenantId")) out.tenantId = body.tenantId || null;
  // Dates that only make sense in order.
  const order = [["signingDate", "endDate"], ["commencementDate", "endDate"], ["rentCommencementDate", "endDate"]];
  order.forEach(([a, b]) => { if (out[a] && out[b] && out[a] > out[b]) throw new EnterpriseError(400, `${a.replace(/([A-Z])/g, " $1").toLowerCase()} is after the end date`); });
  return out;
};

/*
 * Fill what follows from the contract's own terms (4.1 - 4.3): the end date
 * from tenure, the lock-in end from its months, per-sq-ft maintenance from
 * the office area, the repeating escalation's rows, and no GST when GST is
 * not applicable. A date typed in by hand is kept - contract wording wins.
 */
const deriveAgreement = (agreement, office = {}) => {
  const out = {};
  const start = agreement.commencementDate || agreement.rentCommencementDate;
  if (start && agreement.tenureMonths && !agreement.endDate) out.endDate = F.endAfterMonths(start, agreement.tenureMonths);
  if (start && agreement.lockInMonths && !agreement.lockInEndDate) out.lockInEndDate = F.endAfterMonths(start, agreement.lockInMonths);
  const m = agreement.maintenance;
  if (m?.method === "PER_SQFT") {
    const area = m.area || office.area || null;
    if (!area) throw new EnterpriseError(400, "Enter the area (sq ft) for per-sq-ft maintenance, here or on the office");
    out.maintenance = { ...m, area, amount: F.round2((Number(m.rate) || 0) * area) };
  }
  if (agreement.gstApplicable === false) out.gstPercent = null;
  const rule = agreement.escalationRule || {};
  const hadAuto = (agreement.escalations || []).some((e) => e.auto);
  if ((rule.percent && rule.everyMonths) || hadAuto) out.escalations = F.mergeEscalations({ ...agreement, ...out });
  return out;
};

/*
 * Dates worked out from tenure and lock-in (4.3) may be corrected where the
 * contract wording needs it - by an Admin or Manager, and the correction is
 * kept in the amendment history.
 */
const checkDateCorrections = (user, agreement) => {
  const start = agreement.commencementDate || agreement.rentCommencementDate;
  if (!start) return [];
  const corrected = [];
  const same = (a, b) => a && b && F.startOfDay(a).getTime() === F.startOfDay(b).getTime();
  if (agreement.tenureMonths && agreement.endDate && !same(agreement.endDate, F.endAfterMonths(start, agreement.tenureMonths))) corrected.push("expiry date");
  if (agreement.lockInMonths && agreement.lockInEndDate && !same(agreement.lockInEndDate, F.endAfterMonths(start, agreement.lockInMonths))) corrected.push("lock-in expiry date");
  if (corrected.length && !isManager(user)) throw new EnterpriseError(403, `The ${corrected.join(" and ")} differs from the tenure / lock-in worked out from the start date. Only an Admin or Manager can correct it.`);
  return corrected;
};

const validateAgreement = (agreement) => {
  const start = agreement.commencementDate || agreement.rentCommencementDate;
  for (const key of ["signingDate", "commencementDate", "rentCommencementDate"]) {
    if (agreement[key] && agreement.endDate && new Date(agreement[key]) > new Date(agreement.endDate)) throw new EnterpriseError(400, `${key} is after the end date`);
  }
  if (start && agreement.billingEndDate && new Date(agreement.billingEndDate) < new Date(start)) throw new EnterpriseError(400, "Billing end precedes commencement");
  if (agreement.noticeReceivedDate && agreement.noticeExpiryDate && new Date(agreement.noticeReceivedDate) > new Date(agreement.noticeExpiryDate)) throw new EnterpriseError(400, "Notice expiry precedes receipt");
  if (["ACTIVE", "NOTICE"].includes(agreement.status)) {
    if (!start) throw new EnterpriseError(400, "An active agreement needs a commencement date");
    if (agreement.side === "OWNER" && !agreement.enterpriseOwnerId) throw new EnterpriseError(400, "An active master lease needs its Enterprise Owner");
    if (agreement.side === "TENANT" && !agreement.tenantId) throw new EnterpriseError(400, "An active agreement needs its tenant");
    if ((agreement.gstPercent > 0 || agreement.tdsPercent > 0) && (!agreement.taxConfirmed || !agreement.taxApprovalRef)) throw new EnterpriseError(400, "Confirm the accountant-approved tax treatment and enter its approval reference");
  }
  if (agreement.status === "TERMINATED" && !agreement.billingEndDate) throw new EnterpriseError(400, "Enter the agreed billing end date when terminating an agreement");
  const chargeKeys = (agreement.otherCharges || []).map((c) => `${c.chargeType}:${c.label}:${c.frequency}`);
  if (new Set(chargeKeys).size !== chargeKeys.length) throw new EnterpriseError(400, "Give recurring charges distinct names");
};

const checkAgreementParties = async (companyId, side, clean) => {
  if (side === "OWNER" && clean.enterpriseOwnerId) {
    if (!isId(clean.enterpriseOwnerId) || !(await EnterpriseOwner.exists({ _id: clean.enterpriseOwnerId, companyId }))) throw new EnterpriseError(400, "Enterprise Owner not found");
  }
  if (clean.otherContactIds?.length) {
    const found = await Contact.countDocuments({ _id: { $in: clean.otherContactIds }, companyId });
    if (found !== clean.otherContactIds.length) throw new EnterpriseError(400, "One of the other contacts wasn't found");
  }
  if (side === "TENANT" && clean.tenantId) {
    if (!isId(clean.tenantId) || !(await Tenant.exists({ _id: clean.tenantId, companyId }))) throw new EnterpriseError(400, "Tenant not found");
  }
};

/* ------------------------------------------------- operator & renewals -- */

/* The Office On Rent as lessee / operator (13): kept on the company, copied onto each agreement when it is made. */
const OPERATOR_KEYS = ["legalName", "pan", "gstin", "tan", "address"];
const getOperator = async (companyId) => {
  const company = await Company.findById(companyId).select("name legalName metadata").lean();
  const saved = company?.metadata?.enterpriseOperator || {};
  return { legalName: saved.legalName || company?.legalName || company?.name || "The Office On Rent", pan: saved.pan || "", gstin: saved.gstin || "", tan: saved.tan || "", address: saved.address || "" };
};
const updateOperator = async ({ user, body = {} }) => {
  if (!isManager(user)) throw new EnterpriseError(403, "Only Admin or Manager can change the operator details");
  const before = await getOperator(user.companyId);
  const next = { ...before };
  OPERATOR_KEYS.forEach((k) => { if (has(body, k)) next[k] = text(body[k], k === "address" ? 500 : 200); });
  ["pan", "gstin", "tan"].forEach((k) => { next[k] = next[k].toUpperCase(); });
  if (next.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(next.pan)) throw new EnterpriseError(400, "PAN looks like ABCDE1234F");
  if (next.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(next.gstin)) throw new EnterpriseError(400, "GSTIN has 15 characters");
  if (!next.legalName) throw new EnterpriseError(400, "Legal name is required");
  await Company.updateOne({ _id: user.companyId }, { $set: { "metadata.enterpriseOperator": next } });
  return { operator: next, before };
};

/* Ids of an agreement and every agreement it renews, oldest last (13). */
const renewalChain = (agreements = [], agreement) => {
  const out = [];
  let cur = agreement;
  const seen = new Set();
  while (cur && !seen.has(String(cur._id))) {
    seen.add(String(cur._id)); out.push(cur._id);
    cur = cur.renewalOfAgreementId ? agreements.find((a) => String(a._id) === String(cur.renewalOfAgreementId)) : null;
  }
  return out;
};

/* The new agreement's terms, carried from the one being renewed: same parties and terms, rent as it stands at the end. */
const RENEW_COPY = ["agreementType", "lockInMonths", "tenureMonths", "gstApplicable", "noticePeriodMonths", "noticePeriodDays", "rentDueDay", "proration", "escalationTiming", "recoverableChargeTypes", "taxConfirmed", "taxApprovalRef", "gstPercent", "tdsPercent", "depositRequired", "depositConditions", "maintenance", "otherCharges", "enterpriseOwnerId", "otherContactIds", "tenantId"];
const renewalBody = (old, body = {}) => {
  const out = {};
  RENEW_COPY.forEach((k) => { if (old[k] !== undefined && old[k] !== null) out[k] = old[k]; });
  const start = body.commencementDate ? body.commencementDate : old.endDate ? F.addDays(old.endDate, 1) : null;
  if (!start) throw new EnterpriseError(400, "The agreement has no end date; give the renewal's start date");
  // The escalation rule restarts from the renewal: first rise one interval after it begins.
  if (old.escalationRule?.percent && old.escalationRule?.everyMonths) out.escalationRule = { percent: old.escalationRule.percent, everyMonths: old.escalationRule.everyMonths, firstEffectiveDate: F.endAfterMonths(start, old.escalationRule.everyMonths) ? F.addDays(F.endAfterMonths(start, old.escalationRule.everyMonths), 1) : null };
  Object.assign(out, {
    side: old.side, status: body.status || "DRAFT",
    commencementDate: start, rentCommencementDate: start,
    baseRent: body.baseRent !== undefined && body.baseRent !== "" ? body.baseRent : F.rentOn(old, old.endDate || new Date()),
    renewalTerms: body.renewalTerms || `Renewal of ${old.agreementCode || "the earlier agreement"}`,
  });
  ["tenureMonths", "lockInMonths", "escalationRule", "endDate", "lockInEndDate", "taxConfirmed", "taxApprovalRef"].forEach((k) => { if (has(body, k) && body[k] !== "") out[k] = body[k]; });
  return out;
};

const renewAgreement = async ({ user, id, body = {} }) => {
  if (!isId(id)) throw new EnterpriseError(400, "Invalid agreement");
  const old = await Agreement.findOne({ _id: id, companyId: user.companyId });
  if (!old) throw new EnterpriseError(404, "Agreement not found");
  if (old.renewedByAgreementId) throw new EnterpriseError(409, "This agreement is already renewed - open the renewal instead");
  if (old.occupancyEndedAt) throw new EnterpriseError(400, "This tenant's occupancy has ended; add a new agreement instead");
  const out = await createAgreement({ user, officeId: old.officeId, body: { ...renewalBody(old.toObject(), body), renewalOfAgreementId: old._id } });
  old.renewedByAgreementId = out.agreement._id;
  old.amendments.push({ ...by(user), note: `Renewed by ${out.agreement.agreementCode}`, changes: ["renewedByAgreementId"] });
  await old.save();
  await switchDueRenewals({ companyId: user.companyId, only: out.agreement._id });
  return { ...out, renewed: old };
};

/* On its start date an active renewal becomes the office's current agreement and the old one is marked Renewed. */
const switchDueRenewals = async ({ companyId, today = new Date(), only = null }) => {
  const due = await Agreement.find({ companyId, renewalOfAgreementId: { $ne: null }, status: { $in: ["ACTIVE", "NOTICE"] }, commencementDate: { $lte: F.startOfDay(today) }, ...(only ? { _id: only } : {}) });
  let switched = 0;
  for (const a of due) {
    // eslint-disable-next-line no-await-in-loop
    const office = await Office.findOne({ _id: a.officeId, companyId });
    if (!office) continue;
    const key = a.side === "OWNER" ? "ownerAgreementId" : "tenantAgreementId";
    if (String(office[key] || "") !== String(a._id)) {
      office[key] = a._id;
      office.history.push({ change: `Renewal ${a.agreementCode} took effect`, at: new Date() });
      // eslint-disable-next-line no-await-in-loop
      await office.save();
      switched += 1;
    }
    // eslint-disable-next-line no-await-in-loop
    await Agreement.updateOne({ _id: a.renewalOfAgreementId, companyId, status: { $in: ["ACTIVE", "EXPIRED"] } }, { $set: { status: "RENEWED" } });
  }
  return { switched };
};

const createAgreement = async ({ user, officeId, body }) => {
  const office = await loadOffice(user.companyId, officeId);
  const side = enumOf(body.side, E.AGREEMENT_SIDES, "Side");
  const clean = sanitizeAgreement(body, { side });
  Object.assign(clean, deriveAgreement(clean, office));
  const corrected = checkDateCorrections(user, clean);
  validateAgreement({ ...clean, side });
  await checkAgreementParties(user.companyId, side, clean);
  if (side === "TENANT" && !clean.tenantId) throw new EnterpriseError(400, "Choose or add the tenant first");
  // A different tenant moves in only after the current one's occupancy is ended (12.1).
  if (side === "TENANT" && office.tenantAgreementId) {
    const current = await Agreement.findOne({ _id: office.tenantAgreementId, companyId: user.companyId }).lean();
    if (current && !current.occupancyEndedAt && F.agreementEffective(current) && String(current.tenantId) !== String(clean.tenantId)) {
      throw new EnterpriseError(409, "This office has an active tenant. End their occupancy first (Tenant tab > End occupancy); their records are kept.");
    }
  }
  const renewalOf = isId(body.renewalOfAgreementId) ? body.renewalOfAgreementId : null;
  const agreement = new Agreement({ ...clean, side, officeId: office._id, companyId: user.companyId, createdBy: user._id, renewalOfAgreementId: renewalOf, operator: await getOperator(user.companyId) });
  agreement.agreementCode = await DbCounter.nextCode(user.companyId, side === "OWNER" ? "MLA" : "TAG", 4);
  if (corrected.length) agreement.amendments.push({ ...by(user), note: `Corrected to the contract wording: ${corrected.join(", ")}`, changes: corrected });
  await agreement.save();
  // The newest owner lease, and the newest tenant agreement, become the office's current ones.
  // A renewal waits for its start date: until then the agreement it renews stays current.
  const startsLater = (agreement.commencementDate && F.startOfDay(agreement.commencementDate) > F.startOfDay(new Date()));
  if (renewalOf && (startsLater || !["ACTIVE", "NOTICE"].includes(agreement.status))) {
    // nothing to switch yet
  } else if (side === "OWNER") office.ownerAgreementId = agreement._id;
  else {
    office.tenantAgreementId = agreement._id;
    // A let office moves to Occupied (or Tenant onboarding before it starts) - 8.2.
    if (["ACTIVE", "NOTICE"].includes(agreement.status) && !["OCCUPIED", "NOTICE_EXIT"].includes(office.operationalStatus) && E.OPERATIONAL_STATUSES.includes("OCCUPIED")) {
      const start = agreement.possessionDate || agreement.commencementDate;
      const startsLater = start && F.startOfDay(start) > F.startOfDay(new Date());
      setOfficeStatus(office, startsLater ? "TENANT_ONBOARDING" : "OCCUPIED", user, { date: startsLater ? new Date() : start || new Date(), note: `Tenant agreement ${agreement.agreementCode}` });
    }
  }
  office.history.push({ ...by(user), change: `${side === "OWNER" ? "Master lease" : "Tenant agreement"} ${agreement.agreementCode} added` });
  await office.save();
  const schedule = await regenerateSchedule({ user, agreement });
  return { agreement, schedule };
};

const updateAgreement = async ({ user, id, body }) => {
  if (!isId(id)) throw new EnterpriseError(400, "Invalid agreement");
  const agreement = await Agreement.findOne({ _id: id, companyId: user.companyId });
  if (!agreement) throw new EnterpriseError(404, "Agreement not found");
  const clean = sanitizeAgreement(body, { partial: true, side: agreement.side });
  const previous = agreement.toObject();
  const office = await Office.findOne({ _id: agreement.officeId, companyId: user.companyId }).select("area").lean();
  // Tenure / lock-in changed without a typed date: work the date out again.
  if ((has(clean, "tenureMonths") || has(clean, "commencementDate")) && !has(clean, "endDate") && clean.tenureMonths) clean.endDate = null;
  if ((has(clean, "lockInMonths") || has(clean, "commencementDate")) && !has(clean, "lockInEndDate") && clean.lockInMonths) clean.lockInEndDate = null;
  Object.assign(clean, deriveAgreement({ ...previous, ...clean }, office || {}));
  const touchedDates = ["endDate", "lockInEndDate", "tenureMonths", "lockInMonths", "commencementDate", "rentCommencementDate"].some((k) => has(body, k));
  if (touchedDates) checkDateCorrections(user, { ...previous, ...clean });
  validateAgreement({ ...previous, ...clean });
  if (["commencementDate", "rentCommencementDate"].some((k) => has(clean, k) && String(clean[k]) !== String(agreement[k]))) {
    const rows = await Obligation.find({ companyId: user.companyId, agreementId: agreement._id, generated: true }).lean();
    if (rows.some((o) => F.isLocked(o))) throw new EnterpriseError(400, "Billing has begun; retain the commencement dates and record a dated amendment or adjustment");
  }
  await checkAgreementParties(user.companyId, agreement.side, clean);
  const changes = Object.entries(clean).filter(([k, v]) => JSON.stringify(agreement[k] ?? null) !== JSON.stringify(v ?? null)).map(([k]) => k);
  Object.assign(agreement, clean);
  if (changes.length) agreement.amendments.push({ ...by(user), note: text(body.amendmentNote, 500), changes, before: Object.fromEntries(changes.map((k) => [k, previous[k]])), after: clean });
  await agreement.save();
  if (agreement.renewalOfAgreementId) await switchDueRenewals({ companyId: user.companyId, only: agreement._id });
  const schedule = await regenerateSchedule({ user, agreement });
  return { agreement, schedule, changes };
};

/*
 * Rebuild one agreement's expected items from its current terms. Rows anything
 * has happened to, and rows already due, are left exactly as they were; only
 * untouched future rows follow an amendment (2.5).
 */
const regenerateSchedule = async ({ user, agreement }) => {
  const direction = agreement.side === "OWNER" ? "PAYABLE" : "RECEIVABLE";
  const existing = await Obligation.find({ companyId: user.companyId, agreementId: agreement._id }).lean();
  const generated = agreement.status === "DRAFT" ? [] : F.buildSchedule(agreement.toObject ? agreement.toObject() : agreement);
  const plan = F.planRegeneration(existing, generated);
  if (plan.create.length) {
    await Obligation.insertMany(plan.create.map((g) => ({ ...g, companyId: user.companyId, officeId: agreement.officeId, agreementId: agreement._id, direction, generated: true, createdBy: user._id })));
  }
  for (const u of plan.update) {
    // eslint-disable-next-line no-await-in-loop
    await Obligation.updateOne({ _id: u._id }, { $set: { gross: u.gross, taxAmount: u.taxAmount, tdsExpected: u.tdsExpected, dueDate: u.dueDate, periodStart: u.periodStart, periodEnd: u.periodEnd, label: u.label } });
  }
  if (plan.remove.length) await Obligation.deleteMany({ _id: { $in: plan.remove.map((o) => o._id) } });
  return { created: plan.create.length, updated: plan.update.length, removed: plan.remove.length, kept: plan.keep.length };
};

/* ------------------------------------------------------------ tenants -- */

const sanitizeTenant = (body = {}, { partial = false } = {}) => {
  const out = {};
  const take = (k) => !partial || has(body, k);
  if (take("legalName")) { out.legalName = text(body.legalName, 240); if (!out.legalName) throw new EnterpriseError(400, "Enter the tenant's legal name as on the agreement"); }
  if (take("entityType")) out.entityType = enumOf(body.entityType, E.ENTITY_TYPES, "Entity type");
  ["tradeName", "businessAddress", "registeredAddress", "notes"].forEach((k) => { if (take(k)) out[k] = text(body[k], k === "notes" ? 3000 : 500); });
  ["pan", "gstin", "cin", "llpin", "tan"].forEach((k) => { if (take(k)) out[k] = text(body[k], 30).toUpperCase(); });
  if (out.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(out.pan)) throw new EnterpriseError(400, "PAN should look like ABCDE1234F");
  if (out.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(out.gstin)) throw new EnterpriseError(400, "GSTIN should be 15 characters");
  if (take("contacts")) {
    out.contacts = (Array.isArray(body.contacts) ? body.contacts : []).slice(0, 40).map((c, i) => {
      const name = text(c.name, 160);
      if (!name) throw new EnterpriseError(400, `Contact ${i + 1} needs a name`);
      return {
        ...(isId(c._id) ? { _id: c._id } : {}),
        role: enumOf(c.role, E.TENANT_CONTACT_ROLES, `Contact ${i + 1} role`, "PRIMARY"),
        name, designation: text(c.designation, 120), phone: text(c.phone, 20), email: text(c.email, 200), notes: text(c.notes, 500), active: c.active !== false,
      };
    });
  }
  return out;
};

const createTenant = async ({ user, body }) => {
  const clean = sanitizeTenant(body);
  const same = await Tenant.findOne({ companyId: user.companyId, legalName: { $regex: `^${clean.legalName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } }).select("tenantCode").lean();
  if (same && body.confirmDuplicate !== true) throw new EnterpriseError(409, `A tenant with this legal name already exists (${same.tenantCode}). Use that record.`);
  const tenant = new Tenant({ ...clean, companyId: user.companyId, createdBy: user._id });
  tenant.tenantCode = await DbCounter.nextCode(user.companyId, "TEN", 4);
  await tenant.save();
  return tenant;
};

const sanitizeEnterpriseOwner = (body = {}) => {
  const name = text(body.name, 200);
  if (!name) throw new EnterpriseError(400, "Give the Enterprise Owner a name");
  return {
    name, entityName: text(body.entityName, 240), phone: text(body.phone, 30), email: text(body.email, 200),
    entityType: enumOf(body.entityType, E.ENTITY_TYPES, "Owner entity type", "INDIVIDUAL"),
    address: text(body.address, 500), pan: text(body.pan, 20).toUpperCase(), gstin: text(body.gstin, 20).toUpperCase(),
    notes: text(body.notes, 3000), active: body.active !== false,
    contacts: (Array.isArray(body.contacts) ? body.contacts : []).slice(0, 20).map((c) => ({
      ...(isId(c?._id) ? { _id: c._id } : {}),
      role: E.OWNER_CONTACT_ROLES.includes(String(c?.role || "").toUpperCase()) ? String(c.role).toUpperCase() : "OTHER",
      name: text(c?.name, 200), designation: text(c?.designation, 120), phone: text(c?.phone, 30), email: text(c?.email, 200),
      notes: text(c?.notes, 500), active: c?.active !== false,
    })).filter((c) => c.name),
  };
};
const createEnterpriseOwner = async ({ user, body }) => {
  const owner = new EnterpriseOwner({ ...sanitizeEnterpriseOwner(body), companyId: user.companyId, createdBy: user._id });
  owner.ownerCode = await DbCounter.nextCode(user.companyId, "EOW", 4);
  await owner.save();
  return owner;
};
const updateEnterpriseOwner = async ({ user, id, body }) => {
  if (!isId(id)) throw new EnterpriseError(400, "Invalid Enterprise Owner");
  const owner = await EnterpriseOwner.findOne({ _id: id, companyId: user.companyId });
  if (!owner) throw new EnterpriseError(404, "Enterprise Owner not found");
  const before = owner.toObject();
  const clean = sanitizeEnterpriseOwner({ ...before, ...body });
  // Keep who changed what (3): field names and their earlier values.
  const changes = Object.keys(clean).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(clean[k] ?? null) && !(k === "contacts" && JSON.stringify((before.contacts || []).map(({ _id, ...c }) => c)) === JSON.stringify((clean.contacts || []).map(({ _id, ...c }) => c))));
  Object.assign(owner, clean);
  if (changes.length) owner.history.push({ ...by(user), changes, before: Object.fromEntries(changes.map((k) => [k, before[k]])) });
  await owner.save();
  owner.$locals.changes = changes;
  return owner;
};

const updateTenant = async ({ user, id, body }) => {
  if (!isId(id)) throw new EnterpriseError(400, "Invalid tenant");
  const tenant = await Tenant.findOne({ _id: id, companyId: user.companyId });
  if (!tenant) throw new EnterpriseError(404, "Tenant not found");
  const clean = sanitizeTenant(body, { partial: true });
  const before = tenant.toObject();
  delete before.history;
  if (clean.contacts) {
    const ids = clean.contacts.filter((c) => c._id).map((c) => String(c._id));
    if (new Set(ids).size !== ids.length) throw new EnterpriseError(400, "A contact is listed twice");
    // Removed contacts remain addressable by old documents and agreements.
    clean.contacts.push(...tenant.contacts.filter((c) => !ids.includes(String(c._id))).map((c) => ({ ...c.toObject(), active: false })));
  }
  tenant.history.push({ by: user._id, before });
  Object.assign(tenant, clean);
  await tenant.save();
  return tenant;
};

/* ------------------------------------------------------ checklist / docs -- */

const checklistFor = async (companyId, entityType) => {
  const saved = await Checklist.findOne({ companyId, entityType }).lean();
  const hasDefault = Boolean((E.DEFAULT_CHECKLISTS[entityType] || []).length);
  return { entityType, items: saved ? saved.items : (E.DEFAULT_CHECKLISTS[entityType] || []), custom: Boolean(saved), sourceNote: saved?.sourceNote || "Existing onboarding reference; confirm against the latest company checklist", sourceVersion: saved?.sourceVersion || "", sourceConfirmed: saved?.sourceConfirmed === true, sourceNeedsConfirmation: hasDefault && saved?.sourceConfirmed !== true, updatedByName: saved?.updatedByName || "", updatedAt: saved?.updatedAt || null };
};

const saveChecklist = async ({ user, entityType, body }) => {
  if (String(user.role).toUpperCase() !== "ADMIN") throw new EnterpriseError(403, "Only an Admin can change document checklists");
  const type = enumOf(entityType, E.ENTITY_TYPES, "Entity type");
  const keys = new Set();
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 60).map((it, i) => {
    const label = text(it.label, 200);
    if (!label) throw new EnterpriseError(400, `Item ${i + 1} needs a name`);
    const key = text(it.key, 60) || label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60);
    const unique = `${key}:${it.scope}`;
    if (keys.has(unique)) throw new EnterpriseError(400, `"${label}" is listed twice`);
    keys.add(unique);
    return { key, label, scope: enumOf(it.scope, ["ENTITY", "SIGNATORY", "AGREEMENT"], "Scope"), required: it.required !== false, hint: text(it.hint, 200) };
  });
  if (body.sourceConfirmed === true && (!text(body.sourceNote) || !text(body.sourceVersion))) throw new EnterpriseError(400, "Enter the approved checklist source and version before confirming it");
  const existing = await Checklist.findOne({ companyId: user.companyId, entityType: type });
  const checklist = existing || new Checklist({ companyId: user.companyId, entityType: type });
  if (existing) { const before = existing.toObject(); delete before.history; checklist.history.push({ by: user._id, before }); }
  Object.assign(checklist, { items, sourceNote: text(body.sourceNote), sourceVersion: text(body.sourceVersion, 120), sourceConfirmed: body.sourceConfirmed === true, updatedBy: user._id, updatedByName: user.name || "" });
  await checklist.save();
  return checklist.toObject();
};

/*
 * A tenant's checklist as rows: entity items once, signatory items once per
 * signing authority (each filed against that person), agreement items against
 * the tenant agreement. Each row carries its document record, if any.
 */
const tenantChecklist = async ({ companyId, tenant, agreementId = null }) => {
  const config = await checklistFor(companyId, tenant.entityType);
  const { items } = config;
  const docs = await Doc.find({ companyId, tenantId: tenant._id }).lean();
  const signatories = (tenant.contacts || []).filter((c) => c.role === "SIGNATORY" && c.active !== false);
  const rows = [];
  const find = (key, extra) => docs.find((d) => d.checklistKey === key && d.scope === extra.scope && String(d.signatoryId || "") === String(extra.signatoryId || "") && (extra.scope !== "AGREEMENT" || String(d.agreementId || "") === String(extra.agreementId || "")));
  items.forEach((it) => {
    if (it.scope === "SIGNATORY") {
      (signatories.length ? signatories : [null]).forEach((s) => {
        const extra = { signatoryId: s?._id || null, scope: "SIGNATORY" };
        rows.push({ ...it, signatoryId: s?._id || null, signatoryName: s?.name || "Add a signing authority", needsSignatory: !s, document: s ? find(it.key, extra) || null : null });
      });
    } else {
      const extra = { scope: it.scope, agreementId: it.scope === "AGREEMENT" ? agreementId : null };
      rows.push({ ...it, signatoryId: null, agreementId: extra.agreementId, document: find(it.key, extra) || null });
    }
  });
  const status = (r) => r.document?.status || "PENDING";
  const required = rows.filter((r) => r.required);
  return {
    rows,
    sourceConfirmed: config.sourceConfirmed, sourceNote: config.sourceNote, sourceVersion: config.sourceVersion,
    required: required.length,
    verified: required.filter((r) => ["VERIFIED", "NOT_APPLICABLE"].includes(status(r))).length,
    missing: required.filter((r) => ["PENDING", "REJECTED"].includes(status(r))).length,
    extraDocuments: docs.filter((d) => !d.checklistKey),
  };
};

/*
 * Landlord KYC (3): PAN and Aadhaar of the owner, then the company documents
 * from the company's own checklist for the owner's entity type (the list
 * Admins already keep under Document checklists - no new list). Several
 * company files can be added as extra documents.
 */
const ownerChecklistItems = async (companyId, owner) => {
  const config = await checklistFor(companyId, owner.entityType || "INDIVIDUAL");
  const entityItems = (config.items || []).filter((it) => it.scope === "ENTITY").map((it) => ({ ...it, scope: "OWNER" }));
  return [...E.OWNER_PERSON_ITEMS, ...entityItems];
};
const ownerKyc = async ({ companyId, owner }) => {
  const items = await ownerChecklistItems(companyId, owner);
  const docs = await Doc.find({ companyId, ownerId: owner._id, scope: "OWNER" }).sort({ updatedAt: -1 }).lean();
  const rows = items.map((it) => ({ ...it, document: docs.find((d) => d.checklistKey === it.key) || null }));
  // The landlord's lease agreements, with the executed deed, renewals and supplementary agreements of each (3).
  const leases = await Agreement.find({ companyId, side: "OWNER", enterpriseOwnerId: owner._id }).select("agreementCode officeId status commencementDate endDate").sort({ commencementDate: -1 }).lean();
  const [leaseOffices, leaseDocs] = leases.length ? await Promise.all([
    Office.find({ companyId, _id: { $in: leases.map((a) => a.officeId) } }).select("name unit officeCode").lean(),
    Doc.find({ companyId, agreementId: { $in: leases.map((a) => a._id) } }).sort({ updatedAt: -1 }).lean(),
  ]) : [[], []];
  const status = (r) => r.document?.status || "PENDING";
  const required = rows.filter((r) => r.required);
  return {
    ownerId: owner._id, entityType: owner.entityType || "INDIVIDUAL", rows,
    leaseAgreements: leases.map((a) => {
      const office = leaseOffices.find((o) => String(o._id) === String(a.officeId));
      return { ...a, officeName: office ? officeDisplayName(office) : "", officeCode: office?.officeCode || "", documents: leaseDocs.filter((d) => String(d.agreementId) === String(a._id)) };
    }),
    extraDocuments: docs.filter((d) => !d.checklistKey),
    required: required.length,
    verified: required.filter((r) => ["VERIFIED", "NOT_APPLICABLE"].includes(status(r))).length,
    missing: required.filter((r) => ["PENDING", "REJECTED"].includes(status(r))).length,
  };
};

const PROTECTED_DOC_PREFIX = "/api/uploads/files/enterprise-documents/";

/* Receipts / bills / proof on a payment, deposit entry or fit-out expense (2.5, 2.8, 2.9). */
const sanitizeAttachments = (list, user) => (Array.isArray(list) ? list : []).slice(0, 10).map((a) => {
  const url = text(a?.url, 1000);
  if (!url.startsWith(PROTECTED_DOC_PREFIX) || !Files.validUrl(url)) throw new EnterpriseError(400, "Upload the file to the protected Enterprise documents folder");
  return { url, name: text(a.name, 200), uploadedAt: new Date(), uploadedByName: user?.name || "" };
});

const addAttachment = async ({ user, target, id, body }) => {
  if (!isId(id)) throw new EnterpriseError(400, "Invalid record");
  const Model = target === "transaction" ? Transaction : target === "ledger" ? Ledger : null;
  if (!Model) throw new EnterpriseError(400, "Attach to a payment or a deposit / fit-out entry");
  const row = await Model.findOne({ _id: id, companyId: user.companyId });
  if (!row) throw new EnterpriseError(404, "Record not found");
  const files = sanitizeAttachments([body], user);
  await Files.assertFiles(user, files);
  if ((row.attachments || []).length >= 20) throw new EnterpriseError(400, "This record already has 20 files");
  row.attachments.push(...files);
  await row.save();
  return row;
};

const documentContext = async (user, body) => {
  const scope = enumOf(body.scope, E.DOCUMENT_SCOPES, "Scope");
  const query = { companyId: user.companyId, scope, checklistKey: text(body.checklistKey, 60) };
  if (scope === "OWNER") {
    if (!isId(body.ownerId)) throw new EnterpriseError(400, "Choose the owner for this document");
    const owner = await EnterpriseOwner.findOne({ _id: body.ownerId, companyId: user.companyId }).lean();
    if (!owner) throw new EnterpriseError(404, "Enterprise Owner not found");
    if (query.checklistKey && !(await ownerChecklistItems(user.companyId, owner)).some((it) => it.key === query.checklistKey)) throw new EnterpriseError(400, "This KYC item is not on the owner's checklist");
    return { ...query, ownerId: owner._id, officeId: null, tenantId: null, agreementId: null, signatoryId: null };
  }
  query.ownerId = null;
  for (const k of ["officeId", "tenantId", "agreementId", "signatoryId"]) {
    if (body[k] && !isId(body[k])) throw new EnterpriseError(400, `Invalid ${k}`);
    query[k] = body[k] || null;
  }
  if (scope === "OFFICE" && !query.officeId) throw new EnterpriseError(400, "Choose the office for this document");
  if (scope === "AGREEMENT" && !query.agreementId) throw new EnterpriseError(400, "Choose the agreement for this document");
  if (["ENTITY", "SIGNATORY"].includes(scope) && !query.tenantId) throw new EnterpriseError(400, "Choose the tenant for this document");
  if (scope === "SIGNATORY" && !query.signatoryId) throw new EnterpriseError(400, "Choose the signing authority for this document");
  if (query.officeId && !(await Office.exists({ _id: query.officeId, companyId: user.companyId }))) throw new EnterpriseError(404, "Office not found");
  if (query.agreementId) {
    const a = await Agreement.findOne({ _id: query.agreementId, companyId: user.companyId }).lean();
    if (!a) throw new EnterpriseError(404, "Agreement not found");
    if (query.officeId && String(a.officeId) !== String(query.officeId)) throw new EnterpriseError(400, "Agreement belongs to another office");
    if (query.tenantId && String(a.tenantId || "") !== String(query.tenantId)) throw new EnterpriseError(400, "Agreement belongs to another tenant");
    query.officeId = a.officeId;
    query.tenantId = a.tenantId || null;
    // Linked to office, party and agreement (4.4): the landlord for an owner lease.
    if (a.side === "OWNER") query.ownerId = a.enterpriseOwnerId || null;
  }
  if (query.tenantId) {
    const tenant = await Tenant.findOne({ _id: query.tenantId, companyId: user.companyId }).lean();
    if (!tenant) throw new EnterpriseError(404, "Tenant not found");
    if (scope === "SIGNATORY" && !tenant.contacts.some((c) => String(c._id) === String(query.signatoryId) && c.role === "SIGNATORY")) throw new EnterpriseError(400, "That signing authority does not belong to this tenant");
    if (query.checklistKey) {
      const checklist = await Checklist.findOne({ companyId: user.companyId, entityType: tenant.entityType }).lean();
      const items = checklist ? checklist.items : (E.DEFAULT_CHECKLISTS[tenant.entityType] || []);
      if (!items.some((it) => it.key === query.checklistKey && it.scope === scope)) throw new EnterpriseError(400, "This checklist item is not configured for this tenant and document scope");
    }
  }
  if (["ENTITY", "SIGNATORY"].includes(scope)) { query.officeId = null; query.agreementId = null; }
  if (scope !== "SIGNATORY") query.signatoryId = null;
  return query;
};

/* Add a file (a new version) to a checklist row or a free document. */
const uploadDocument = async ({ user, body }) => {
  const url = text(body.url, 1000);
  if (!Files.validUrl(url)) throw new EnterpriseError(400, "Upload the file to the protected Enterprise documents folder");
  await Files.assertFiles(user, [{ url }]);
  let doc = null;
  if (body.documentId) {
    if (!isId(body.documentId)) throw new EnterpriseError(400, "Invalid document");
    // A replacement for an office / agreement paper: a new version of the same record.
    doc = await Doc.findOne({ _id: body.documentId, companyId: user.companyId });
    if (!doc) throw new EnterpriseError(404, "Document not found");
  }
  const query = await documentContext(user, doc ? doc.toObject() : body);
  if (!doc && query.checklistKey) {
    const { officeId, ...identity } = query;
    doc = await Doc.findOne(["ENTITY", "SIGNATORY"].includes(query.scope) ? identity : query);
  }
  if (!doc) {
    const label = text(body.label, 200);
    if (!query.checklistKey && !label) throw new EnterpriseError(400, "Name the document (e.g. Lease deed, Electricity bill Oct)");
    doc = new Doc({ ...query, label: label || "Document", category: body.category ? enumOf(body.category, E.DOCUMENT_CATEGORIES, "Category") : "" });
  }
  doc.versions.push({ url, name: text(body.name, 200), uploadedBy: user._id, uploadedByName: user.name || "" });
  doc.status = "UPLOADED";
  doc.reviewedBy = null; doc.reviewedAt = null; doc.reviewedByName = "";
  doc.history.push({ byName: user.name || "", change: `Version ${doc.versions.length} uploaded` });
  await doc.save();
  return doc;
};

/* Review a document: Under review / Verified / Rejected, or mark a checklist item Not applicable. */
const reviewDocument = async ({ user, id, body, rowContext = null }) => {
  const status = enumOf(body.status, E.DOCUMENT_STATUSES, "Document status");
  if (["VERIFIED", "REJECTED", "NOT_APPLICABLE"].includes(status) && !isManager(user)) throw new EnterpriseError(403, "Only Admin or Manager can verify, reject or waive a document");
  let doc;
  if (id && isId(id)) doc = await Doc.findOne({ _id: id, companyId: user.companyId });
  else if (rowContext) {
    // Marking a checklist row Not applicable before any file exists.
    if (status !== "NOT_APPLICABLE") throw new EnterpriseError(400, "Upload a document before reviewing it");
    const query = await documentContext(user, rowContext);
    doc = await Doc.findOne(query) || new Doc({ ...query, label: text(rowContext.label, 200) || "Document" });
  }
  if (!doc) throw new EnterpriseError(404, "Document not found");
  if (doc.officeId && !(await Office.exists({ _id: doc.officeId, companyId: user.companyId }))) throw new EnterpriseError(404, "Office not found");
  if (doc.ownerId && !(await EnterpriseOwner.exists({ _id: doc.ownerId, companyId: user.companyId }))) throw new EnterpriseError(404, "Enterprise Owner not found");
  if (doc.tenantId && !(await Tenant.exists({ _id: doc.tenantId, companyId: user.companyId }))) throw new EnterpriseError(404, "Tenant not found");
  if (doc.agreementId && !(await Agreement.exists({ _id: doc.agreementId, companyId: user.companyId }))) throw new EnterpriseError(404, "Agreement not found");
  if (doc.scope === "SIGNATORY" && doc.tenantId) {
    const tenant = await Tenant.findOne({ _id: doc.tenantId, companyId: user.companyId }).select("contacts").lean();
    if (!tenant?.contacts.some((c) => String(c._id) === String(doc.signatoryId) && c.role === "SIGNATORY")) throw new EnterpriseError(400, "This signing authority does not belong to the document tenant");
  }
  if (["REJECTED", "NOT_APPLICABLE"].includes(status) && !text(body.notes)) throw new EnterpriseError(400, "Enter a reason for rejecting or waiving this document");
  if (status === "VERIFIED" && !doc.versions.length) throw new EnterpriseError(400, "Nothing to verify yet: no file has been uploaded");
  doc.status = status;
  doc.notes = has(body, "notes") ? text(body.notes, 1000) : doc.notes;
  if (["VERIFIED", "REJECTED", "NOT_APPLICABLE"].includes(status)) { doc.reviewedBy = user._id; doc.reviewedByName = user.name || ""; doc.reviewedAt = new Date(); }
  doc.history.push({ byName: user.name || "", change: `Status: ${status}${body.notes ? ` - ${text(body.notes, 200)}` : ""}` });
  await doc.save();
  return doc;
};

/* ------------------------------------------------------- obligations -- */

const createObligation = async ({ user, officeId, body }) => {
  const office = await loadOffice(user.companyId, officeId);
  const direction = enumOf(body.direction, ["PAYABLE", "RECEIVABLE"], "Direction");
  let agreementId = null;
  if (body.agreementId) {
    const a = await Agreement.findOne({ _id: body.agreementId, companyId: user.companyId, officeId: office._id }).select("_id side").lean();
    if (!a) throw new EnterpriseError(400, "Agreement not found on this office");
    if ((a.side === "OWNER") !== (direction === "PAYABLE")) throw new EnterpriseError(400, "That agreement is on the other side");
    agreementId = a._id;
  }
  const gross = money(body.gross, "Amount", { allowNull: false });
  const gstPercent = pct(body.gstPercent, "GST %");
  const ob = await Obligation.create({
    companyId: user.companyId, officeId: office._id, agreementId, direction,
    chargeType: enumOf(body.chargeType, E.CHARGE_TYPES, "Charge type", "OTHER"),
    label: text(body.label, 160) || "Charge",
    dueDate: dateOf(body.dueDate, "Due date", { required: true }),
    periodStart: dateOf(body.periodStart, "Period start"), periodEnd: dateOf(body.periodEnd, "Period end"),
    gross, taxAmount: gstPercent ? F.round2((gross * gstPercent) / 100) : money(body.taxAmount, "Tax") || 0,
    tdsExpected: money(body.tdsExpected, "Expected TDS") || 0,
    billReference: text(body.billReference, 200), notes: text(body.notes, 1000), generated: false, createdBy: user._id,
  });
  return ob;
};

/*
 * Recover a landlord's actual maintenance (or other) bill from the tenant -
 * only if the tenant agreement allows it: actual-cost recovery, or a fixed
 * charge with pass-through allowed (2.7). A landlord increase is never passed
 * on automatically.
 */
const recoverFromTenant = async ({ user, obligationId, body = {} }) => {
  if (!isId(obligationId)) throw new EnterpriseError(400, "Invalid item");
  const source = await Obligation.findOne({ _id: obligationId, companyId: user.companyId, direction: "PAYABLE" }).lean();
  if (!source) throw new EnterpriseError(404, "Landlord item not found");
  const office = await Office.findOne({ _id: source.officeId, companyId: user.companyId }).select("tenantAgreementId").lean();
  const ta = office?.tenantAgreementId ? await Agreement.findOne({ _id: office.tenantAgreementId, companyId: user.companyId }).lean() : null;
  if (!F.agreementEffective(ta)) throw new EnterpriseError(400, "There is no effective tenant agreement to recover this from");
  const maintenanceAllowed = source.chargeType === "MAINTENANCE" && (ta.maintenance?.method === "ACTUAL" || ta.maintenance?.passThroughAllowed === true);
  const otherAllowed = ["PARKING", "UTILITIES", "REPAIRS", "OTHER"].includes(source.chargeType)
    && ((ta.recoverableChargeTypes || []).includes(source.chargeType) || (ta.otherCharges || []).some((c) => c.chargeType === source.chargeType && c.label === source.label));
  if (!maintenanceAllowed && !otherAllowed) throw new EnterpriseError(400, "This charge type is not recoverable under the active tenant agreement");
  const amount = has(body, "amount") ? money(body.amount, "Amount", { allowNull: false }) : source.gross;
  return createObligation({ user, officeId: source.officeId, body: {
    direction: "RECEIVABLE", agreementId: ta._id, chargeType: source.chargeType, label: `${source.label || source.chargeType} (recovered)`,
    dueDate: body.dueDate || source.dueDate, gross: amount, gstPercent: ta.gstPercent, billReference: source.billReference || String(source._id), notes: text(body.notes, 500),
  } });
};

const loadObligation = async (companyId, id) => {
  if (!isId(id)) throw new EnterpriseError(400, "Invalid item");
  const ob = await Obligation.findOne({ _id: id, companyId });
  if (!ob) throw new EnterpriseError(404, "Item not found");
  return ob;
};

/* A promise to pay is a follow-up, not a payment: the balance stays (2.5). */
const addPromise = async ({ user, id, body }) => {
  const ob = await loadObligation(user.companyId, id);
  ob.promises.push({ promisedDate: dateOf(body.promisedDate, "Promised date", { required: true }), amount: money(body.amount, "Promised amount"), note: text(body.note, 500), ...by(user) });
  await ob.save();
  return ob;
};
const addFollowUp = async ({ user, id, body }) => {
  const ob = await loadObligation(user.companyId, id);
  ob.followUps.push({ note: text(body.note, 1000), nextFollowUpAt: dateOf(body.nextFollowUpAt, "Next follow-up"), ...by(user) });
  await ob.save();
  return ob;
};
const setDispute = async ({ user, id, body }) => {
  const ob = await loadObligation(user.companyId, id);
  ob.disputed = Boolean(body.disputed);
  ob.disputeReason = ob.disputed ? text(body.reason, 500) : "";
  if (ob.disputed && !ob.disputeReason) throw new EnterpriseError(400, "Say what is disputed");
  ob.followUps.push({ note: ob.disputed ? `Disputed: ${ob.disputeReason}` : "Dispute closed", ...by(user) });
  await ob.save();
  return ob;
};
/* Waive or adjust part of an item: Admin / Manager, always with a reason (2.5). */
const addAdjustment = async ({ user, id, body }) => {
  if (!isManager(user)) throw new EnterpriseError(403, "Only Admin or Manager can waive or adjust an amount");
  const ob = await loadObligation(user.companyId, id);
  const amount = money(body.amount, "Adjustment", { allowNull: false });
  const reason = text(body.reason, 500);
  if (!reason) throw new EnterpriseError(400, "Give a reason for the adjustment");
  const view = F.obligationView(ob.toObject());
  if (amount > view.balance + 0.009) throw new EnterpriseError(400, `Only ${view.balance} is outstanding`);
  ob.adjustments.push({ amount, kind: body.kind === "WAIVER" ? "WAIVER" : "ADJUSTMENT", reason, ...by(user) });
  await ob.save();
  return ob;
};

/* ------------------------------------------------------- transactions -- */

const sanitizeAllocations = (list) => (Array.isArray(list) ? list : []).slice(0, 200).map((a) => {
  if (!isId(a.obligationId)) throw new EnterpriseError(400, "Invalid item in the allocation");
  return { obligationId: a.obligationId, cash: money(a.cash, "Allocated cash") || 0, tds: money(a.tds, "Allocated TDS") || 0 };
}).filter((a) => a.cash > 0 || a.tds > 0);

const applyAllocations = async ({ user, tx, allocations }) => {
  if (!allocations.length) return;
  const ids = allocations.map((a) => a.obligationId);
  const obligations = await Obligation.find({ _id: { $in: ids }, companyId: user.companyId });
  // Check against what's already allocated on this transaction too.
  const prior = { ...tx.toObject(), amount: F.round2(tx.amount - tx.allocations.reduce((s, x) => s + x.cash, 0)), tdsAmount: F.round2((tx.tdsAmount || 0) - tx.allocations.reduce((s, x) => s + x.tds, 0)) };
  F.validateAllocations({ transaction: prior, allocations, obligations: obligations.map((o) => o.toObject()) });
  for (const a of allocations) {
    const ob = obligations.find((o) => String(o._id) === String(a.obligationId));
    ob.settlements.push({ transactionId: tx._id, cash: a.cash, tds: a.tds, at: tx.date });
    // eslint-disable-next-line no-await-in-loop
    await ob.save();
    const existing = tx.allocations.find((x) => String(x.obligationId) === String(a.obligationId));
    if (existing) { existing.cash = F.round2(existing.cash + a.cash); existing.tds = F.round2(existing.tds + a.tds); } else tx.allocations.push(a);
  }
  await tx.save();
};

const recordTransaction = async ({ user, officeId, body }) => {
  const office = await loadOffice(user.companyId, officeId);
  const tx = new Transaction({
    companyId: user.companyId, officeId: office._id,
    direction: enumOf(body.direction, ["PAYABLE", "RECEIVABLE"], "Direction"),
    date: dateOf(body.date, "Payment date", { required: true }),
    amount: money(body.amount, "Amount", { allowNull: false }),
    tdsAmount: money(body.tdsAmount, "TDS") || 0,
    mode: enumOf(body.mode, E.PAYMENT_MODES, "Payment mode", "BANK_TRANSFER"),
    reference: text(body.reference, 200), bankReference: text(body.bankReference, 200), tdsCertificateRef: text(body.tdsCertificateRef, 200), notes: text(body.notes, 1000),
    attachments: sanitizeAttachments(body.attachments, user),
    enteredBy: user._id, enteredByName: user.name || "",
  });
  if (tx.amount + tx.tdsAmount <= 0) throw new EnterpriseError(400, "Enter the amount paid");
  await Files.assertFiles(user, tx.attachments);
  const allocations = sanitizeAllocations(body.allocations);
  // Validate before saving anything, so a bad allocation leaves no half payment.
  if (allocations.length) {
    const obligations = await Obligation.find({ _id: { $in: allocations.map((a) => a.obligationId) }, companyId: user.companyId }).lean();
    F.validateAllocations({ transaction: tx.toObject(), allocations, obligations });
  }
  await tx.save();
  await applyAllocations({ user, tx, allocations });
  if (allocations.length) {
    tx.history.push({ ...by(user), change: `Allocated ${allocations.length} obligation(s) at payment entry` });
    await tx.save();
  }
  // A payment to a landlord: their payment advice on WhatsApp (never throws).
  if (tx.direction === "PAYABLE") require("./enterpriseWhatsApp.service").landlordPaymentAdvice({ companyId: user.companyId, tx: tx.toObject() }).catch(() => {});
  return F.transactionView(tx.toObject());
};

const allocateTransaction = async ({ user, id, body }) => {
  if (!isId(id)) throw new EnterpriseError(400, "Invalid payment");
  const tx = await Transaction.findOne({ _id: id, companyId: user.companyId });
  if (!tx) throw new EnterpriseError(404, "Payment not found");
  const allocations = sanitizeAllocations(body.allocations);
  await applyAllocations({ user, tx, allocations });
  if (allocations.length) {
    tx.history.push({ ...by(user), change: `Allocated ${allocations.length} additional obligation(s)` });
    await tx.save();
  }
  return F.transactionView(tx.toObject());
};

/* -------------------------------------------------- deposits / fit-out -- */

/* The board portal's figures for one bill (5.3), as read off the portal at the manual check. */
const portalFields = (body) => {
  const out = {};
  if (has(body, "portalOutstanding")) out.portalOutstanding = money(body.portalOutstanding, "Outstanding on the portal");
  if (has(body, "portalBillingPeriod")) out.portalBillingPeriod = text(body.portalBillingPeriod, 60);
  if (has(body, "portalDueDate")) out.portalDueDate = dateOf(body.portalDueDate, "Due date on the portal");
  if (has(body, "portalConsumerName")) out.portalConsumerName = text(body.portalConsumerName, 200);
  return out;
};

const payStatus = (amount, paid) => (paid >= amount ? "PAID" : paid > 0 ? "PARTIALLY_PAID" : "OUTSTANDING");

/*
 * Registration / stamp duty (4.5), electricity bills (5.2) and TDS / GST
 * records (6.2, 7). Each keeps its date, payment status and proof.
 */
const otherLedgerFields = async ({ user, office, kind, body, base }) => {
  if (kind === "AGREEMENT_EXPENSE") {
    const side = enumOf(body.side, E.AGREEMENT_SIDES, "Agreement side (landlord / tenant)");
    const agreementId = body.agreementId || (side === "OWNER" ? office.ownerAgreementId : office.tenantAgreementId) || null;
    if (agreementId && !(await Agreement.exists({ _id: agreementId, companyId: user.companyId, officeId: office._id, side }))) throw new EnterpriseError(400, "Choose an agreement on this office and side");
    const amountPaid = has(body, "amountPaid") && body.amountPaid !== "" && body.amountPaid !== null ? money(body.amountPaid, "Amount paid") : base.amount;
    if (amountPaid > base.amount) throw new EnterpriseError(400, "Paid can't be more than the expense");
    return { side, agreementId, expenseType: enumOf(body.expenseType, E.AGREEMENT_EXPENSE_TYPES, "Expense type", "REGISTRATION"), amountPaid, paymentStatus: payStatus(base.amount, amountPaid), paymentDate: dateOf(body.paymentDate, "Payment date") };
  }
  if (kind === "ELECTRICITY") {
    const billingMonth = dateOf(body.billingMonth, "Billing month", { required: true });
    const amountPaid = money(body.amountPaid, "Amount paid") || 0;
    if (amountPaid > base.amount) throw new EnterpriseError(400, "Paid can't be more than the bill");
    return {
      billingMonth: new Date(Date.UTC(billingMonth.getUTCFullYear(), billingMonth.getUTCMonth(), 1)),
      dueDate: dateOf(body.dueDate, "Due date"), amountPaid, paymentStatus: payStatus(base.amount, amountPaid), paymentDate: dateOf(body.paymentDate, "Payment date"),
      provider: text(body.provider, 200) || office.electricity?.provider || "",
      portalAmount: money(body.portalAmount, "Amount on the electricity portal"),
      ...portalFields(body),
      ...(body.portalAmount !== undefined && body.portalAmount !== "" && body.portalAmount !== null ? { portalCheckedAt: new Date(), portalCheckedByName: user.name || "" } : {}),
    };
  }
  // TAX
  const side = enumOf(body.side, E.AGREEMENT_SIDES, "Side (landlord / tenant)");
  const agreementId = body.agreementId || (side === "OWNER" ? office.ownerAgreementId : office.tenantAgreementId) || null;
  const fy = text(body.financialYear, 9) || F.financialYearOf(base.date);
  if (!/^\d{4}-\d{2}$/.test(fy)) throw new EnterpriseError(400, "Financial year looks like 2026-27");
  return {
    side, agreementId,
    taxType: enumOf(body.taxType, E.TAX_TYPES, "Tax type"),
    taxStatus: enumOf(body.taxStatus, E.TAX_STATUSES, "Tax status", "PENDING"),
    financialYear: fy, period: text(body.period, 20),
    baseAmount: money(body.baseAmount, "Taxable amount"), rate: pct(body.rate, "Rate %"),
    paymentDate: dateOf(body.paymentDate, "Deposit / payment date"),
  };
};

const addLedgerEntry = async ({ user, officeId, body }) => {
  const office = await loadOffice(user.companyId, officeId);
  const kind = enumOf(body.kind, E.LEDGER_KINDS, "Entry kind");
  const base = {
    companyId: user.companyId, officeId: office._id, kind,
    // An electricity bill without its own date is dated to its billing month.
    date: dateOf(body.date || (kind === "ELECTRICITY" ? body.billingMonth : null), "Date", { required: true }),
    amount: money(body.amount, "Amount", { allowNull: false }),
    reference: text(body.reference, 200), proofUrl: text(body.proofUrl, 1000), notes: text(body.notes, 1000),
    attachments: sanitizeAttachments(body.attachments, user),
    enteredBy: user._id, enteredByName: user.name || "",
  };
  await Files.assertFiles(user, [...base.attachments, ...(base.proofUrl ? [{ url: base.proofUrl }] : [])]);
  if (kind === "DEPOSIT") {
    const side = enumOf(body.side, E.AGREEMENT_SIDES, "Side");
    const agreementId = body.agreementId || (side === "OWNER" ? office.ownerAgreementId : office.tenantAgreementId);
    const agreement = agreementId ? await Agreement.findOne({ _id: agreementId, companyId: user.companyId, officeId: office._id, side }).select("depositRequired").lean() : null;
    if (agreementId && !agreement) throw new EnterpriseError(400, "Choose an agreement on this office and deposit side");
    const entryType = enumOf(body.entryType, E.DEPOSIT_ENTRY_TYPES, "Entry type");
    if (["PAID", "COLLECTED"].includes(entryType) && !agreement) throw new EnterpriseError(400, "Link this deposit to its agreement");
    if (side === "OWNER" && entryType === "COLLECTED") throw new EnterpriseError(400, "On the owner side the company pays the deposit (Paid), it doesn't collect it");
    if (side === "TENANT" && entryType === "PAID") throw new EnterpriseError(400, "On the tenant side the company collects the deposit (Collected)");
    const reason = text(body.reason, 500);
    if (["DEDUCTION", "ADJUSTMENT"].includes(entryType) && !reason) throw new EnterpriseError(400, "Give a reason for the deduction or adjustment");
    if (["REFUND", "DEDUCTION", "ADJUSTMENT"].includes(entryType)) {
      const entries = await Ledger.find({ companyId: user.companyId, officeId: office._id, kind: "DEPOSIT" }).lean();
      const ledger = F.depositLedger(entries, side, null, agreementId);
      if (base.amount > ledger.outstanding + 0.009) throw new EnterpriseError(400, `Only ${ledger.outstanding} of this deposit is still held`);
    }
    const history = [{ ...by(user), byName: user.name || "", before: null, after: { side, entryType, amount: base.amount, agreementId } }];
    return Ledger.create({ ...base, side, entryType, reason, agreementId, history, expectedSettlementDate: dateOf(body.expectedSettlementDate, "Expected settlement date") });
  }
  if (["AGREEMENT_EXPENSE", "ELECTRICITY", "TAX"].includes(kind)) {
    const extra = await otherLedgerFields({ user, office, kind, body, base });
    return Ledger.create({ ...base, ...extra, history: [{ ...by(user), before: null, after: { kind, amount: base.amount, ...extra } }] });
  }
  const amountPaid = money(body.amountPaid, "Amount paid") || 0;
  if (amountPaid > base.amount) throw new EnterpriseError(400, "Paid can't be more than the bill");
  return Ledger.create({
    ...base,
    category: enumOf(body.category, E.EXPENSE_CATEGORIES, "Category", "OTHER"),
    vendor: text(body.vendor, 200), amountPaid,
    paymentStatus: amountPaid >= base.amount ? "PAID" : amountPaid > 0 ? "PARTIALLY_PAID" : "OUTSTANDING",
    warrantyUntil: dateOf(body.warrantyUntil, "Warranty until"),
    equipmentDetails: text(body.equipmentDetails, 1000),
    maintenanceUntil: dateOf(body.maintenanceUntil, "Maintenance until"),
    history: [{ ...by(user), before: null, after: { amount: base.amount, amountPaid, category: body.category, vendor: text(body.vendor, 200) } }],
  });
};

const updateExpense = async ({ user, id, body }) => {
  if (!isId(id)) throw new EnterpriseError(400, "Invalid entry");
  const row = await Ledger.findOne({ _id: id, companyId: user.companyId, kind: { $in: ["EXPENSE", "AGREEMENT_EXPENSE", "ELECTRICITY", "TAX"] } });
  if (!row) throw new EnterpriseError(404, "Entry not found");
  const before = row.toObject();
  if (has(body, "amountPaid")) {
    const paid = money(body.amountPaid, "Amount paid") || 0;
    if (paid > row.amount) throw new EnterpriseError(400, "Paid can't be more than the bill");
    row.amountPaid = paid;
    row.paymentStatus = payStatus(row.amount, paid);
  }
  if (has(body, "paymentDate")) row.paymentDate = dateOf(body.paymentDate, "Payment date");
  if (row.kind === "ELECTRICITY" && has(body, "portalAmount")) {
    row.portalAmount = money(body.portalAmount, "Amount on the electricity portal");
    row.portalCheckedAt = row.portalAmount === null ? null : new Date();
    row.portalCheckedByName = row.portalAmount === null ? "" : user.name || "";
  }
  if (row.kind === "ELECTRICITY") Object.assign(row, portalFields(body));
  if (row.kind === "TAX" && has(body, "taxStatus")) {
    const status = enumOf(body.taxStatus, E.TAX_STATUSES, "Tax status");
    if (status === "VERIFIED" && !isManager(user)) throw new EnterpriseError(403, "Only Admin or Manager can mark a TDS / GST record verified");
    row.taxStatus = status;
  }
  ["vendor", "notes", "reference", "proofUrl", "equipmentDetails"].forEach((k) => { if (has(body, k)) row[k] = text(body[k], ["proofUrl", "equipmentDetails"].includes(k) ? 1000 : 500); });
  if (has(body, "maintenanceUntil")) row.maintenanceUntil = dateOf(body.maintenanceUntil, "Maintenance until");
  row.history.push({ ...by(user), before, after: { amount: row.amount, amountPaid: row.amountPaid, paymentStatus: row.paymentStatus, paymentDate: row.paymentDate, taxStatus: row.taxStatus, portalAmount: row.portalAmount, vendor: row.vendor, notes: row.notes, reference: row.reference, proofUrl: row.proofUrl, equipmentDetails: row.equipmentDetails, maintenanceUntil: row.maintenanceUntil } });
  await row.save();
  return row;
};

/* ------------------------------------------------- notice / occupancy -- */

/* Put a notice into effect: agreement on notice, office in Notice Period (11). */
const activateNotice = async ({ agreement, user = null, today = new Date() }) => {
  agreement.notice.status = "ACTIVE";
  agreement.notice.activatedAt = new Date();
  if (agreement.status === "ACTIVE") agreement.status = "NOTICE";
  await agreement.save();
  if (agreement.side !== "TENANT") return;
  const office = await Office.findOne({ _id: agreement.officeId, companyId: agreement.companyId });
  if (office && String(office.tenantAgreementId) === String(agreement._id) && office.operationalStatus !== "NOTICE_EXIT") {
    setOfficeStatus(office, "NOTICE_EXIT", user, { date: agreement.notice.activationDate || today, note: `Notice from ${F.startOfDay(agreement.notice.activationDate).toISOString().slice(0, 10)}` });
    office.history.push({ ...by(user), byName: user?.name || "Reminder sweep", change: `Notice period started; expected vacating ${F.startOfDay(agreement.notice.expectedVacatingDate).toISOString().slice(0, 10)}` });
    await office.save();
  }
};

/*
 * Record a notice (11): when it starts and how long it runs. The expected
 * vacating date is worked out; on the start date the agreement and office go
 * to notice (now, or by the reminder sweep on that day) and an alert goes to
 * the assigned employee and management.
 */
const recordNotice = async ({ user, agreementId, body, today = new Date() }) => {
  if (!isId(agreementId)) throw new EnterpriseError(400, "Invalid agreement");
  const agreement = await Agreement.findOne({ _id: agreementId, companyId: user.companyId });
  if (!agreement) throw new EnterpriseError(404, "Agreement not found");
  if (body.withdraw === true) {
    if (!["SCHEDULED", "ACTIVE"].includes(agreement.notice?.status)) throw new EnterpriseError(400, "There is no notice to withdraw");
    const wasActive = agreement.notice.status === "ACTIVE";
    agreement.notice.status = "WITHDRAWN";
    agreement.notice.remarks = [agreement.notice.remarks, text(body.remarks, 500) && `Withdrawn: ${text(body.remarks, 500)}`].filter(Boolean).join(" | ").slice(0, 1000);
    if (agreement.status === "NOTICE") agreement.status = "ACTIVE";
    agreement.noticeReceivedDate = null; agreement.noticeExpiryDate = null;
    agreement.amendments.push({ ...by(user), note: "Notice withdrawn", changes: ["notice"] });
    await agreement.save();
    if (wasActive && agreement.side === "TENANT") {
      const office = await Office.findOne({ _id: agreement.officeId, companyId: user.companyId });
      if (office && office.operationalStatus === "NOTICE_EXIT") { setOfficeStatus(office, "OCCUPIED", user, { note: "Notice withdrawn" }); await office.save(); }
    }
    return agreement;
  }
  if (!["ACTIVE", "NOTICE"].includes(agreement.status)) throw new EnterpriseError(400, "Notice can be recorded on an active agreement only");
  const activationDate = dateOf(body.activationDate, "Notice activation date", { required: true });
  const durationMonths = intOf(body.durationMonths, "Notice duration (months)", 120);
  const durationDays = intOf(body.durationDays, "Notice duration (days)", 3650);
  const months = durationMonths || (!durationDays ? agreement.noticePeriodMonths : null);
  const expected = has(body, "expectedVacatingDate") && body.expectedVacatingDate ? dateOf(body.expectedVacatingDate, "Expected vacating date") : F.noticeEndDate(activationDate, { months, days: durationDays });
  if (!expected) throw new EnterpriseError(400, "Enter the notice duration (months or days)");
  if (expected < activationDate) throw new EnterpriseError(400, "The vacating date can't be before the notice starts");
  let documentId = null;
  if (body.documentUrl) {
    const doc = await uploadDocument({ user, body: { scope: "AGREEMENT", agreementId: agreement._id, officeId: agreement.officeId, label: `Notice ${activationDate.toISOString().slice(0, 10)}`, category: "NOTICE", url: body.documentUrl, name: body.documentName } });
    documentId = doc._id;
  }
  agreement.notice = {
    status: "SCHEDULED", activationDate, durationMonths: months || null, durationDays: durationMonths ? null : durationDays || null,
    expectedVacatingDate: expected, givenBy: enumOf(body.givenBy, ["TENANT", "COMPANY", "LANDLORD"], "Notice given by", agreement.side === "TENANT" ? "TENANT" : "LANDLORD"),
    remarks: text(body.remarks, 1000), documentId, recordedBy: user._id, recordedByName: user.name || "", recordedAt: new Date(), activatedAt: null,
  };
  agreement.noticeReceivedDate = activationDate;
  agreement.noticeExpiryDate = expected;
  agreement.amendments.push({ ...by(user), note: `Notice recorded from ${activationDate.toISOString().slice(0, 10)}, vacating ${expected.toISOString().slice(0, 10)}`, changes: ["notice", "noticeReceivedDate", "noticeExpiryDate"] });
  await agreement.save();
  if (F.startOfDay(activationDate) <= F.startOfDay(today)) await activateNotice({ agreement, user, today });
  return agreement;
};

/* The reminder sweep puts notices into effect on their start date. */
const activateDueNotices = async ({ companyId, today = new Date() }) => {
  const due = await Agreement.find({ companyId, "notice.status": "SCHEDULED", "notice.activationDate": { $lte: F.startOfDay(today) } });
  for (const agreement of due) {
    // eslint-disable-next-line no-await-in-loop
    await activateNotice({ agreement, today });
  }
  return due.length;
};

/*
 * End the current tenant's occupancy (12.1): the agreement is closed with
 * its vacating and last billable dates, future unbilled rows are removed,
 * and the office is free for the next tenant. Nothing is deleted - the
 * tenant, agreement, documents, payments and deposits stay as history.
 */
const endOccupancy = async ({ user, officeId, body }) => {
  if (!isManager(user)) throw new EnterpriseError(403, "Only Admin or Manager can end a tenant's occupancy");
  const office = await loadOffice(user.companyId, officeId);
  if (!office.tenantAgreementId) throw new EnterpriseError(400, "This office has no current tenant");
  const agreement = await Agreement.findOne({ _id: office.tenantAgreementId, companyId: user.companyId });
  if (!agreement) throw new EnterpriseError(404, "Tenant agreement not found");
  const vacatingDate = dateOf(body.vacatingDate, "Vacating date", { required: true });
  // Recorded once the tenant has left; until then the notice period covers it.
  if (vacatingDate > F.startOfDay(body.today || new Date())) throw new EnterpriseError(400, "The tenant hasn't vacated yet. Record the notice now, and end the occupancy on or after the vacating date.");
  const billingEnd = dateOf(body.billingEndDate, "Last billable date") || (agreement.billingEndDate && agreement.billingEndDate < vacatingDate ? agreement.billingEndDate : vacatingDate);
  const nextStatus = enumOf(body.nextStatus, E.OPERATIONAL_STATUSES, "Office status after the tenant leaves", "READY_VACANT");
  const previous = agreement.toObject();
  agreement.vacatingDate = vacatingDate;
  agreement.billingEndDate = billingEnd;
  agreement.status = agreement.endDate && F.startOfDay(agreement.endDate) <= vacatingDate ? "EXPIRED" : "TERMINATED";
  agreement.occupancyEndedAt = vacatingDate;
  agreement.occupancyEndReason = text(body.reason, 500);
  if (["SCHEDULED", "ACTIVE"].includes(agreement.notice?.status)) agreement.notice.status = "COMPLETED";
  if (has(body, "closeOutNotes")) agreement.closeOutNotes = text(body.closeOutNotes, 3000);
  agreement.amendments.push({ ...by(user), note: `Occupancy ended ${vacatingDate.toISOString().slice(0, 10)}${agreement.occupancyEndReason ? ` - ${agreement.occupancyEndReason}` : ""}`, changes: ["vacatingDate", "billingEndDate", "status", "occupancyEndedAt"], before: { status: previous.status, billingEndDate: previous.billingEndDate, vacatingDate: previous.vacatingDate }, after: { status: agreement.status, billingEndDate: billingEnd, vacatingDate } });
  await agreement.save();
  const schedule = await regenerateSchedule({ user, agreement });
  office.tenantAgreementId = null;
  setOfficeStatus(office, nextStatus, user, { date: F.addDays(vacatingDate, 1), note: `Tenant agreement ${agreement.agreementCode} ended` });
  office.history.push({ ...by(user), change: `Tenant agreement ${agreement.agreementCode} ended on ${vacatingDate.toISOString().slice(0, 10)}; office ${nextStatus}` });
  await office.save();
  return { agreement, office, schedule };
};

/* Each tenant period of an office with its money, tax, deposits, notice and documents (12.2, 12.3). */
const occupancyRows = ({ agreements, tenants, obligations, transactions, ledger, documents = [], today = new Date() }) => agreements
  .filter((a) => a.side === "TENANT")
  .map((a) => {
    const tenant = tenants.find((t) => String(t._id) === String(a.tenantId)) || null;
    const obs = obligations.filter((o) => String(o.agreementId || "") === String(a._id)).map((o) => (o.status ? o : F.obligationView(o, today)));
    const obIds = new Set(obs.map((o) => String(o._id)));
    const txs = transactions.filter((t) => (t.allocations || []).some((x) => obIds.has(String(x.obligationId))));
    const deps = F.depositLedger(ledger.filter((l) => l.kind === "DEPOSIT"), "TENANT", a.depositRequired ?? null, a._id);
    const sum = (rows, fn) => F.round2(rows.reduce((s2, r) => s2 + (Number(fn(r)) || 0), 0));
    return {
      agreementId: a._id, agreementCode: a.agreementCode, officeId: a.officeId,
      tenantId: a.tenantId, tenantName: tenant?.legalName || "", tradeName: tenant?.tradeName || "",
      contacts: (tenant?.contacts || []).filter((c) => c.active !== false).map((c) => ({ role: c.role, name: c.name, phone: c.phone, email: c.email })),
      ...F.occupancyPeriod(a, today),
      agreementStatus: a.status,
      rent: a.baseRent, maintenance: F.maintenanceMonthly(a.maintenance), depositRequired: a.depositRequired,
      billed: sum(obs, (o) => o.totalDue), received: sum(obs, (o) => o.paidCash), tdsByTenant: sum(obs, (o) => o.paidTds), gst: sum(obs, (o) => o.taxAmount), outstanding: sum(obs, (o) => o.balance),
      payments: txs.length,
      deposit: { collected: deps.paidOrCollected, refunded: deps.refunded, deducted: F.round2(deps.deducted + deps.adjusted), held: deps.outstanding },
      notice: a.notice?.status ? a.notice : null,
      endReason: a.occupancyEndReason || "",
      documents: documents.filter((d) => String(d.agreementId || "") === String(a._id) || (tenant && String(d.tenantId || "") === String(tenant._id))).length,
      taxRecords: ledger.filter((l) => l.kind === "TAX" && String(l.agreementId || "") === String(a._id)).length,
      renewalOf: a.renewalOfAgreementId ? (agreements.find((x) => String(x._id) === String(a.renewalOfAgreementId))?.agreementCode || "earlier agreement") : "",
      renewedBy: a.renewedByAgreementId ? (agreements.find((x) => String(x._id) === String(a.renewedByAgreementId))?.agreementCode || "later agreement") : "",
      noticeDocument: Boolean(a.notice?.documentId || a.notice?.documentUrl),
    };
  })
  .sort((x, y) => new Date(y.from || 0) - new Date(x.from || 0));

/* ------------------------------------------------------------- views -- */

const loadOfficeBundle = async (companyId, officeIds) => {
  const ids = officeIds.map((id) => new mongoose.Types.ObjectId(String(id)));
  const [agreements, obligations, ledger, tenants] = await Promise.all([
    Agreement.find({ companyId, officeId: { $in: ids } }).lean(),
    Obligation.find({ companyId, officeId: { $in: ids } }).sort({ dueDate: 1 }).lean(),
    Ledger.find({ companyId, officeId: { $in: ids } }).lean(),
    Tenant.find({ companyId }).select("_id legalName tradeName entityType contacts tenantCode").lean(),
  ]);
  return { agreements, obligations, ledger, tenants };
};

const summarizeOffice = async ({ companyId, office, bundle, today = new Date(), withChecklist = true }) => {
  const agreements = bundle.agreements.filter((a) => String(a.officeId) === String(office._id));
  const ownerAgreement = agreements.find((a) => String(a._id) === String(office.ownerAgreementId)) || null;
  const tenantAgreement = agreements.find((a) => String(a._id) === String(office.tenantAgreementId)) || null;
  const tenant = tenantAgreement ? bundle.tenants.find((t) => String(t._id) === String(tenantAgreement.tenantId)) || null : null;
  const obligations = bundle.obligations.filter((o) => String(o.officeId) === String(office._id)).map((o) => F.obligationView(o, today));
  const ledger = bundle.ledger.filter((l) => String(l.officeId) === String(office._id));
  const deposits = {
    OWNER: F.depositLedger(ledger.filter((l) => l.kind === "DEPOSIT"), "OWNER", ownerAgreement?.depositRequired ?? null, ownerAgreement ? renewalChain(agreements, ownerAgreement) : undefined),
    TENANT: F.depositLedger(ledger.filter((l) => l.kind === "DEPOSIT"), "TENANT", tenantAgreement?.depositRequired ?? null, tenantAgreement ? renewalChain(agreements, tenantAgreement) : undefined),
  };
  if (ownerAgreement?.depositExpectedSettlementDate && !deposits.OWNER.expectedSettlementDate) deposits.OWNER.expectedSettlementDate = ownerAgreement.depositExpectedSettlementDate;
  if (tenantAgreement?.depositExpectedSettlementDate && !deposits.TENANT.expectedSettlementDate) deposits.TENANT.expectedSettlementDate = tenantAgreement.depositExpectedSettlementDate;
  const fitOut = F.fitOutSummary(office, ledger.filter((l) => l.kind === "EXPENSE"));
  const checklist = withChecklist && tenant ? await tenantChecklist({ companyId, tenant, agreementId: tenantAgreement?._id || null }) : null;
  const month = (dir) => {
    const t = F.startOfDay(today);
    const start = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1));
    const end = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0));
    return F.round2(obligations.filter((o) => o.direction === dir && new Date(o.dueDate) >= start && new Date(o.dueDate) <= end).reduce((a, o) => a + o.totalDue, 0));
  };
  const outstanding = (dir, overdueOnly) => F.round2(obligations.filter((o) => o.direction === dir && o.balance > 0 && (!overdueOnly || o.daysOverdue > 0)).reduce((a, o) => a + o.balance, 0));
  const alerts = F.officeAlerts({ office, ownerAgreement, tenantAgreement, obligations, deposits, missingDocuments: checklist?.missing || 0, ledger, today });
  const setupCosts = F.round2(ledger.filter((l) => l.kind === "AGREEMENT_EXPENSE").reduce((a, l) => a + (Number(l.amount) || 0), 0));
  const vacancy = F.vacancyCost({ office, ownerAgreement, tenantAgreement, ledger, today });
  return {
    office,
    ownerAgreement,
    tenantAgreement,
    tenant,
    obligations,
    deposits,
    fitOut,
    checklist,
    alerts,
    metrics: F.officeMetrics({ office, ownerAgreement, tenantAgreement, fitOut, setupCosts, today }),
    vacancy,
    ledger,
    financial: {
      payableThisMonth: month("PAYABLE"),
      receivableThisMonth: month("RECEIVABLE"),
      payableOutstanding: outstanding("PAYABLE", false),
      receivableOutstanding: outstanding("RECEIVABLE", false),
      payableOverdue: outstanding("PAYABLE", true),
      receivableOverdue: outstanding("RECEIVABLE", true),
    },
  };
};

/* "Aditya Gateway - 607A": the building and the unit (2.2). */
const officeDisplayName = (o) => [o?.name, o?.unit].filter(Boolean).join(" – ");

const listOffices = async ({ user, today = new Date() }) => {
  const offices = await Office.find({ companyId: user.companyId }).populate("assignedTo", "name").sort({ officeCode: 1 }).lean();
  if (!offices.length) return { offices: [] };
  const bundle = await loadOfficeBundle(user.companyId, offices.map((o) => o._id));
  const rows = [];
  for (const office of offices) {
    // eslint-disable-next-line no-await-in-loop
    const s = await summarizeOffice({ companyId: user.companyId, office, bundle, today });
    const tenantIsCurrent = F.agreementEffective(s.tenantAgreement, today);
    rows.push({ ...office, statusHistory: undefined, history: undefined, displayName: officeDisplayName(office), holdingCostMonthly: s.metrics.holdingCostMonthly, contributionMonthly: s.metrics.operatingContributionMonthly, vacancyDays: s.vacancy.currentlyVacant ? F.daysBetween(s.vacancy.vacantSince || office.createdAt, today) + 1 : 0, noticeStatus: s.tenantAgreement?.notice?.status || "", expectedVacatingDate: ["SCHEDULED", "ACTIVE"].includes(s.tenantAgreement?.notice?.status) ? s.tenantAgreement.notice.expectedVacatingDate : null, tenantId: tenantIsCurrent ? s.tenant?._id || null : null, tenantName: tenantIsCurrent ? (s.tenant?.tradeName || s.tenant?.legalName || "") : "", ownerAgreementStatus: s.ownerAgreement?.status || "", tenantAgreementStatus: tenantIsCurrent ? s.tenantAgreement.status : "", financial: s.financial, fitOut: s.fitOut, alertCount: s.alerts.length, highAlerts: s.alerts.filter((a) => a.severity === "high").length });
  }
  return { offices: rows };
};

const listAgreements = async ({ companyId }) => {
  const agreements = await Agreement.find({ companyId }).sort({ createdAt: -1 }).lean();
  if (!agreements.length) return { agreements: [] };
  const officeIds = [...new Set(agreements.map((a) => String(a.officeId)))];
  const tenantIds = [...new Set(agreements.map((a) => String(a.tenantId || "")).filter(Boolean))];
  const ownerIds = [...new Set(agreements.map((a) => String(a.enterpriseOwnerId || "")).filter(Boolean))];
  const [offices, tenants, owners] = await Promise.all([
    Office.find({ companyId, _id: { $in: officeIds } }).select("name unit officeCode address").lean(),
    Tenant.find({ companyId, _id: { $in: tenantIds } }).select("legalName tradeName").lean(),
    EnterpriseOwner.find({ companyId, _id: { $in: ownerIds } }).select("name ownerCode").lean(),
  ]);
  const officeById = new Map(offices.map((o) => [String(o._id), o]));
  const tenantById = new Map(tenants.map((t) => [String(t._id), t]));
  const ownerById = new Map(owners.map((c) => [String(c._id), c]));
  return { agreements: agreements.map((agreement) => {
    const office = officeById.get(String(agreement.officeId));
    const tenant = tenantById.get(String(agreement.tenantId || ""));
    const owner = ownerById.get(String(agreement.enterpriseOwnerId || ""));
    return { ...agreement, officeName: office ? officeDisplayName(office) : "", officeCode: office?.officeCode || "", officeAddress: office?.address || "", partyName: agreement.side === "TENANT" ? (tenant?.tradeName || tenant?.legalName || "") : (owner?.name || ""), enterpriseOwner: owner || null };
  }) };
};

const listDocuments = async ({ companyId }) => {
  const documents = await Doc.find({ companyId }).sort({ updatedAt: -1 }).lean();
  if (!documents.length) return { documents: [] };
  const ids = (key) => [...new Set(documents.map((doc) => String(doc[key] || "")).filter(Boolean))];
  const [offices, tenants, agreements] = await Promise.all([
    Office.find({ companyId, _id: { $in: ids("officeId") } }).select("name unit officeCode").lean(),
    Tenant.find({ companyId, _id: { $in: ids("tenantId") } }).select("legalName tradeName").lean(),
    Agreement.find({ companyId, _id: { $in: ids("agreementId") } }).select("agreementCode side").lean(),
  ]);
  const byId = (rows) => new Map(rows.map((row) => [String(row._id), row]));
  const officeById = byId(offices); const tenantById = byId(tenants); const agreementById = byId(agreements);
  return { documents: documents.map((doc) => ({
    ...doc,
    office: officeById.get(String(doc.officeId || "")) || null,
    tenant: tenantById.get(String(doc.tenantId || "")) || null,
    agreement: agreementById.get(String(doc.agreementId || "")) || null,
    latestVersion: doc.versions?.at(-1) || null,
  })) };
};

const officeDetail = async ({ user, id, today = new Date() }) => {
  const office = (await loadOffice(user.companyId, id)).toObject();
  const bundle = await loadOfficeBundle(user.companyId, [office._id]);
  const s = await summarizeOffice({ companyId: user.companyId, office, bundle, today });
  const [transactions, documents, landlord, inventory, assignedUser, otherContacts] = await Promise.all([
    Transaction.find({ companyId: user.companyId, officeId: office._id }).sort({ date: -1 }).limit(500).lean(),
    Doc.find({ companyId: user.companyId, $or: [{ officeId: office._id }, ...(s.tenant ? [{ tenantId: s.tenant._id }] : [])] }).sort({ updatedAt: -1 }).lean(),
    s.ownerAgreement?.enterpriseOwnerId ? EnterpriseOwner.findOne({ _id: s.ownerAgreement.enterpriseOwnerId, companyId: user.companyId }).lean() : null,
    office.inventoryId ? require("../models/Inventory").findOne({ _id: office.inventoryId, companyId: user.companyId }).select("propertyId projectName unitNumber").lean() : null,
    office.assignedTo ? require("../models/User").findOne({ _id: office.assignedTo, companyId: user.companyId }).select("name role").lean() : null,
    s.ownerAgreement?.otherContactIds?.length ? Contact.find({ _id: { $in: s.ownerAgreement.otherContactIds }, companyId: user.companyId }).select("name phone kind roles contactCode").lean() : [],
  ]);
  const agreements = bundle.agreements.filter((a) => String(a.officeId) === String(office._id)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const officeLedger = bundle.ledger.filter((l) => String(l.officeId) === String(office._id));
  const allDocs = await Doc.find({ companyId: user.companyId, $or: [{ officeId: office._id }, { agreementId: { $in: agreements.map((a) => a._id) } }, { tenantId: { $in: agreements.map((a) => a.tenantId).filter(Boolean) } }] }).select("agreementId tenantId").lean();
  const statement = (from, to) => F.officeStatement({ office, ownerAgreement: s.ownerAgreement, tenantAgreement: s.tenantAgreement, obligations: s.obligations, transactions: transactions.map(F.transactionView), ledger: officeLedger, from, to, today });
  return {
    ...s,
    displayName: officeDisplayName(office),
    statement: { lifetime: statement(null, null) },
    taxSummary: F.taxSummary(s.obligations, officeLedger),
    tdsQuarters: F.tdsQuarters(s.obligations, officeLedger),
    gstMonths: F.gstMonths(s.obligations, officeLedger),
    occupancy: occupancyRows({ agreements, tenants: bundle.tenants, obligations: s.obligations, transactions, ledger: officeLedger, documents: allDocs, today }),
    operator: await getOperator(user.companyId),
    // Every record linked to this office (13), so nothing sits on its own.
    links: (() => {
      const count = (kind) => officeLedger.filter((l) => l.kind === kind).length;
      const tenantAgreements = agreements.filter((a) => a.side === "TENANT");
      return {
        building: office.buildingId ? { id: office.buildingId, name: office.name } : null,
        landlord: landlord ? { id: landlord._id, name: landlord.name || landlord.legalName || "" } : null,
        ownerAgreements: agreements.filter((a) => a.side === "OWNER").length,
        tenantAgreements: tenantAgreements.length,
        tenants: new Set(tenantAgreements.map((a) => String(a.tenantId || "")).filter(Boolean)).size,
        renewals: agreements.filter((a) => a.renewalOfAgreementId).length,
        notices: agreements.filter((a) => a.notice?.status).length,
        obligations: s.obligations.length,
        transactions: transactions.length,
        deposits: count("DEPOSIT"),
        electricityBills: count("ELECTRICITY"),
        fitOutExpenses: count("EXPENSE"),
        registrationExpenses: count("AGREEMENT_EXPENSE"),
        taxRecords: count("TAX"),
        documents: allDocs.length,
      };
    })(),
    landlordKyc: landlord ? await ownerKyc({ companyId: user.companyId, owner: landlord }) : null,
    landlord,
    otherContacts,
    assignedUser,
    reminders: await Reminder.find({ companyId: user.companyId, officeId: office._id, status: "OPEN" }).sort({ dueDate: 1 }).lean(),
    inventory,
    agreements,
    tenantHistory: agreements.filter((a) => a.side === "TENANT").map((a) => ({ ...a, tenant: bundle.tenants.find((t) => String(t._id) === String(a.tenantId)) || null })),
    escalations: {
      OWNER: s.ownerAgreement ? F.escalationSchedule(s.ownerAgreement) : [],
      TENANT: s.tenantAgreement ? F.escalationSchedule(s.tenantAgreement) : [],
    },
    transactions: transactions.map(F.transactionView),
    documents,
    ledger: bundle.ledger.filter((l) => String(l.officeId) === String(office._id)).sort((a, b) => new Date(b.date) - new Date(a.date)),
  };
};

/* Portfolio dashboard (2.10). */
/*
 * The date range a report or dashboard covers (10.4): this month, a quarter,
 * a financial year (April - March) or custom dates.
 */
const periodRange = (query = {}, today = new Date()) => {
  const t = F.startOfDay(today);
  const y = t.getUTCFullYear(); const m = t.getUTCMonth();
  const period = String(query.period || (query.from || query.to ? "CUSTOM" : "MONTH")).toUpperCase();
  if (period === "CUSTOM") return { period, from: query.from ? dateOf(query.from, "From") : null, to: query.to ? dateOf(query.to, "To") : null };
  if (period === "ALL") return { period, from: null, to: null };
  if (period === "QUARTER") {
    // A chosen FY quarter (Q1 = Apr–Jun ... Q4 = Jan–Mar), else the current one.
    if (query.quarter) {
      const q = String(query.quarter).toUpperCase();
      const fy = query.financialYear || F.financialYearOf(t);
      const r = F.financialYearRange(fy);
      if (!r || !/^Q[1-4]$/.test(q)) throw new EnterpriseError(400, "Choose a financial year like 2026-27 and a quarter Q1–Q4");
      const start = new Date(Date.UTC(r.from.getUTCFullYear(), 3 + (Number(q[1]) - 1) * 3, 1));
      return { period, quarter: q, financialYear: fy, from: start, to: new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 3, 0)) };
    }
    const q = Math.floor(m / 3) * 3; return { period, from: new Date(Date.UTC(y, q, 1)), to: new Date(Date.UTC(y, q + 3, 0)) };
  }
  if (period === "FY") { const r = F.financialYearRange(query.financialYear || F.financialYearOf(t)); if (!r) throw new EnterpriseError(400, "Financial year looks like 2026-27"); return { period, ...r, financialYear: query.financialYear || F.financialYearOf(t) }; }
  if (period === "LAST_MONTH") return { period, from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 0)) };
  if (query.month) {
    if (!/^\d{4}-\d{2}$/.test(String(query.month))) throw new EnterpriseError(400, "Month looks like 2026-11");
    const [yy, mm] = String(query.month).split("-").map(Number);
    return { period: "MONTH", month: query.month, from: new Date(Date.UTC(yy, mm - 1, 1)), to: new Date(Date.UTC(yy, mm, 0)) };
  }
  return { period: "MONTH", from: new Date(Date.UTC(y, m, 1)), to: new Date(Date.UTC(y, m + 1, 0)) };
};

const dashboard = async ({ user, query = {}, today = new Date() }) => {
  const range = periodRange(query, today);
  const offices = await Office.find({ companyId: user.companyId }).lean();
  const bundle = offices.length ? await loadOfficeBundle(user.companyId, offices.map((o) => o._id)) : null;
  const summaries = [];
  for (const office of offices) {
    // eslint-disable-next-line no-await-in-loop
    summaries.push(await summarizeOffice({ companyId: user.companyId, office, bundle, today }));
  }
  const sum = (fn) => F.round2(summaries.reduce((a, s) => a + (fn(s) || 0), 0));
  const allTx = offices.length ? await Transaction.find({ companyId: user.companyId, officeId: { $in: offices.map((o) => o._id) } }).lean() : [];
  const statements = summaries.map((s) => F.officeStatement({ office: s.office, ownerAgreement: s.ownerAgreement, tenantAgreement: s.tenantAgreement, obligations: s.obligations, transactions: allTx.filter((x) => String(x.officeId) === String(s.office._id)), ledger: s.ledger, from: range.from, to: range.to, today }));
  const t = F.startOfDay(today);
  const in30 = F.addDays(t, 30);
  const upcoming = summaries.flatMap((s) => s.obligations.filter((o) => o.balance > 0 && new Date(o.dueDate) >= t && new Date(o.dueDate) <= in30).map((o) => ({ ...o, officeName: officeDisplayName(s.office) })));
  const collections = summaries.flatMap((s) => s.obligations.filter((o) => o.direction === "RECEIVABLE" && o.daysOverdue > 0).map((o) => ({
    _id: o._id, officeId: s.office._id, officeName: officeDisplayName(s.office), tenantName: s.tenant?.tradeName || s.tenant?.legalName || "", label: o.label, dueDate: o.dueDate, balance: o.balance, daysOverdue: o.daysOverdue, status: o.status,
    lastContact: o.lastFollowUp?.at || null, promisedDate: o.latestPromise?.promisedDate || null, nextFollowUpAt: o.nextFollowUpAt, assignedTo: s.office.assignedTo || null,
  }))).sort((a, b) => b.daysOverdue - a.daysOverdue);
  return {
    generatedAt: new Date(),
    portfolio: (() => {
      const count = (bucket) => offices.filter((o) => E.STATUS_BUCKETS[bucket].includes(o.operationalStatus)).length;
      // Occupancy % = occupied / total x 100 (10.1); an office on notice is still occupied.
      const occupied = offices.filter((o) => ["OCCUPIED", "NOTICE_EXIT"].includes(o.operationalStatus)).length;
      const vacant = offices.filter((o) => E.HOLDING_STATUSES.includes(o.operationalStatus)).length;
      const pctOf = (n) => (offices.length ? F.round2((n / offices.length) * 100) : 0);
      return {
        offices: offices.length, occupied, vacant,
        fitOut: count("FIT_OUT"), ready: count("READY"), notice: count("NOTICE"), underMaintenance: count("UNDER_MAINTENANCE"),
        occupancyPercent: pctOf(occupied), vacancyPercent: pctOf(vacant),
        byStatus: Object.fromEntries(E.OPERATIONAL_STATUSES.map((st) => [st, offices.filter((o) => o.operationalStatus === st).length])),
      };
    })(),
    range,
    statement: F.addStatements(statements),
    reconciliation: (() => { const r = F.reconcile({ statement: F.addStatements(statements), officeStatements: statements, obligations: bundle ? bundle.obligations : [], transactions: allTx, ledger: bundle ? bundle.ledger : [], from: range.from, to: range.to }); return { ok: r.ok, failed: r.checks.filter((c) => !c.ok).length, checks: r.checks.length }; })(),
    officeStatements: summaries.map((s, i) => ({ officeId: s.office._id, name: officeDisplayName(s.office), officeCode: s.office.officeCode, status: s.office.operationalStatus, ...statements[i], setupInvestment: s.fitOut.totalInvestment, fitOutBudget: s.fitOut.budget, fitOutVariance: s.fitOut.totalVariance })),
    holding: {
      monthly: sum((s) => (E.HOLDING_STATUSES.includes(s.office.operationalStatus) ? s.metrics.holdingCostMonthly : 0)),
      accumulated: sum((s) => s.vacancy.accumulated),
      currentVacancy: sum((s) => s.vacancy.current?.accumulated || 0),
    },
    // 8: landlord rent runs on every office; rental income only on the occupied ones.
    liability: (() => {
      const occ = (s) => ["OCCUPIED", "NOTICE_EXIT"].includes(s.office.operationalStatus);
      const withLease = summaries.filter((s) => s.metrics.ownerRentMonthly > 0);
      return {
        leasedOffices: withLease.length,
        rentPayableMonthly: sum((s) => s.metrics.ownerRentMonthly),
        earningOffices: summaries.filter((s) => occ(s) && s.metrics.tenantRentMonthly > 0).length,
        rentalIncomeMonthly: sum((s) => (occ(s) ? s.metrics.tenantRentMonthly : 0)),
        rentOnEmptyOffices: sum((s) => (occ(s) ? 0 : s.metrics.ownerRentMonthly)),
      };
    })(),
    investment: { fitOut: sum((s) => s.fitOut.actual), electricityConnection: sum((s) => s.fitOut.electricityConnection), total: sum((s) => s.fitOut.totalInvestment) },
    upcomingVacancies: summaries.flatMap((s) => s.alerts.filter((a) => a.type === "UPCOMING_VACANCY").map((a) => ({ officeId: s.office._id, officeName: officeDisplayName(s.office), tenantName: s.tenant?.tradeName || s.tenant?.legalName || "", date: a.date, onNotice: ["SCHEDULED", "ACTIVE"].includes(s.tenantAgreement?.notice?.status) }))).sort((a, b) => new Date(a.date) - new Date(b.date)),
    thisMonth: { payable: sum((s) => s.financial.payableThisMonth), receivable: sum((s) => s.financial.receivableThisMonth) },
    overdue: { payable: sum((s) => s.financial.payableOverdue), receivable: sum((s) => s.financial.receivableOverdue) },
    upcoming30: { payable: F.round2(upcoming.filter((o) => o.direction === "PAYABLE").reduce((a, o) => a + o.balance, 0)), receivable: F.round2(upcoming.filter((o) => o.direction === "RECEIVABLE").reduce((a, o) => a + o.balance, 0)), items: upcoming.length },
    deposits: { heldByLandlords: sum((s) => s.deposits.OWNER.outstanding), owedToTenants: sum((s) => s.deposits.TENANT.outstanding) },
    fitOut: { budget: sum((s) => s.fitOut.budget), actual: sum((s) => s.fitOut.actual), totalInvestment: sum((s) => s.fitOut.totalInvestment), overBudgetOffices: summaries.filter((s) => s.fitOut.overBudget).length, withoutBill: sum((s) => s.fitOut.withoutBill) },
    monthlyContribution: sum((s) => s.metrics.operatingContributionMonthly),
    collections,
    alerts: summaries.flatMap((s) => s.alerts).slice(0, 200),
    officesNeedingAction: summaries.filter((s) => s.alerts.some((a) => a.severity === "high")).map((s) => ({ _id: s.office._id, name: officeDisplayName(s.office), officeCode: s.office.officeCode, high: s.alerts.filter((a) => a.severity === "high").length })),
  };
};

/* Rows for the Excel report (2.10), filtered by office and date range. */
const report = async ({ user, query = {}, today = new Date() }) => {
  const range = periodRange({ period: query.period || "CUSTOM", ...query }, today);
  const { from, to } = range;
  const filter = { companyId: user.companyId };
  if (isId(query.officeId)) filter._id = query.officeId;
  const offices = await Office.find(filter).lean();
  const bundle = offices.length ? await loadOfficeBundle(user.companyId, offices.map((o) => o._id)) : { agreements: [], obligations: [], ledger: [], tenants: [] };
  const inRange = (d) => (!from || new Date(d) >= from) && (!to || new Date(d) <= to);
  const officeName = new Map(offices.map((o) => [String(o._id), `${o.officeCode} ${officeDisplayName(o)}`]));
  const summaries = [];
  for (const office of offices) {
    // eslint-disable-next-line no-await-in-loop
    summaries.push(await summarizeOffice({ companyId: user.companyId, office, bundle, today, withChecklist: false }));
  }
  const transactions = await Transaction.find({ companyId: user.companyId, officeId: { $in: offices.map((o) => o._id) } }).lean();
  const statements = summaries.map((s) => ({ office: officeName.get(String(s.office._id)), officeId: s.office._id, status: s.office.operationalStatus, ...F.officeStatement({ office: s.office, ownerAgreement: s.ownerAgreement, tenantAgreement: s.tenantAgreement, obligations: s.obligations, transactions: transactions.filter((x) => String(x.officeId) === String(s.office._id)), ledger: s.ledger, from, to, today }) }));
  return {
    from, to, period: range.period,
    statements,
    portfolioStatement: F.addStatements(statements),
    reconciliation: F.reconcile({ statement: F.addStatements(statements), officeStatements: statements, obligations: bundle.obligations, transactions, ledger: bundle.ledger, from, to }),
    taxSummary: summaries.flatMap((s) => F.taxSummary(s.obligations, s.ledger).map((r) => ({ office: officeName.get(String(s.office._id)), ...r }))),
    occupancy: summaries.flatMap((s) => occupancyRows({ agreements: bundle.agreements.filter((a) => String(a.officeId) === String(s.office._id)), tenants: bundle.tenants, obligations: s.obligations, transactions, ledger: s.ledger, today }).map((r) => ({ office: officeName.get(String(s.office._id)), ...r }))),
    agreementExpenses: bundle.ledger.filter((l) => l.kind === "AGREEMENT_EXPENSE" && inRange(l.date)).map((l) => ({ office: officeName.get(String(l.officeId)), date: l.date, side: l.side, type: l.expenseType, amount: l.amount, paid: l.amountPaid, status: l.paymentStatus, paymentDate: l.paymentDate })),
    electricity: bundle.ledger.filter((l) => l.kind === "ELECTRICITY" && inRange(l.billingMonth || l.date)).map((l) => ({ office: officeName.get(String(l.officeId)), billingMonth: l.billingMonth, provider: l.provider, amount: l.amount, portalAmount: l.portalAmount, difference: l.portalAmount == null ? null : F.round2(l.amount - l.portalAmount), dueDate: l.dueDate, paid: l.amountPaid, status: l.paymentStatus, paymentDate: l.paymentDate })),
    offices: summaries.map((s) => ({ office: officeName.get(String(s.office._id)), officeId: s.office._id, status: s.office.operationalStatus, tenant: s.tenant?.legalName || "", ownerRent: s.metrics.ownerRentMonthly, tenantRent: s.metrics.tenantRentMonthly, holdingCost: s.metrics.holdingCostMonthly, vacancyDays: s.vacancy.days, vacancyCost: s.vacancy.accumulated, contribution: s.metrics.operatingContributionMonthly, fitOutBudget: s.fitOut.budget, fitOutActual: s.fitOut.actual, paybackMonths: s.metrics.paybackMonths, payableOverdue: s.financial.payableOverdue, receivableOverdue: s.financial.receivableOverdue })),
    obligations: summaries.flatMap((s) => s.obligations.filter((o) => inRange(o.dueDate)).map((o) => ({ office: officeName.get(String(o.officeId)), side: o.direction, type: o.chargeType, label: o.label, dueDate: o.dueDate, gross: o.gross, tax: o.taxAmount, tdsExpected: o.tdsExpected, cashSettled: o.paidCash, tdsSettled: o.paidTds, adjusted: o.adjusted, balance: o.balance, status: o.status, daysOverdue: o.daysOverdue }))),
    transactions: transactions.filter((t) => inRange(t.date)).map((t) => ({ ...F.transactionView(t), office: officeName.get(String(t.officeId)) })),
    deposits: summaries.flatMap((s) => ["OWNER", "TENANT"].map((side) => ({ office: officeName.get(String(s.office._id)), side, ...s.deposits[side], entries: undefined }))),
    fitOut: bundle.ledger.filter((l) => l.kind === "EXPENSE" && inRange(l.date)).map((l) => ({ office: officeName.get(String(l.officeId)), date: l.date, category: l.category, vendor: l.vendor, amount: l.amount, paid: l.amountPaid, status: l.paymentStatus })),
    deadlines: summaries.flatMap((s) => s.alerts.filter((a) => ["LEASE_EXPIRY", "ESCALATION", "LOCK_IN_END", "NOTICE_DEADLINE", "NOTICE_RUNNING"].includes(a.type))),
    maintenance: summaries.map((s) => {
      const m = (dir) => s.obligations.filter((o) => o.direction === dir && o.chargeType === "MAINTENANCE" && inRange(o.dueDate));
      return { office: officeName.get(String(s.office._id)), ownerBilled: F.round2(m("PAYABLE").reduce((a, o) => a + o.totalDue, 0)), ownerPaid: F.round2(m("PAYABLE").reduce((a, o) => a + o.settled, 0)), tenantBilled: F.round2(m("RECEIVABLE").reduce((a, o) => a + o.totalDue, 0)), tenantCollected: F.round2(m("RECEIVABLE").reduce((a, o) => a + o.settled, 0)), variance: F.round2(m("RECEIVABLE").reduce((a, o) => a + o.totalDue, 0) - m("PAYABLE").reduce((a, o) => a + o.totalDue, 0)) };
    }),
  };
};

/*
 * Everything about one owner or one tenant on one page (Enhancement Nov 2026):
 * their profile and contacts, every agreement with its terms, money each way,
 * deposits, TDS / GST and notice, the offices involved, and all their
 * documents. Nothing here is stored; it is read from the records.
 */
const agreementCard = ({ a, office, obligations, transactions, ledger, documents, today }) => {
  const all = obligations.filter((o) => String(o.agreementId || "") === String(a._id)).map((o) => (o.status ? o : F.obligationView(o, today)));
  // Billed and outstanding count what has fallen due; later rows are shown as upcoming.
  const obs = all.filter((o) => F.startOfDay(o.dueDate) <= F.startOfDay(today) || (o.settlements || []).length);
  const upcoming = all.filter((o) => !obs.includes(o));
  const ids = new Set(all.map((o) => String(o._id)));
  const txs = transactions.filter((t) => (t.allocations || []).some((x) => ids.has(String(x.obligationId))));
  const sum = (rows, fn) => F.round2(rows.reduce((acc, r) => acc + (Number(fn(r)) || 0), 0));
  const dep = F.depositLedger(ledger.filter((l) => l.kind === "DEPOSIT" && String(l.officeId) === String(a.officeId)), a.side, a.depositRequired ?? null, a._id);
  return {
    ...a,
    officeName: office ? officeDisplayName(office) : "", officeCode: office?.officeCode || "", officeAddress: office?.address || "", officeStatus: office?.operationalStatus || "",
    isCurrent: office ? String(office[a.side === "OWNER" ? "ownerAgreementId" : "tenantAgreementId"] || "") === String(a._id) : false,
    rentNow: F.currentRent(a, today) || (F.agreementEffective(a, today) ? 0 : null),
    maintenanceMonthly: F.maintenanceMonthly(a.maintenance),
    escalationHistory: F.escalationSchedule(a),
    period: F.occupancyPeriod(a, today),
    money: {
      billed: sum(obs, (o) => o.totalDue), gst: sum(obs, (o) => o.taxAmount), settledCash: sum(obs, (o) => o.paidCash), tds: sum(obs, (o) => o.paidTds),
      tdsExpected: sum(obs, (o) => o.tdsExpected), outstanding: sum(obs, (o) => o.balance), overdue: sum(obs.filter((o) => o.daysOverdue > 0), (o) => o.balance),
      upcoming: sum(upcoming, (o) => o.balance), upcomingItems: upcoming.length,
      dueNow: all.filter((o) => o.balance > 0).sort((x, y) => new Date(x.dueDate) - new Date(y.dueDate)).slice(0, 5).map((o) => ({ _id: o._id, label: o.label || o.chargeType, dueDate: o.dueDate, balance: o.balance, status: o.status, daysOverdue: o.daysOverdue })),
    },
    payments: txs.map((t) => ({ _id: t._id, date: t.date, amount: t.amount, tdsAmount: t.tdsAmount, mode: t.mode, reference: t.reference || t.bankReference || "", attachments: t.attachments || [] })).sort((x, y) => new Date(y.date) - new Date(x.date)),
    deposit: { required: dep.required, paidOrCollected: dep.paidOrCollected, refunded: dep.refunded, deducted: F.round2(dep.deducted + dep.adjusted), held: dep.outstanding, shortfall: dep.shortfall },
    agreementExpenses: ledger.filter((l) => l.kind === "AGREEMENT_EXPENSE" && String(l.agreementId || "") === String(a._id)),
    taxRecords: ledger.filter((l) => l.kind === "TAX" && String(l.agreementId || "") === String(a._id)),
    documents: documents.filter((d) => String(d.agreementId || "") === String(a._id)),
  };
};

const partyDetail = async ({ user, kind, id, today = new Date() }) => {
  if (!isId(id)) throw new EnterpriseError(400, kind === "owner" ? "Invalid owner" : "Invalid tenant");
  const companyId = user.companyId;
  const party = kind === "owner"
    ? await EnterpriseOwner.findOne({ _id: id, companyId }).lean()
    : await Tenant.findOne({ _id: id, companyId }).lean();
  if (!party) throw new EnterpriseError(404, kind === "owner" ? "Enterprise Owner not found" : "Tenant not found");
  const agreements = await Agreement.find(kind === "owner" ? { companyId, side: "OWNER", enterpriseOwnerId: party._id } : { companyId, side: "TENANT", tenantId: party._id }).sort({ commencementDate: -1, createdAt: -1 }).lean();
  const officeIds = [...new Set(agreements.map((a) => String(a.officeId)))];
  const [offices, obligations, transactions, ledger, documents] = await Promise.all([
    Office.find({ companyId, _id: { $in: officeIds } }).lean(),
    Obligation.find({ companyId, agreementId: { $in: agreements.map((a) => a._id) } }).lean(),
    Transaction.find({ companyId, officeId: { $in: officeIds } }).lean(),
    Ledger.find({ companyId, officeId: { $in: officeIds } }).lean(),
    Doc.find({ companyId, $or: [{ agreementId: { $in: agreements.map((a) => a._id) } }, kind === "owner" ? { ownerId: party._id } : { tenantId: party._id }] }).sort({ updatedAt: -1 }).lean(),
  ]);
  const officeById = new Map(offices.map((o) => [String(o._id), o]));
  const cards = agreements.map((a) => agreementCard({ a, office: officeById.get(String(a.officeId)), obligations, transactions, ledger, documents, today }));
  const sum = (fn) => F.round2(cards.reduce((acc, c) => acc + (Number(fn(c)) || 0), 0));
  const current = cards.filter((c) => c.isCurrent && ["ACTIVE", "NOTICE"].includes(c.status));
  const out = {
    kind, party,
    summary: {
      offices: offices.length,
      currentAgreements: current.length,
      totalAgreements: cards.length,
      monthlyRent: F.round2(current.reduce((acc, c) => acc + (Number(c.rentNow) || 0), 0)),
      billed: sum((c) => c.money.billed), settled: sum((c) => c.money.settledCash), tds: sum((c) => c.money.tds), upcoming: sum((c) => c.money.upcoming),
      outstanding: sum((c) => c.money.outstanding), overdue: sum((c) => c.money.overdue),
      depositHeld: sum((c) => c.deposit.held),
    },
    offices: offices.map((o) => ({ _id: o._id, name: officeDisplayName(o), officeCode: o.officeCode, address: o.address, status: o.operationalStatus })),
    agreements: cards,
    // Files of the person or entity itself (KYC, company papers), apart from agreement papers.
    documents: documents.filter((d) => !d.agreementId),
  };
  if (kind === "owner") {
    out.kyc = await ownerKyc({ companyId, owner: party });
    const views = obligations.map((o) => F.obligationView(o, today));
    const theirs = ledger.filter((l) => agreements.some((a) => String(a._id) === String(l.agreementId)));
    out.tdsQuarters = F.tdsQuarters(views, theirs);
    out.gstMonths = F.gstMonths(views, theirs);
  }
  else {
    const latest = current[0] || cards[0] || null;
    out.checklist = await tenantChecklist({ companyId, tenant: party, agreementId: latest?._id || null });
    out.tdsQuarters = F.tdsQuarters(obligations.map((o) => F.obligationView(o, today)), ledger.filter((l) => agreements.some((a) => String(a._id) === String(l.agreementId))));
    out.gstMonths = F.gstMonths(obligations.map((o) => F.obligationView(o, today)), ledger.filter((l) => agreements.some((a) => String(a._id) === String(l.agreementId))));
    out.occupancy = occupancyRows({ agreements, tenants: [party], obligations, transactions, ledger, documents, today })
      .map((r) => ({ ...r, officeName: officeById.get(String(r.officeId)) ? officeDisplayName(officeById.get(String(r.officeId))) : "" }));
  }
  return out;
};

/* Buildings and their units (2.2): one building, many office units. */
const listBuildings = async ({ companyId }) => {
  const offices = await Office.find({ companyId }).select("name address buildingKey buildingId unit floor officeCode operationalStatus").sort({ name: 1, unit: 1 }).lean();
  const records = await require("../models/Building").find({ companyId, _id: { $in: offices.map((o) => o.buildingId).filter(Boolean) } }).select("buildingCode name address").lean();
  const recordById = new Map(records.map((b) => [String(b._id), b]));
  const map = new Map();
  offices.forEach((o) => {
    const rec = o.buildingId ? recordById.get(String(o.buildingId)) : null;
    const key = rec ? String(rec._id) : o.buildingKey || buildingKeyOf(o.name);
    const b = map.get(key) || { key, _id: rec?._id || null, buildingCode: rec?.buildingCode || "", name: rec?.name || o.name, address: rec?.address || o.address, units: [] };
    b.units.push({ _id: o._id, unit: o.unit, floor: o.floor, officeCode: o.officeCode, status: o.operationalStatus });
    if (!b.address && o.address) b.address = o.address;
    map.set(key, b);
  });
  return { buildings: [...map.values()] };
};

/* Previous and current tenants across offices, searchable (12.2 / 12.3). */
const occupancyHistory = async ({ user, query = {}, today = new Date() }) => {
  const filter = { companyId: user.companyId };
  if (isId(query.officeId)) filter._id = query.officeId;
  const offices = await Office.find(filter).lean();
  if (!offices.length) return { rows: [] };
  const bundle = await loadOfficeBundle(user.companyId, offices.map((o) => o._id));
  const transactions = await Transaction.find({ companyId: user.companyId, officeId: { $in: offices.map((o) => o._id) } }).lean();
  const q = text(query.q, 100).toLowerCase();
  const rows = offices.flatMap((office) => occupancyRows({
    agreements: bundle.agreements.filter((a) => String(a.officeId) === String(office._id)),
    tenants: bundle.tenants,
    obligations: bundle.obligations.filter((o) => String(o.officeId) === String(office._id)),
    transactions: transactions.filter((x) => String(x.officeId) === String(office._id)),
    ledger: bundle.ledger.filter((l) => String(l.officeId) === String(office._id)),
    today,
  }).map((r) => ({ ...r, officeName: officeDisplayName(office), officeCode: office.officeCode })));
  const status = String(query.status || "").toUpperCase();
  return { rows: rows.filter((r) => (!status || r.status === status) && (!q || [r.tenantName, r.tradeName, r.officeName, r.officeCode, r.agreementCode, ...r.contacts.map((c) => `${c.name} ${c.phone} ${c.email}`)].join(" ").toLowerCase().includes(q))) };
};

/* ---------------------------------------------------------- reminders -- */

const isoDay = (d) => (d ? F.startOfDay(d).toISOString().slice(0, 10) : "");
const weekOf = (d) => { const t = F.startOfDay(d); return isoDay(F.addDays(t, -((t.getUTCDay() + 6) % 7))); };

/*
 * The same alert gives the same key, so it is sent once. Overdue money is
 * reminded again each week, a vacant office each month, while it lasts.
 */
const reminderKey = (alert, office, today) => {
  const base = `${office._id}:${alert.type}`;
  if (["OVERDUE_COLLECTION", "OVERDUE_PAYABLE"].includes(alert.type)) return `${base}:week-${weekOf(today)}`;
  if (alert.type === "VACANT_EXPOSURE") return `${base}:month-${isoDay(today).slice(0, 7)}`;
  return `${base}:${alert.message}:${isoDay(alert.date)}`.slice(0, 300);
};

/*
 * Reminder sweep (2.10, "operational reminders"): works out every office's
 * alerts, files each new one as a reminder for the Admin, Managers and the
 * office's assigned employee, and sends it to their phones / browsers when
 * push is set up. Reminders whose alert has gone are cleared.
 */
const runReminders = async ({ companyId = null, today = new Date() } = {}) => {
  const push = require("./push.service");
  const User = require("../models/User");
  const companies = companyId ? [companyId] : await Office.distinct("companyId");
  let created = 0;
  let cleared = 0;
  for (const cid of companies) {
    // Notices whose start date has come take effect first (11).
    // eslint-disable-next-line no-await-in-loop
    await activateDueNotices({ companyId: cid, today });
    // Renewals whose start date has come become the current agreement (13).
    // eslint-disable-next-line no-await-in-loop
    await switchDueRenewals({ companyId: cid, today });
    // eslint-disable-next-line no-await-in-loop
    const offices = await Office.find({ companyId: cid }).lean();
    if (!offices.length) continue;
    // eslint-disable-next-line no-await-in-loop
    const [bundle, managers] = await Promise.all([
      loadOfficeBundle(cid, offices.map((o) => o._id)),
      User.find({ companyId: cid, role: { $in: E.ENTERPRISE_ROLES }, isActive: { $ne: false } }).select("_id").lean(),
    ]);
    const seen = [];
    for (const office of offices) {
      // eslint-disable-next-line no-await-in-loop
      const s = await summarizeOffice({ companyId: cid, office, bundle, today, withChecklist: false });
      for (const alert of s.alerts.filter((a) => E.REMINDER_TYPES.includes(a.type))) {
        const key = reminderKey(alert, office, today);
        seen.push(key);
        // eslint-disable-next-line no-await-in-loop
        const existing = await Reminder.findOne({ companyId: cid, key });
        if (existing) {
          if (existing.status !== "DONE") {
            Object.assign(existing, { status: "OPEN", lastSeenAt: new Date(), message: alert.message, amount: alert.amount ?? null, severity: alert.severity });
            // eslint-disable-next-line no-await-in-loop
            await existing.save();
          }
          continue;
        }
        const users = [...new Set([...managers.map((u) => String(u._id)), office.assignedTo ? String(office.assignedTo) : ""].filter(Boolean))];
        let reminder;
        try {
          // eslint-disable-next-line no-await-in-loop
          reminder = await Reminder.create({
            companyId: cid, officeId: office._id, officeName: officeDisplayName(office), key, type: alert.type, severity: alert.severity, message: alert.message,
            dueDate: alert.date || null, amount: alert.amount ?? null, notifiedUserIds: users, notifiedAt: new Date(),
          });
        } catch (error) {
          if (error.code === 11000) continue;
          throw error;
        }
        created += 1;
        const when = alert.date ? ` · ${new Date(alert.date).toLocaleDateString("en-IN")}` : "";
        const amount = alert.amount ? ` · Rs ${Number(alert.amount).toLocaleString("en-IN")}` : "";
        push.sendToUsers(users, { title: `${officeDisplayName(office)}: ${alert.message}`, body: `Enterprise Leasing${when}${amount}`, url: `/enterprise/offices/${office._id}`, tag: `enterprise-${office._id}-${alert.type}` }).catch(() => {});
        // And on WhatsApp, to the member responsible (high alerts by default; never throws).
        require("./enterpriseWhatsApp.service").alertTeam({ companyId: cid, office, reminder, managerIds: managers.map((u) => u._id) }).catch(() => {});
      }
    }
    // eslint-disable-next-line no-await-in-loop
    const gone = await Reminder.updateMany({ companyId: cid, status: "OPEN", key: { $nin: seen } }, { $set: { status: "CLEARED" } });
    cleared += gone.modifiedCount || 0;
  }
  return { created, cleared };
};

const listReminders = async ({ user, query = {} }) => {
  const status = ["OPEN", "DONE", "CLEARED"].includes(String(query.status || "").toUpperCase()) ? String(query.status).toUpperCase() : "OPEN";
  const filter = { companyId: user.companyId, status };
  if (isId(query.officeId)) filter.officeId = query.officeId;
  const rows = await Reminder.find(filter).sort({ dueDate: 1, createdAt: -1 }).limit(300).lean();
  const order = { high: 0, medium: 1, low: 2 };
  return { reminders: rows.sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3)) };
};

const markReminderDone = async ({ user, id, body = {} }) => {
  if (!isId(id)) throw new EnterpriseError(400, "Invalid reminder");
  const row = await Reminder.findOne({ _id: id, companyId: user.companyId });
  if (!row) throw new EnterpriseError(404, "Reminder not found");
  row.status = "DONE";
  row.doneBy = user._id; row.doneByName = user.name || ""; row.doneAt = new Date(); row.doneNote = text(body.note, 500);
  await row.save();
  return row;
};

module.exports = {
  checkDateCorrections,
  resolveBuilding,
  updateBuildingForUnits,
  linkOfficesToBuildings,
  partyDetail,
  buildingKeyOf,
  setOfficeStatus,
  deriveAgreement,
  ownerKyc,
  ownerChecklistItems,
  recordNotice,
  activateDueNotices,
  renewalBody,
  renewalChain,
  renewAgreement,
  switchDueRenewals,
  getOperator,
  updateOperator,
  endOccupancy,
  occupancyRows,
  officeDisplayName,
  periodRange,
  listBuildings,
  occupancyHistory,
  addAttachment,
  runReminders,
  listReminders,
  markReminderDone,
  EnterpriseError,
  sanitizeOffice,
  createOffice,
  updateOffice,
  sanitizeAgreement,
  createAgreement,
  updateAgreement,
  regenerateSchedule,
  sanitizeTenant,
  createTenant,
  updateTenant,
  createEnterpriseOwner,
  updateEnterpriseOwner,
  checklistFor,
  saveChecklist,
  tenantChecklist,
  uploadDocument,
  reviewDocument,
  createObligation,
  recoverFromTenant,
  addPromise,
  addFollowUp,
  setDispute,
  addAdjustment,
  recordTransaction,
  allocateTransaction,
  addLedgerEntry,
  updateExpense,
  listOffices,
  listAgreements,
  listDocuments,
  officeDetail,
  dashboard,
  report,
};
