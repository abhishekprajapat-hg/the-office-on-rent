const mongoose = require("mongoose");

/*
 * One row per notice-period alert already sent (Enhancement Nov 2026, 11), so
 * the hourly sweep tells people once on the day a notice starts.
 */
const schema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
  key: { type: String, required: true, maxlength: 300 },
  module: { type: String, enum: ["COWORKING", "ENTERPRISE"], default: "COWORKING" },
  message: { type: String, default: "", maxlength: 500 },
  sentTo: { type: [mongoose.Schema.Types.ObjectId], default: [] },
}, { timestamps: true });
schema.index({ companyId: 1, key: 1 }, { unique: true });

module.exports = mongoose.model("NoticeAlertLog", schema);
