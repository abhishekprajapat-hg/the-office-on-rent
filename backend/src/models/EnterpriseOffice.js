const mongoose = require("mongoose");
const E = require("../constants/enterprise.constants");

/*
 * One office unit the company leases long term and lets onward
 * (Enterprise leasing, 2.1). `name` is the BUILDING name and `address` the
 * building address (Enhancement Nov 2026, 2.2); `unit` is the unit / suite
 * (alphanumeric, e.g. 607A). Units of one building share a buildingKey, so
 * several units group under one building without a separate record to keep in
 * step. Financial summaries are calculated, not stored.
 */
const statusEntrySchema = new mongoose.Schema({
  status: { type: String, required: true },
  from: { type: Date, required: true },
  to: { type: Date, default: null },
  by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  byName: { type: String, default: "" },
  note: { type: String, trim: true, maxlength: 300, default: "" },
}, { _id: false });
const enterpriseOfficeSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    officeCode: { type: String, required: true, trim: true, maxlength: 20 },
    // Building name (shown as "Building name"); several units can share it.
    name: { type: String, required: true, trim: true, maxlength: 200 },
    buildingKey: { type: String, trim: true, maxlength: 200, default: "", index: true },
    // The building record this unit belongs to (2.2) - the same Building the
    // Database module and Inventory use. name / address above are its copies.
    buildingId: { type: mongoose.Schema.Types.ObjectId, ref: "Building", default: null, index: true },
    inventoryId: { type: mongoose.Schema.Types.ObjectId, ref: "Inventory", default: null },
    address: { type: String, trim: true, maxlength: 500, default: "" },
    floor: { type: String, trim: true, maxlength: 40, default: "" },
    unit: { type: String, trim: true, maxlength: 60, default: "" },
    area: { type: Number, min: 0, default: null },
    areaBasis: { type: String, trim: true, maxlength: 40, default: "" },
    fitOutStatus: { type: String, enum: E.FIT_OUT_STATUSES, default: E.FIT_OUT_STATUSES[0] },
    operationalStatus: { type: String, enum: E.OPERATIONAL_STATUSES, default: E.OPERATIONAL_STATUSES[0] },
    ownerAgreementId: { type: mongoose.Schema.Types.ObjectId, ref: "EnterpriseAgreement", default: null },
    tenantAgreementId: { type: mongoose.Schema.Types.ObjectId, ref: "EnterpriseAgreement", default: null },
    // Fit-out (2.9)
    fitOutBudget: { type: Number, min: 0, default: null },
    // 9: the approved budget split by head (interior, furniture, electrical, civil, connection, other).
    fitOutBudgetLines: { type: [{ category: { type: String, enum: E.EXPENSE_CATEGORIES }, amount: { type: Number, min: 0 }, _id: false }], default: [] },
    fitOutBudgetApproval: { byId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }, byName: { type: String, default: "" }, at: { type: Date, default: null } },
    fitOutStartDate: { type: Date, default: null },
    fitOutExpectedEndDate: { type: Date, default: null },
    fitOutActualEndDate: { type: Date, default: null },
    // Electricity (5.1, 5.2). Connection: YES = already there, NO = the company paid for one.
    electricityConnection: { type: String, enum: ["", "YES", "NO"], default: "" },
    electricityConnectionCost: { type: Number, min: 0, default: null },
    electricity: {
      // The company pays the building / board for electricity while the office has no tenant.
      applicable: { type: Boolean, default: false },
      billingType: { type: String, enum: ["", ...E.ELECTRICITY_BILLING_TYPES], default: "" },
      monthlyAmount: { type: Number, min: 0, default: null },
      provider: { type: String, trim: true, maxlength: 200, default: "" },
      // IVRS / consumer number on the electricity bill (5.3).
      consumerNumber: { type: String, trim: true, maxlength: 60, default: "" },
      // The board's bill page, opened for the manual IVRS check (5.3).
      portalUrl: { type: String, trim: true, maxlength: 300, default: "" },
    },
    // Other recurring costs the company bears for this office (8.1), per month.
    otherMonthlyExpense: { type: Number, min: 0, default: 0 },
    otherMonthlyExpenseNote: { type: String, trim: true, maxlength: 300, default: "" },
    // Every status with the dates it applied, so holding cost uses real dates (8.2).
    statusHistory: { type: [statusEntrySchema], default: [] },
    ownerConsentRef: { type: String, trim: true, maxlength: 300, default: "" },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    notes: { type: String, trim: true, maxlength: 3000, default: "" },
    history: {
      type: [{ at: { type: Date, default: Date.now }, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, byName: String, change: String, _id: false }],
      default: [],
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);
enterpriseOfficeSchema.index({ companyId: 1, officeCode: 1 }, { unique: true });
// One Enterprise Office per inventory unit, so offices are never duplicated.
enterpriseOfficeSchema.index({ companyId: 1, inventoryId: 1 }, { unique: true, partialFilterExpression: { inventoryId: { $type: "objectId" } } });

module.exports = mongoose.model("EnterpriseOffice", enterpriseOfficeSchema);
