// Enterprise Leasing on WhatsApp, through the company's WhatsApp app (owner's yes, 3 Dec 2026):
//   - enterprise_alert: a new reminder from the hourly check goes to the team member the office is
//     assigned to (or, with nobody assigned, the Admin / Managers), on top of the push notification.
//     Only alerts at ENTERPRISE_WHATSAPP_ALERTS severity or worse ("high" by default; "off" stops them).
//   - landlord_payment_advice: a payment recorded to a landlord goes to the landlord: amount, TDS,
//     period, UTR. The CRM never claims the landlord's agreement to WhatsApp (owner, 3 Dec 2026: the
//     lease is not consent); the WhatsApp app sends only to landlords who opted in there.
// Both purposes stay silent until a template is chosen for them in the WhatsApp app. Nothing here
// throws into the enterprise work that called it.
const logger = require("../config/logger");
const messages = require("./customerMessages.service");

const SEVERITY = { high: 0, medium: 1, low: 2 };
const minSeverity = () => String(process.env.ENTERPRISE_WHATSAPP_ALERTS || "high").trim().toLowerCase();
const rupees = (v) => (v === null || v === undefined || v === "" ? "" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const day = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }) : "");
const month = (d) => new Date(d).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "short", year: "numeric" });
const officeName = (o) => [o?.name, o?.unit].filter(Boolean).join(" – ") || o?.officeCode || "";

/** Should this alert go on WhatsApp at all? */
const alertWanted = (severity) => {
  const floor = minSeverity();
  if (!(floor in SEVERITY)) return false; // "off" or anything unknown
  return (SEVERITY[severity] ?? 9) <= SEVERITY[floor];
};

/** Who gets the alert: the office's assigned member, else the Admin / Managers. Those with a phone. */
const alertRecipients = async ({ companyId, office, managerIds = [] }) => {
  const User = require("../models/User");
  const ids = office?.assignedTo ? [office.assignedTo] : managerIds;
  if (!ids.length) return [];
  const users = await User.find({ _id: { $in: ids }, companyId, isActive: { $ne: false } }).select("name phone").lean();
  return users.filter((u) => u.phone);
};

/** After a reminder is filed (runReminders). */
const alertTeam = async ({ companyId, office, reminder, managerIds = [], now = new Date() }) => {
  try {
    if (!messages.isConfigured() || !reminder || !alertWanted(reminder.severity)) return 0;
    const users = await alertRecipients({ companyId, office, managerIds });
    let queued = 0;
    for (const user of users) {
      // eslint-disable-next-line no-await-in-loop
      const row = await messages.queueDeskMessage({
        companyId, phone: user.phone, purpose: "enterprise_alert", key: `ent-alert:${reminder._id}:${user._id}`,
        variables: { name: user.name || "", office: officeName(office), alert: String(reminder.message || "").slice(0, 300), date: day(reminder.dueDate), amount: rupees(reminder.amount) },
        // Our own team: they get the company's work alerts.
        consent: { given: true, at: now, source: "CRM team member (work alerts)" },
        refType: "enterprise_reminder", refId: String(reminder._id), now,
      });
      if (row) queued += 1;
    }
    return queued;
  } catch (error) {
    logger.warn({ error: error.message, message: "Enterprise WhatsApp alert failed" });
    return 0;
  }
};

/** After a payment to a landlord is recorded. */
const landlordPaymentAdvice = async ({ companyId, tx, now = new Date() }) => {
  try {
    if (!messages.isConfigured() || !tx || tx.direction !== "PAYABLE") return null;
    const Office = require("../models/EnterpriseOffice");
    const Agreement = require("../models/EnterpriseAgreement");
    const Owner = require("../models/EnterpriseOwner");
    const Obligation = require("../models/EnterpriseObligation");
    const Company = require("../models/Company");
    const office = await Office.findOne({ _id: tx.officeId, companyId }).lean();
    if (!office) return null;
    const obligations = (tx.allocations || []).length
      ? await Obligation.find({ _id: { $in: tx.allocations.map((a) => a.obligationId) }, companyId }).lean()
      : [];
    const agreementId = obligations.find((o) => o.agreementId)?.agreementId || office.ownerAgreementId;
    const agreement = agreementId ? await Agreement.findOne({ _id: agreementId, companyId }).lean() : null;
    const owner = agreement?.enterpriseOwnerId ? await Owner.findOne({ _id: agreement.enterpriseOwnerId, companyId }).lean() : null;
    const phone = owner?.phone || (owner?.contacts || []).find((c) => c.active !== false && c.phone)?.phone || "";
    if (!owner || !phone) return null;
    const company = await Company.findById(companyId).select("name legalName").lean();
    const months = [...new Set(obligations.filter((o) => o.periodStart).sort((a, b) => new Date(a.periodStart) - new Date(b.periodStart)).map((o) => month(o.periodStart)))];
    const period = months.length > 2 ? `${months[0]} – ${months[months.length - 1]}` : months.join(", ");
    return await messages.queueDeskMessage({
      companyId, phone, purpose: "landlord_payment_advice", key: `ent-pay:${tx._id}`,
      variables: {
        name: owner.name || owner.entityName || "", company: company?.legalName || company?.name || "", office: officeName(office),
        period, amount: rupees(tx.amount), tds: rupees(tx.tdsAmount || 0), date: day(tx.date), reference: tx.bankReference || tx.reference || "",
      },
      consent: null,
      refType: "enterprise_payment", refId: String(tx._id), now,
    });
  } catch (error) {
    logger.warn({ error: error.message, message: "Landlord payment advice on WhatsApp failed" });
    return null;
  }
};

module.exports = { alertTeam, landlordPaymentAdvice, alertWanted, alertRecipients };
