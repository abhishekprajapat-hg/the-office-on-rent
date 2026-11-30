/*
 * Notice period and tenure dates, shared by the Co-working board and
 * Enterprise Offices (Enhancement Nov 2026, 4.3 and 11). Dates are plain
 * YYYY-MM-DD strings, worked out in UTC so a time zone never moves a day.
 * The backend (enterpriseFinance.service.js) uses the same rules.
 */
const toUtc = (iso) => {
  const s = String(iso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const toIso = (date) => (date ? date.toISOString().slice(0, 10) : "");

export const addMonthsIso = (iso, months) => {
  const x = toUtc(iso);
  if (!x) return "";
  const day = x.getUTCDate();
  const target = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + Number(months || 0), 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return toIso(target);
};
export const addDaysIso = (iso, days) => {
  const x = toUtc(iso);
  return x ? toIso(new Date(x.getTime() + Number(days || 0) * 86400000)) : "";
};

/* 1 year 11 months from 1 Jan 2026 ends on 30 Nov 2027: the day before the same date that many months on. */
export const endAfterMonths = (startIso, months) => (startIso && Number(months) > 0 ? addDaysIso(addMonthsIso(startIso, Number(months)), -1) : "");
export const monthsFrom = (years, months) => (Number(years) || 0) * 12 + (Number(months) || 0);
export const splitMonths = (total) => ({ years: Math.floor((Number(total) || 0) / 12), months: (Number(total) || 0) % 12 });
export const tenureLabel = (total) => {
  const { years, months } = splitMonths(total);
  return [years ? `${years} year${years > 1 ? "s" : ""}` : "", months ? `${months} month${months > 1 ? "s" : ""}` : ""].filter(Boolean).join(" ");
};

/* Expected vacating date: the last day of the notice (months win over days). */
export const noticeEndDate = (activationIso, { months = null, days = null } = {}) => {
  if (!activationIso) return "";
  if (Number(months) > 0) return endAfterMonths(activationIso, Number(months));
  if (Number(days) > 0) return addDaysIso(activationIso, Number(days) - 1);
  return "";
};

export const todayIso = () => {
  const now = new Date();
  return toIso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
};

/* SCHEDULED before the start date, ACTIVE from it; WITHDRAWN / COMPLETED stay as they are. */
export const noticeStatus = (notice, today = todayIso()) => {
  if (!notice?.activationDate) return "";
  if (["WITHDRAWN", "COMPLETED"].includes(notice.status)) return notice.status;
  return String(notice.activationDate).slice(0, 10) <= today ? "ACTIVE" : "SCHEDULED";
};
