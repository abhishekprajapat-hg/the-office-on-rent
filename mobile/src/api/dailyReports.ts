import { api } from "./client";

/* Daily reports (requirements 16 Oct 2026, sections 01-02), same endpoints as the web's dailyReportService. */

export type DailyReportField = {
  key: string;
  label: string;
  kind: "count" | "text";
  help?: string;
  max?: number;
  partOf?: string;
};

export type DailyReportForm = { key: string; label: string; hasIssues: boolean; fields: DailyReportField[] };

export type DailyReportIssue = {
  category: string;
  description: string;
  location?: string;
  actionTaken?: string;
  status: "PENDING" | "RESOLVED" | "ESCALATED";
  priority: "LOW" | "MEDIUM" | "HIGH";
};

export type DailyReport = {
  _id: string;
  userId: string;
  reportDate: string;
  formKey: string;
  counts: Record<string, number>;
  notes: Record<string, string>;
  issues: DailyReportIssue[];
  submittedAt?: string;
  updatedAt?: string;
  amendments?: { at: string; byName?: string; reason?: string }[];
};

export type MyToday = {
  reportDate: string;
  required: boolean;
  form: DailyReportForm | null;
  targets: Record<string, number>;
  report: DailyReport | null;
  submitted: boolean;
};

export type DayState = "SUBMITTED" | "PENDING" | "MISSING" | "NOT_CHECKED_IN";

export type DayStatusRow = {
  user: { _id: string; name: string; role: string; roleType?: string };
  formKey: string;
  state: DayState;
  checkInAt?: string | null;
  checkOutAt?: string | null;
  report: DailyReport | null;
};

export type DayStatus = { date: string; today: string; counts: Partial<Record<DayState, number>>; rows: DayStatusRow[] };

export type SummaryEmployee = {
  user: { _id: string; name: string; role: string; roleType?: string } | null;
  formKey: string;
  daysSubmitted: number;
  workedDays?: number;
  totals: Record<string, number>;
  averages: Record<string, number | null>;
  missingDates: string[];
  targets?: Record<string, number>;
  periodTargets?: Record<string, number>;
  achievement?: Record<string, number | null>;
  days: (Omit<DailyReport, "userId" | "amendments"> & { amended?: boolean })[];
};

export type ReportSummary = { from: string; to: string; scope: "company" | "team" | "self"; forms: DailyReportForm[]; employees: SummaryEmployee[] };

export const getMyToday = async () => (await api.get<MyToday>("/daily-reports/me/today")).data;

export const getForms = async () =>
  (await api.get<{ forms: DailyReportForm[]; issueCategories: { key: string; label: string }[] }>("/daily-reports/forms")).data;

export const submitReport = async (payload: Pick<DailyReport, "counts" | "notes" | "issues">) =>
  (await api.post<{ report: DailyReport }>("/daily-reports", payload)).data.report;

/* The owner fixes today's; a Manager (own team) or Admin corrects any day with a reason. */
export const amendReport = async (id: string, payload: Pick<DailyReport, "counts" | "notes" | "issues"> & { reason?: string }) =>
  (await api.patch<{ report: DailyReport }>(`/daily-reports/${id}`, payload)).data.report;

export const getReport = async (id: string) => (await api.get<{ report: DailyReport }>(`/daily-reports/${id}`)).data.report;

/* Admin: the company; Manager: own team; everyone else: themselves. */
export const getSummary = async (params: { from?: string; to?: string; userId?: string } = {}) =>
  (await api.get<ReportSummary>("/daily-reports/summary", { params })).data;

/* Managers and Admins only: who filed, who is late, for one day. */
export const getDayStatus = async (date?: string) =>
  (await api.get<DayStatus>("/daily-reports/status", { params: date ? { date } : {} })).data;
