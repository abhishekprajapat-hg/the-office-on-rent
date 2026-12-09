const mongoose = require("mongoose");
const E = require("../constants/enterprise.constants");

/*
 * Two small ledgers of an Enterprise Office, each entry kept for audit:
 *   kind DEPOSIT  (2.8): owner-side and tenant-side security deposits, kept
 *                  apart from rent and from each other. Partial refunds,
 *                  deductions and adjustments are separate entries.
 *   kind EXPENSE  (2.9): fit-out line items rolled up against the budget.
 */
const enterpriseLedgerEntrySchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    officeId: { type: mongoose.Schema.Types.ObjectId, ref: "EnterpriseOffice", required: true },
    // DEPOSIT, EXPENSE (fit-out), AGREEMENT_EXPENSE (registration, stamp duty - 4.5),
    // ELECTRICITY (bills the company pays - 5.2), TAX (TDS / GST records - 6.2, 7).
    kind: { type: String, enum: E.LEDGER_KINDS, required: true },
    date: { type: Date, required: true },
    amount: { type: Number, required: true, min: 0 },
    // Deposits
    side: { type: String, enum: [...E.AGREEMENT_SIDES, ""], default: "" },
    agreementId: { type: mongoose.Schema.Types.ObjectId, ref: "EnterpriseAgreement", default: null },
    entryType: { type: String, enum: [...E.DEPOSIT_ENTRY_TYPES, ""], default: "" },
    expectedSettlementDate: { type: Date, default: null },
    // Fit-out expenses
    category: { type: String, trim: true, maxlength: 40, default: "" },
    vendor: { type: String, trim: true, maxlength: 200, default: "" },
    amountPaid: { type: Number, min: 0, default: 0 },
    paymentStatus: { type: String, enum: [...E.EXPENSE_PAYMENT_STATUSES, ""], default: "" },
    warrantyUntil: { type: Date, default: null },
    equipmentDetails: { type: String, maxlength: 1000, default: "" },
    maintenanceUntil: { type: Date, default: null },
    // Agreement expenses (4.5): which side's agreement and what it was for.
    expenseType: { type: String, enum: [...E.AGREEMENT_EXPENSE_TYPES, ""], default: "" },
    paymentDate: { type: Date, default: null },
    dueDate: { type: Date, default: null },
    // Electricity (5.2): the month billed, provider, and the bill as seen on the board's portal (5.3).
    billingMonth: { type: Date, default: null },
    provider: { type: String, trim: true, maxlength: 200, default: "" },
    portalAmount: { type: Number, min: 0, default: null },
    // What the board's portal shows for this IVRS / consumer number (5.3), typed in at the check.
    portalOutstanding: { type: Number, min: 0, default: null },
    portalBillingPeriod: { type: String, trim: true, maxlength: 60, default: "" },
    portalDueDate: { type: Date, default: null },
    portalConsumerName: { type: String, trim: true, maxlength: 200, default: "" },
    portalCheckedAt: { type: Date, default: null },
    portalCheckedByName: { type: String, default: "" },
    // Tax records (6.2, 7): TDS / GST, the financial year and quarter or month, and where it stands.
    taxType: { type: String, enum: [...E.TAX_TYPES, ""], default: "" },
    taxStatus: { type: String, enum: [...E.TAX_STATUSES, ""], default: "" },
    financialYear: { type: String, trim: true, maxlength: 9, default: "" },
    period: { type: String, trim: true, maxlength: 20, default: "" },
    baseAmount: { type: Number, min: 0, default: null },
    rate: { type: Number, min: 0, max: 100, default: null },
    history: { type: [{ at: { type: Date, default: Date.now }, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, byName: String, before: mongoose.Schema.Types.Mixed, after: mongoose.Schema.Types.Mixed, _id: false }], default: [] },
    // Both
    reference: { type: String, trim: true, maxlength: 200, default: "" },
    proofUrl: { type: String, trim: true, maxlength: 1000, default: "" },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
    notes: { type: String, trim: true, maxlength: 1000, default: "" },
    // Receipts, bills, proof of payment (protected enterprise-documents folder).
    attachments: {
      type: [{ url: { type: String, required: true, maxlength: 1000 }, name: { type: String, default: "" }, uploadedAt: { type: Date, default: Date.now }, uploadedByName: { type: String, default: "" } }],
      default: [],
    },
    enteredBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    enteredByName: { type: String, default: "" },
  },
  { timestamps: true },
);
enterpriseLedgerEntrySchema.index({ companyId: 1, officeId: 1, kind: 1, date: -1 });

module.exports = mongoose.model("EnterpriseLedgerEntry", enterpriseLedgerEntrySchema);
