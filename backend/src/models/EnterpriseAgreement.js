const mongoose = require("mongoose");
const E = require("../constants/enterprise.constants");

/*
 * One agreement on one side of an Enterprise Office (2.2 / 2.3): the owner-side
 * master lease (side OWNER, with the landlord) or a tenant-side agreement
 * (side TENANT, with an EnterpriseTenant). Dates are kept separately because
 * signing, possession, commencement and rent commencement are often different
 * days, and lock-in, notice and expiry are different clauses. Every term the
 * schedule uses is data on the agreement, never a global rule.
 */
const escalationSchema = new mongoose.Schema({
  effectiveDate: { type: Date, required: true },
  method: { type: String, enum: E.ESCALATION_METHODS, required: true },
  // PERCENT: % on the rent in force; AMOUNT: added to it; NEW_RENT: replaces it.
  value: { type: Number, required: true, min: 0 },
  base: { type: String, enum: ["CURRENT_RENT", "BASE_RENT"], default: "CURRENT_RENT" },
  note: { type: String, trim: true, maxlength: 300, default: "" },
  // Generated from the agreement's repeating escalation rule (4.2); rebuilt when the rule changes.
  auto: { type: Boolean, default: false },
});

const chargeSchema = new mongoose.Schema({
  chargeType: { type: String, enum: E.CHARGE_TYPES, default: "OTHER" },
  label: { type: String, required: true, trim: true, maxlength: 120 },
  amount: { type: Number, required: true, min: 0 },
  frequency: { type: String, enum: E.CHARGE_FREQUENCIES, default: "MONTHLY" },
  dueDate: { type: Date, default: null },
  note: { type: String, trim: true, maxlength: 300, default: "" },
});

const enterpriseAgreementSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    agreementCode: { type: String, required: true, trim: true, maxlength: 20 },
    side: { type: String, enum: E.AGREEMENT_SIDES, required: true },
    officeId: { type: mongoose.Schema.Types.ObjectId, ref: "EnterpriseOffice", required: true, index: true },
    // As written in the executed document (lease deed, leave and licence, ...).
    agreementType: { type: String, trim: true, maxlength: 120, default: "" },
    status: { type: String, enum: E.AGREEMENT_STATUSES, default: "DRAFT" },
    // Owner side: kept in the Enterprise Owner directory, separate from CRM contacts.
    enterpriseOwnerId: { type: mongoose.Schema.Types.ObjectId, ref: "EnterpriseOwner", default: null },
    otherContactIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "CrmContact" }], default: [] },
    // Tenant side.
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: "EnterpriseTenant", default: null },

    signingDate: { type: Date, default: null },
    possessionDate: { type: Date, default: null },
    commencementDate: { type: Date, default: null },
    rentCommencementDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    billingEndDate: { type: Date, default: null },
    noticeDeadlineDate: { type: Date, default: null },
    renewalDecisionDate: { type: Date, default: null },
    // Agreement tenure in months (1 year 11 months = 23); the end date is worked out from it (4.3).
    tenureMonths: { type: Number, min: 0, default: null },
    lockInMonths: { type: Number, min: 0, default: null },
    lockInEndDate: { type: Date, default: null },
    noticePeriodMonths: { type: Number, min: 0, default: null },

    baseRent: { type: Number, min: 0, default: 0 },
    // Short months use their last calendar day for due days 29-31.
    rentDueDay: { type: Number, min: 1, max: 31, default: null },
    proration: { type: String, enum: ["DAILY", "FULL_PERIOD"], default: "DAILY" },
    escalationTiming: { type: String, enum: ["EFFECTIVE_DATE", "PERIOD_START"], default: "EFFECTIVE_DATE" },
    rentFreePeriods: { type: [{ startDate: { type: Date, required: true }, endDate: { type: Date, required: true }, note: String, _id: false }], default: [] },
    recoverableChargeTypes: { type: [{ type: String, enum: ["PARKING", "UTILITIES", "REPAIRS", "OTHER"] }], default: [] },
    escalations: { type: [escalationSchema], default: [] },
    // Repeating escalation (4.2): percent every N months from the first date, to the end.
    escalationRule: {
      percent: { type: Number, min: 0, max: 100, default: null },
      everyMonths: { type: Number, min: 1, max: 240, default: null },
      firstEffectiveDate: { type: Date, default: null },
    },
    maintenance: {
      method: { type: String, enum: E.MAINTENANCE_METHODS, default: "INCLUDED" },
      amount: { type: Number, min: 0, default: null },
      // PER_SQFT (4.1): Rs per sq ft per month x area; amount holds the monthly total.
      rate: { type: Number, min: 0, default: null },
      area: { type: Number, min: 0, default: null },
      note: { type: String, trim: true, maxlength: 300, default: "" },
      // Tenant side: may a landlord / building increase be passed on? Only if the agreement says so (2.7).
      passThroughAllowed: { type: Boolean, default: false },
    },
    otherCharges: { type: [chargeSchema], default: [] },
    // Tax settings are per agreement and blank by default: the company accountant
    // confirms them (2.6). GST is added on top; TDS is the expected withholding.
    // GST applicable Yes / No (7.2); when No, no GST is billed whatever the rate says.
    gstApplicable: { type: Boolean, default: null },
    gstPercent: { type: Number, min: 0, max: 100, default: null },
    tdsPercent: { type: Number, min: 0, max: 100, default: null },
    taxConfirmed: { type: Boolean, default: false },
    taxApprovalRef: { type: String, maxlength: 300, default: "" },
    depositRequired: { type: Number, min: 0, default: null },
    depositExpectedSettlementDate: { type: Date, default: null },
    depositConditions: { type: String, maxlength: 3000, default: "" },
    renewalTerms: { type: String, trim: true, maxlength: 3000, default: "" },
    terminationTerms: { type: String, trim: true, maxlength: 3000, default: "" },
    // Exit / handover (2.3).
    noticeReceivedDate: { type: Date, default: null },
    noticeExpiryDate: { type: Date, default: null },
    vacatingDate: { type: Date, default: null },
    // Tenant side (5.2): the day electricity becomes the tenant's, when the agreement
    // sets one; otherwise possession, then commencement.
    electricityHandoverDate: { type: Date, default: null },
    closeOutNotes: { type: String, trim: true, maxlength: 3000, default: "" },
    // Notice period record (11): when it starts, how long it runs, and what it changed.
    notice: {
      status: { type: String, enum: ["", ...E.NOTICE_STATUSES], default: "" },
      activationDate: { type: Date, default: null },
      durationMonths: { type: Number, min: 0, default: null },
      durationDays: { type: Number, min: 0, default: null },
      expectedVacatingDate: { type: Date, default: null },
      givenBy: { type: String, enum: ["", "TENANT", "COMPANY", "LANDLORD"], default: "" },
      remarks: { type: String, trim: true, maxlength: 1000, default: "" },
      documentId: { type: mongoose.Schema.Types.ObjectId, ref: "EnterpriseDocument", default: null },
      recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      recordedByName: { type: String, default: "" },
      recordedAt: { type: Date, default: null },
      activatedAt: { type: Date, default: null },
    },
    // Renewal chain (13): a renewal is its own agreement, linked both ways to the one it renews.
    renewalOfAgreementId: { type: mongoose.Schema.Types.ObjectId, ref: "EnterpriseAgreement", default: null, index: true },
    renewedByAgreementId: { type: mongoose.Schema.Types.ObjectId, ref: "EnterpriseAgreement", default: null },
    // The Office On Rent as lessee (landlord side) / licensor (tenant side), as it stood when this agreement was made (13).
    operator: {
      legalName: { type: String, trim: true, default: "" },
      pan: { type: String, trim: true, default: "" },
      gstin: { type: String, trim: true, default: "" },
      tan: { type: String, trim: true, default: "" },
      address: { type: String, trim: true, default: "" },
    },
    // Occupancy ended (12.1): the agreement is closed, never deleted.
    occupancyEndedAt: { type: Date, default: null },
    occupancyEndReason: { type: String, trim: true, maxlength: 500, default: "" },
    notes: { type: String, trim: true, maxlength: 3000, default: "" },
    // Amendments: what changed, kept with the agreement.
    amendments: {
      type: [{ at: { type: Date, default: Date.now }, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, byName: String, note: String, changes: [String], before: mongoose.Schema.Types.Mixed, after: mongoose.Schema.Types.Mixed, _id: false }],
      default: [],
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);
enterpriseAgreementSchema.index({ companyId: 1, agreementCode: 1 }, { unique: true });
enterpriseAgreementSchema.index({ companyId: 1, officeId: 1, side: 1 });

module.exports = mongoose.model("EnterpriseAgreement", enterpriseAgreementSchema);
