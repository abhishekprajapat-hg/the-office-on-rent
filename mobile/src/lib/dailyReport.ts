/*
 * Daily report form values, ported from the web's dailyReportFormValue.js so
 * the phone checks a report exactly as the web does before sending it (the
 * server checks again).
 */
import type { DailyReport, DailyReportForm, DailyReportIssue, DayState } from "../api/dailyReports";

export type ReportValue = { counts: Record<string, string>; notes: Record<string, string>; issues: DailyReportIssue[] };

export const ISSUE_CATEGORY_OPTIONS = [
  { key: "MAINTENANCE", label: "Maintenance / facility" },
  { key: "HOUSEKEEPING", label: "Cleanliness / housekeeping" },
  { key: "CAFETERIA", label: "Cafeteria / pantry" },
  { key: "MEMBER_SUPPORT", label: "Member / customer support" },
  { key: "OTHER", label: "Other" },
];

export const ISSUE_STATUS_OPTIONS = [
  { key: "PENDING", label: "Pending" },
  { key: "RESOLVED", label: "Resolved" },
  { key: "ESCALATED", label: "Escalated" },
] as const;

export const ISSUE_PRIORITY_OPTIONS = [
  { key: "LOW", label: "Low priority" },
  { key: "MEDIUM", label: "Medium priority" },
  { key: "HIGH", label: "High priority" },
] as const;

export const newIssue = (): DailyReportIssue => ({ category: "MAINTENANCE", description: "", location: "", actionTaken: "", status: "PENDING", priority: "MEDIUM" });

export const emptyFormValue = (form?: DailyReportForm | null): ReportValue => ({
  counts: Object.fromEntries((form?.fields || []).filter((f) => f.kind === "count").map((f) => [f.key, ""])),
  notes: Object.fromEntries((form?.fields || []).filter((f) => f.kind === "text").map((f) => [f.key, ""])),
  issues: [],
});

export const valueFromReport = (form: DailyReportForm | null | undefined, report?: Pick<DailyReport, "counts" | "notes" | "issues"> | null): ReportValue => {
  const base = emptyFormValue(form);
  if (!report) return base;
  Object.keys(base.counts).forEach((k) => {
    const v = report.counts?.[k];
    base.counts[k] = v === undefined || v === null ? "" : String(v);
  });
  Object.keys(base.notes).forEach((k) => {
    base.notes[k] = report.notes?.[k] || "";
  });
  base.issues = (report.issues || []).map((i) => ({ ...i }));
  return base;
};

/* Digits only, as the web's count inputs. */
export const cleanCount = (raw: string) => raw.replace(/[^\d]/g, "");

export const findFormProblem = (form: DailyReportForm, value: ReportValue): { field: string; message: string } | null => {
  for (const f of form.fields) {
    if (f.kind !== "count") continue;
    const raw = String(value.counts[f.key] ?? "").trim();
    if (raw === "") return { field: f.key, message: `${f.label}: enter a number (0 if none)` };
    if (f.max !== undefined && Number(raw) > f.max) return { field: f.key, message: `${f.label} must be between 0 and ${f.max}` };
  }
  const parents = [...new Set(form.fields.filter((f) => f.partOf).map((f) => f.partOf as string))];
  for (const parent of parents) {
    const parts = form.fields.filter((f) => f.partOf === parent);
    const sum = parts.reduce((a, f) => a + Number(value.counts[f.key] || 0), 0);
    if (sum > Number(value.counts[parent] || 0)) {
      const label = form.fields.find((f) => f.key === parent)?.label;
      return { field: parent, message: `${parts.map((f) => f.label).join(" + ")} can't be more than ${label}` };
    }
  }
  for (let i = 0; i < value.issues.length; i += 1) {
    const issue = value.issues[i];
    if (!issue.description.trim()) return { field: "issues", message: `Issue ${i + 1}: add a short description` };
  }
  return null;
};

export const toPayload = (value: ReportValue) => ({
  counts: Object.fromEntries(Object.entries(value.counts).map(([k, v]) => [k, Number(v)])),
  notes: value.notes,
  issues: value.issues,
});

export const DAY_STATE_LABEL: Record<DayState, string> = {
  SUBMITTED: "Submitted",
  PENDING: "Still at work",
  MISSING: "Not submitted",
  NOT_CHECKED_IN: "Not checked in",
};

export const DAY_STATE_TONE: Record<DayState, "success" | "info" | "danger" | "neutral"> = {
  SUBMITTED: "success",
  PENDING: "info",
  MISSING: "danger",
  NOT_CHECKED_IN: "neutral",
};

/* YYYY-MM-DD shifted by whole days, without time-zone drift. */
export const shiftDateKey = (key: string, days: number) => {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
};

export const labelForField = (form: DailyReportForm | undefined, key: string) => form?.fields.find((f) => f.key === key)?.label || key;
