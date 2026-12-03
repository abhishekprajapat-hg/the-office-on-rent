const mongoose = require("mongoose");

// One enterprise record (obligation, ledger entry, payment) as last sent to BillStack's Enterprise
// inbox, and where it stands there (waiting / posted with the invoice or bill number). Kept apart from
// the enterprise records themselves so the enterprise module's own data and rules are untouched.
const enterpriseBillstackSyncSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
    refType: { type: String, enum: ["OBLIGATION", "LEDGER", "TRANSACTION"], required: true },
    refId: { type: String, required: true },
    officeId: { type: mongoose.Schema.Types.ObjectId, ref: "EnterpriseOffice", default: null },
    kind: { type: String, default: "" },
    label: { type: String, default: "" },
    amount: { type: Number, default: 0 },
    // The item as last sent (resent with cancelled: true if the record disappears).
    payload: { type: mongoose.Schema.Types.Mixed, default: null },
    fingerprint: { type: String, default: "" },
    status: { type: String, enum: ["PENDING", "SENT", "FAILED"], default: "PENDING" },
    attempts: { type: Number, default: 0 },
    nextTryAt: { type: Date, default: () => new Date() },
    lastError: { type: String, default: "" },
    sentAt: { type: Date, default: null },
    cancelled: { type: Boolean, default: false },
    // As BillStack reports it.
    books: {
      status: { type: String, default: "" },
      type: { type: String, default: "" },
      number: { type: String, default: "" },
      changedAfterPosting: { type: Boolean, default: false },
      checkedAt: { type: Date, default: null },
    },
  },
  { timestamps: true },
);
enterpriseBillstackSyncSchema.index({ companyId: 1, refType: 1, refId: 1 }, { unique: true });
enterpriseBillstackSyncSchema.index({ companyId: 1, officeId: 1 });

module.exports = mongoose.model("EnterpriseBillstackSync", enterpriseBillstackSyncSchema);
