/*
 * Enterprise Offices helpers, ported one for one from the web
 * (enterpriseHelpers.js, utils/noticePeriod.js, database/dbHelpers.js) so the
 * phone shows the same labels, dates and money as the web.
 */
import type { Tone } from "../theme/tokens";

/* ---------- formatting (dbHelpers.js) ---------- */
export const titleCase = (s?: unknown) =>
  String(s || "")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
export const fmtDate = (d?: unknown) => (d ? new Date(String(d)).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "–");
export const isoDate = (d?: unknown) => (d ? new Date(String(d)).toISOString().slice(0, 10) : "");
export const money = (v?: unknown) =>
  v === null || v === undefined || v === "" ? "–" : `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const options = (list: (string | null | undefined)[] = [], labeller: (v: string) => string = titleCase) =>
  list.filter(Boolean).map((v) => ({ key: String(v), label: labeller(String(v)) }));
export const num = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(v));

/* ---------- statuses (enterpriseHelpers.js) ---------- */
/* The web's tag tones mapped onto the app's: ok, bad, warn, info, vio, mute, a. */
export type WebTone = "ok" | "bad" | "warn" | "info" | "vio" | "mute" | "a";
export const tone = (t?: string): Tone =>
  ({ ok: "success", bad: "danger", warn: "warning", info: "info", vio: "violet", mute: "neutral", a: "primary" } as Record<string, Tone>)[t || ""] || "neutral";

export const SEVERITY_TONE: Record<string, WebTone> = { high: "bad", medium: "warn", low: "mute" };
export const STATUS_TONE: Record<string, WebTone> = {
  VACANT: "bad", OCCUPIED: "ok", READY_VACANT: "bad", FIT_OUT: "info", NEGOTIATION: "mute", TENANT_ONBOARDING: "info",
  NOTICE_EXIT: "warn", UNDER_MAINTENANCE: "vio", TRANSITION: "warn", CLOSED: "mute",
};
export const STATUS_LABEL: Record<string, string> = {
  NEGOTIATION: "Negotiation", VACANT: "Vacant (not ready)", FIT_OUT: "Furnishing / fit-out in progress", READY_VACANT: "Ready for occupancy",
  TENANT_ONBOARDING: "Tenant onboarding", OCCUPIED: "Occupied", NOTICE_EXIT: "Notice period", UNDER_MAINTENANCE: "Under maintenance",
  TRANSITION: "Vacant · between tenants", CLOSED: "Closed",
};
export const statusLabel = (s?: string) =>
  STATUS_LABEL[s || ""] || String(s || "").toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
export const statusOptions = (list: string[] = []) => list.map((s) => ({ key: s, label: statusLabel(s) }));

export const OB_TONE: Record<string, WebTone> = { PAID: "ok", PARTIALLY_PAID: "info", OVERDUE: "bad", DUE: "warn", UPCOMING: "mute", DISPUTED: "vio", WAIVED_ADJUSTED: "mute" };
export const DOC_TONE: Record<string, WebTone> = { PENDING: "mute", UPLOADED: "info", UNDER_REVIEW: "warn", VERIFIED: "ok", REJECTED: "bad", NOT_APPLICABLE: "mute" };
export const AG_TONE: Record<string, WebTone> = { ACTIVE: "ok", NOTICE: "warn", DRAFT: "mute", EXPIRED: "mute", TERMINATED: "bad", RENEWED: "info" };
export const OCC_TONE: Record<string, WebTone> = { ACTIVE: "ok", NOTICE: "warn", PREVIOUS: "mute", UPCOMING: "info", DRAFT: "mute" };
export const OCC_LABEL: Record<string, string> = { ACTIVE: "Active tenant", NOTICE: "On notice", PREVIOUS: "Previous tenant", UPCOMING: "Upcoming", DRAFT: "Draft" };
export const TAX_TONE: Record<string, WebTone> = { PENDING: "warn", DEPOSITED: "info", CERTIFICATE_RECEIVED: "info", VERIFIED: "ok", MISMATCH: "bad", FILED: "ok" };
export const CONTACT_ROLE: Record<string, string> = {
  PRIMARY: "Primary", SIGNATORY: "Signing authority", ACCOUNTS: "Accounts", TDS: "TDS / compliance", FACILITY: "Facility", NOTICE: "Legal notices",
  ESCALATION: "Escalation contact", PA: "PA", PROPERTY_MANAGER: "Property manager", LEGAL: "Legal", OTHER: "Other",
};
export const TENANT_CONTACT_ROLE: Record<string, string> = {
  PRIMARY: "Primary", SIGNATORY: "Signing authority", ACCOUNTS: "Accounts / billing", TDS: "TDS / compliance", FACILITY: "Facility / admin",
  NOTICE: "Legal notices", ESCALATION: "Escalation contact", OTHER: "Other",
};

/* "Aditya Gateway – 607A": building and unit (2.2). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const officeName = (o?: any) => [o?.name, o?.unit].filter(Boolean).join(" – ");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const officeLabel = (o?: any) => [o?.officeCode, officeName(o)].filter(Boolean).join(" · ");
export const officeCity = (address = "") => {
  const parts = String(address).split(",").map((x) => x.trim()).filter(Boolean);
  if (parts.length <= 2) return parts[parts.length - 1] || "";
  return parts[parts.length - 2];
};

/* Indian financial year (April - March), e.g. "2026-27". */
export const currentFinancialYear = (d = new Date()) => {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
};
export const financialYears = (back = 4) => {
  const now = Number(currentFinancialYear().slice(0, 4));
  return Array.from({ length: back + 1 }, (_, i) => {
    const y = now - i;
    return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
  });
};

export type Period = { period: string; financialYear: string; from: string; to: string };
export const PERIOD_OPTIONS = [
  { key: "MONTH", label: "This month" }, { key: "LAST_MONTH", label: "Last month" }, { key: "QUARTER", label: "This quarter" },
  { key: "FY", label: "Financial year" }, { key: "CUSTOM", label: "Custom dates" }, { key: "ALL", label: "All time" },
];
/* Query params for a period picked on a report or statement (10.4). */
export const periodParams = (p: Period) => ({
  period: p.period,
  ...(p.period === "FY" ? { financialYear: p.financialYear } : {}),
  ...(p.period === "CUSTOM" ? { from: p.from || undefined, to: p.to || undefined } : {}),
});

/* What the office cost fields send (5.1, 5.2, 8.1). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const officeCostPayload = (form: any) => ({
  electricityConnection: form.electricityConnection || "",
  electricityConnectionCost: form.electricityConnection === "NO" && form.electricityConnectionCost !== "" ? Number(form.electricityConnectionCost) : null,
  electricity: {
    ...(form.electricity || {}),
    monthlyAmount: form.electricity?.monthlyAmount === "" || form.electricity?.monthlyAmount == null ? null : Number(form.electricity.monthlyAmount),
  },
  otherMonthlyExpense: form.otherMonthlyExpense === "" || form.otherMonthlyExpense == null ? 0 : Number(form.otherMonthlyExpense),
  otherMonthlyExpenseNote: form.otherMonthlyExpenseNote || "",
});

/* ---------- tenure and notice dates (utils/noticePeriod.js), UTC so no day moves ---------- */
const toUtc = (iso?: string) => {
  const s = String(iso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const toIso = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : "");
export const addMonthsIso = (iso: string, months: number) => {
  const x = toUtc(iso);
  if (!x) return "";
  const day = x.getUTCDate();
  const target = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + Number(months || 0), 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return toIso(target);
};
export const addDaysIso = (iso: string, days: number) => {
  const x = toUtc(iso);
  return x ? toIso(new Date(x.getTime() + Number(days || 0) * 86400000)) : "";
};
/* 1 year 11 months from 1 Jan 2026 ends on 30 Nov 2027. */
export const endAfterMonths = (startIso?: string, months?: unknown) =>
  startIso && Number(months) > 0 ? addDaysIso(addMonthsIso(startIso, Number(months)), -1) : "";
export const monthsFrom = (years: unknown, months: unknown) => (Number(years) || 0) * 12 + (Number(months) || 0);
export const splitMonths = (total: unknown) => ({ years: Math.floor((Number(total) || 0) / 12), months: (Number(total) || 0) % 12 });
export const tenureLabel = (total: unknown) => {
  const { years, months } = splitMonths(total);
  return [years ? `${years} year${years > 1 ? "s" : ""}` : "", months ? `${months} month${months > 1 ? "s" : ""}` : ""].filter(Boolean).join(" ");
};
export const noticeEndDate = (activationIso: string, { months = null, days = null }: { months?: number | null; days?: number | null } = {}) => {
  if (!activationIso) return "";
  if (Number(months) > 0) return endAfterMonths(activationIso, Number(months));
  if (Number(days) > 0) return addDaysIso(activationIso, Number(days) - 1);
  return "";
};
export const todayIso = () => {
  const now = new Date();
  return toIso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
};

/* ---------- documents picked inside a form (enterpriseDocUpload.js) ---------- */
export type PickedFile = { url: string; name: string; label?: string; category?: string; key?: string };
export type Picked = { slots?: Record<string, PickedFile | null>; extra?: PickedFile[] };
export const pickedFiles = (picked: Picked = {}) => [
  ...Object.entries(picked.slots || {}).filter(([, f]) => f?.url).map(([key, f]) => ({ ...(f as PickedFile), key })),
  ...(picked.extra || []).filter((f) => f?.url),
];
export const hasPicked = (picked: Picked) => pickedFiles(picked).length > 0;
export const OWNER_SLOTS = [{ key: "ownerPan", label: "PAN card" }, { key: "ownerAadhaar", label: "Aadhaar card" }];
export const AGREEMENT_DOC_TYPES = [
  { key: "LEASE_DEED", label: "Agreement / lease deed" }, { key: "RENEWAL", label: "Renewal" },
  { key: "ADDENDUM", label: "Addendum" }, { key: "SUPPLEMENTARY", label: "Supplementary agreement" }, { key: "OTHER", label: "Other" },
];
