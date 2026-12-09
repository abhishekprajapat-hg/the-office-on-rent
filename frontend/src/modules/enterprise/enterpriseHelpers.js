import { useEffect, useState } from "react";
import { getEnterpriseMeta } from "../../services/enterpriseService";

/* Shared by the Enterprise Leasing screens (Oct 2026 update 02). */
export const SEVERITY_TONE = { high: "bad", medium: "warn", low: "mute" };
export const STATUS_TONE = { VACANT: "bad", OCCUPIED: "ok", READY_VACANT: "bad", FIT_OUT: "info", NEGOTIATION: "mute", TENANT_ONBOARDING: "info", NOTICE_EXIT: "warn", UNDER_MAINTENANCE: "vio", TRANSITION: "warn", CLOSED: "mute" };

/* Office statuses in the words of the enhancement brief (8.2). */
export const STATUS_LABEL = {
  NEGOTIATION: "Negotiation", VACANT: "Vacant (not ready)", FIT_OUT: "Furnishing / fit-out in progress", READY_VACANT: "Ready for occupancy",
  TENANT_ONBOARDING: "Tenant onboarding", OCCUPIED: "Occupied", NOTICE_EXIT: "Notice period", UNDER_MAINTENANCE: "Under maintenance",
  TRANSITION: "Vacant · between tenants", CLOSED: "Closed",
};
export const statusLabel = (s) => STATUS_LABEL[s] || String(s || "").toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
export const statusOptions = (list = []) => list.map((s) => ({ value: s, label: statusLabel(s) }));

/* "Aditya Gateway – 607A": building and unit (2.2). */
export const officeName = (o) => [o?.name, o?.unit].filter(Boolean).join(" – ");

/* Indian financial year (April - March) of today, e.g. "2026-27". */
export const currentFinancialYear = (d = new Date()) => {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
};
export const financialYears = (back = 4) => {
  const now = Number(currentFinancialYear().slice(0, 4));
  return Array.from({ length: back + 1 }, (_, i) => { const y = now - i; return `${y}-${String((y + 1) % 100).padStart(2, "0")}`; });
};

let metaCache = null;
export const useEnterpriseMeta = () => {
  const [meta, setMeta] = useState(metaCache);
  useEffect(() => {
    if (metaCache) return;
    getEnterpriseMeta().then((m) => { metaCache = m; setMeta(m); }).catch(() => {});
  }, []);
  return meta;
};

/* What the office cost fields send (5.1, 5.2, 8.1). */
export const officeCostPayload = (form) => ({
  electricityConnection: form.electricityConnection || "",
  electricityConnectionCost: form.electricityConnection === "NO" && form.electricityConnectionCost !== "" ? Number(form.electricityConnectionCost) : null,
  electricity: { ...(form.electricity || {}), monthlyAmount: form.electricity?.monthlyAmount === "" || form.electricity?.monthlyAmount == null ? null : Number(form.electricity.monthlyAmount) },
  otherMonthlyExpense: form.otherMonthlyExpense === "" || form.otherMonthlyExpense == null ? 0 : Number(form.otherMonthlyExpense),
  otherMonthlyExpenseNote: form.otherMonthlyExpenseNote || "",
});

/* Query params for a period picked on a report or statement (10.4). */
export const periodParams = (p) => ({
  period: p.period,
  ...(p.period === "FY" ? { financialYear: p.financialYear } : {}),
  ...(p.period === "QUARTER" && p.quarter ? { financialYear: p.financialYear || currentFinancialYear(), quarter: p.quarter } : {}),
  ...(p.period === "MONTH" && p.month ? { month: p.month } : {}),
  ...(p.period === "CUSTOM" ? { from: p.from || undefined, to: p.to || undefined } : {}),
});
