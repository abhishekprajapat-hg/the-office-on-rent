import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, ArrowRightLeft, CalendarClock, CheckCircle2, CircleDashed, ExternalLink, Inbox, Loader2, RefreshCw, Users,
} from "lucide-react";
import Modal from "../../../components/ui/Modal";
import AvatarFace from "../../../components/ui/AvatarFace";
import { getStatusMeta } from "../../../components/crm/statusStyles";
import { statusToStep } from "../../../components/crm/leadStatusSteps";
import { getExecutiveSynopsis } from "../../../services/leadService";
import { toErrorMessage } from "../../../utils/errorMessage";

/*
 * One person's pipeline synopsis (change request 2B, 9 Dec 2026). Opened by
 * clicking a person on the Pipeline's My Team tab. All counting happens on the
 * server (GET /leads/team-summary/:userId), so 1,500 leads a month cost the
 * browser nothing. Each lead is counted once, under the status it has now.
 */

/* Stages reuse the pipeline's own grouping (leadStatusSteps.js). Colours validated for colour-blind readers, light and dark. */
const STAGES = [
  { key: "NEW", label: "New", color: "bg-[#257de0] dark:bg-[#338ced]" },
  { key: "CONTACTED", label: "Contacted & follow-ups", color: "bg-[#f47230] dark:bg-[#e76624]" },
  { key: "INTERESTED", label: "Interested & qualified", color: "bg-[#00b894] dark:bg-[#00a888]" },
  { key: "SITE_VISIT", label: "Site visit stage", color: "bg-[#f2a600] dark:bg-[#d28e05]" },
  { key: "CLOSED", label: "Closed", color: "bg-[#6a4ce2] dark:bg-[#9887ef]" },
  { key: "OTHER", label: "Lost, invalid & other", color: "bg-slate-400 dark:bg-slate-500" },
];
const stageOf = (status) => statusToStep(status).stepKey || "OTHER";

const fmt = (value) => new Intl.NumberFormat("en-IN").format(Number(value) || 0);
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

/* Dates are India days, matching how the server reads from/to. */
const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const monthStart = (day, back = 0) => {
  const [y, m] = day.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 - back, 1));
  return d.toISOString().slice(0, 10);
};
const monthEnd = (day, back = 0) => {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - back, 0)).toISOString().slice(0, 10);
};
const PERIODS = [
  ["this_month", "This month"],
  ["last_month", "Last month"],
  ["last_3", "Last 3 months"],
  ["all", "All time"],
  ["custom", "Custom"],
];
const periodRange = (key, custom) => {
  const today = istToday();
  if (key === "this_month") return { from: monthStart(today), to: today };
  if (key === "last_month") return { from: monthStart(today, 1), to: monthEnd(today, 1) };
  if (key === "last_3") return { from: monthStart(today, 2), to: today };
  if (key === "custom") return custom.from && custom.to ? custom : null;
  return {};
};
const showDay = (day) => (day ? new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" }) : "");

// Decision 9 Dec 2026: there is no "Not Qualified" status; Invalid is read as not qualified.
const statusLabel = (status) => (status === "INVALID" ? "Invalid (not qualified)" : getStatusMeta(status).label);

const roleText = (role) => String(role || "").replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

const Tile = ({ icon: Icon, label, value, hint, tone = "slate", extra }) => {
  const tones = {
    slate: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
    blue: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300",
    green: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300",
    amber: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300",
    rose: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300",
  };
  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center gap-2">
        <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${tones[tone]}`}>{React.createElement(Icon, { size: 14 })}</span>
        <span className="truncate text-[12px] font-semibold text-slate-600 dark:text-slate-300">{label}</span>
      </div>
      <p className="mt-2 flex items-baseline gap-2">
        <span className="text-[24px] font-bold leading-none tabular-nums text-slate-900 dark:text-slate-100">{fmt(value)}</span>
        {extra ? <span className="text-[12px] font-semibold text-slate-500 dark:text-slate-400">{extra}</span> : null}
      </p>
      <p className="mt-1.5 text-[11.5px] leading-snug text-slate-500 dark:text-slate-400">{hint}</p>
    </div>
  );
};

/* The numbers themselves, from one GET /leads/team-summary/:userId response. */
export const SynopsisContent = ({ data, loading = false, onOpenLeads }) => {
  const [hideEmpty, setHideEmpty] = useState(false);
  const totals = data.totals;
  const held = totals.current || 0;
  const groups = useMemo(() => {
    const rows = data.statuses || [];
    return STAGES.map((stage) => {
      const statuses = rows.filter((row) => stageOf(row.status) === stage.key);
      return { ...stage, statuses, count: statuses.reduce((sum, row) => sum + row.count, 0) };
    }).filter((group) => group.statuses.length);
  }, [data]);

  return (
    <div className={`space-y-4 transition-opacity ${loading ? "opacity-60" : ""}`}>
      {data.user && data.user.salesEligible === false ? (
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" /> This person is no longer in the sales team, so they can't be given new leads. Transfer the leads below to someone who is.
        </p>
      ) : null}

      {/* Headline numbers - each says exactly what it counts. */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        <Tile icon={Users} tone="blue" label="Leads handled" value={totals.handled}
          hint="Every lead they held in this period: the ones with them now plus the ones they passed on." />
        <Tile icon={Inbox} label="With them now" value={totals.current}
          hint="Assigned to them today and handed to them in this period. The status split below covers these." />
        <Tile icon={CheckCircle2} tone="green" label="Worked on" value={totals.worked} extra={held ? `${pct(totals.worked, held)}%` : null}
          hint="Of the leads with them now: moved past New, or at least one call or message logged." />
        <Tile icon={CircleDashed} tone={totals.notWorked ? "amber" : "slate"} label="Not worked yet" value={totals.notWorked} extra={held ? `${pct(totals.notWorked, held)}%` : null}
          hint="Still New with nothing logged." />
        <Tile icon={CalendarClock} tone={totals.overdueFollowUps ? "rose" : "slate"} label="Follow-ups overdue" value={totals.overdueFollowUps}
          hint="Follow-up date has passed and the lead is still open." />
        <Tile icon={ArrowRightLeft} label="Passed on" value={totals.passedOn}
          hint="Moved to someone else in this period. Counted with their new owner, not here, so nothing is counted twice." />
      </div>

      {/* Stage bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">Where their {fmt(held)} leads stand now</h4>
          <span className="text-[11.5px] text-slate-500 dark:text-slate-400">Each lead counted once, by its current status</span>
        </div>
        {held ? (
          <>
            <div className="mt-3 flex h-4 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              {groups.filter((g) => g.count).map((g) => (
                <span key={g.key} className={`h-full ${g.color}`} style={{ width: `${pct(g.count, held)}%`, minWidth: 4 }} title={`${g.label}: ${fmt(g.count)} (${pct(g.count, held)}%)`} />
              ))}
            </div>
            <ul className="mt-3 grid gap-x-4 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {groups.map((g) => (
                <li key={g.key} className="flex items-center gap-2 text-[12.5px]">
                  <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-sm ${g.color}`} />
                  <span className="flex-1 truncate text-slate-700 dark:text-slate-300">{g.label}</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{fmt(g.count)}</span>
                  <span className="w-12 text-right text-[11.5px] tabular-nums text-slate-500">{pct(g.count, held)}%</span>
                </li>
              ))}
            </ul>
          </>
        ) : <p className="mt-3 text-[12.5px] text-slate-500">No leads with them for this period.</p>}
      </section>

      {/* Every status */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <h4 className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">Every status</h4>
          <label className="flex items-center gap-2 text-[12px] text-slate-500 dark:text-slate-400">
            <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} className="h-3.5 w-3.5 rounded" />
            Hide statuses with no leads
          </label>
        </div>
        <table className="w-full text-[12.5px] tabular-nums">
          <thead>
            <tr className="border-y border-slate-100 bg-slate-50 text-left text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40">
              <th className="px-4 py-2">Status</th>
              <th className="px-3 py-2 text-right">Leads</th>
              <th className="px-3 py-2 text-right">% of leads with them</th>
              <th className="hidden w-[32%] px-4 py-2 sm:table-cell" aria-label="Share" />
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const rows = hideEmpty ? g.statuses.filter((row) => row.count) : g.statuses;
              if (!rows.length) return null;
              return (
                <React.Fragment key={g.key}>
                  <tr className="border-t border-slate-100 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/20">
                    <td className="px-4 py-1.5 text-[11.5px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      <span className={`mr-2 inline-block h-2 w-2 rounded-sm ${g.color}`} />{g.label}
                    </td>
                    <td className="px-3 py-1.5 text-right text-[11.5px] font-bold text-slate-600 dark:text-slate-300">{fmt(g.count)}</td>
                    <td className="px-3 py-1.5 text-right text-[11.5px] font-bold text-slate-600 dark:text-slate-300">{pct(g.count, held)}%</td>
                    <td className="hidden sm:table-cell" />
                  </tr>
                  {rows.map((row) => (
                    <tr key={row.status} className={`border-t border-slate-100 dark:border-slate-800 ${row.count ? "cursor-pointer hover:bg-blue-50/50 dark:hover:bg-blue-500/10" : ""}`}
                      onClick={row.count ? () => onOpenLeads?.(row.status) : undefined}
                      title={row.count ? `Open ${fmt(row.count)} ${statusLabel(row.status)} lead(s)` : undefined}>
                      <td className="px-4 py-2 pl-8 text-slate-700 dark:text-slate-300">{statusLabel(row.status)}</td>
                      <td className={`px-3 py-2 text-right font-semibold ${row.count ? "text-slate-900 dark:text-slate-100" : "text-slate-300 dark:text-slate-600"}`}>{fmt(row.count)}</td>
                      <td className={`px-3 py-2 text-right ${row.count ? "text-slate-600 dark:text-slate-300" : "text-slate-300 dark:text-slate-600"}`}>{pct(row.count, held)}%</td>
                      <td className="hidden px-4 py-2 sm:table-cell">
                        <span className="block h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <span className={`block h-full rounded-full ${g.color}`} style={{ width: `${pct(row.count, held)}%` }} />
                        </span>
                      </td>
                    </tr>
                  ))}
                </React.Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold dark:border-slate-700 dark:bg-slate-950/40">
              <td className="px-4 py-2 text-slate-900 dark:text-slate-100">Total with them now</td>
              <td className="px-3 py-2 text-right text-slate-900 dark:text-slate-100">{fmt(held)}</td>
              <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-300">{held ? "100%" : "–"}</td>
              <td className="hidden sm:table-cell" />
            </tr>
          </tfoot>
        </table>
      </section>
    </div>
  );
};

const ExecutiveSynopsis = ({ employee, onClose, onOpenLeads }) => {
  const employeeId = String(employee?.id || employee?._id || "");
  const [period, setPeriod] = useState("this_month");
  const [custom, setCustom] = useState(() => ({ from: monthStart(istToday()), to: istToday() }));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const range = useMemo(() => periodRange(period, custom), [period, custom]);

  const load = useCallback(async () => {
    if (!employeeId || !range) return;
    setLoading(true);
    setError("");
    try {
      setData(await getExecutiveSynopsis(employeeId, range));
    } catch (loadError) {
      setError(toErrorMessage(loadError, "Couldn't load this person's pipeline"));
    } finally {
      setLoading(false);
    }
  }, [employeeId, range]);

  useEffect(() => { load(); }, [load]);

  const periodText = range?.from ? `${showDay(range.from)} – ${showDay(range.to)}` : "All time";

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      title={(
        <span className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700 dark:bg-blue-500/20 dark:text-blue-200">
            <AvatarFace user={data?.user || employee} initials={String(employee?.name || "?").slice(0, 2).toUpperCase()} />
          </span>
          <span className="min-w-0">
            <span className="block truncate">{data?.user?.name || employee?.name}</span>
            <span className="block text-[12px] font-normal text-slate-500 dark:text-slate-400">
              {roleText(data?.user?.role || employee?.role)} · Pipeline summary
            </span>
          </span>
        </span>
      )}
      footer={(
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11.5px] text-slate-500 dark:text-slate-400">Click a status to open those leads in the pipeline.</p>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="h-9 rounded-lg border border-slate-300 px-3 text-[13px] font-semibold text-slate-700 dark:border-slate-600 dark:text-slate-200">Close</button>
            <button type="button" onClick={() => onOpenLeads?.()} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-[13px] font-semibold text-white hover:bg-blue-700">
              <ExternalLink size={14} /> Open all their leads
            </button>
          </div>
        </div>
      )}
    >
      <div className="space-y-4">
        {/* Period */}
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="Period" className="inline-flex flex-wrap rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            {PERIODS.map(([key, label]) => (
              <button key={key} type="button" role="radio" aria-checked={period === key} onClick={() => setPeriod(key)}
                className={`rounded-md px-2.5 py-1 text-[12px] font-semibold transition ${period === key ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-slate-100" : "text-slate-500 hover:text-slate-800 dark:text-slate-400"}`}>
                {label}
              </button>
            ))}
          </div>
          {period === "custom" ? (
            <span className="flex items-center gap-1.5 text-[12px] text-slate-500">
              <input type="date" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[12px] dark:border-slate-600 dark:bg-slate-900" />
              to
              <input type="date" value={custom.to} min={custom.from} max={istToday()} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[12px] dark:border-slate-600 dark:bg-slate-900" />
            </span>
          ) : <span className="text-[12px] text-slate-500 dark:text-slate-400">{periodText}</span>}
          <button type="button" onClick={load} disabled={loading} aria-label="Refresh"
            className="ml-auto grid h-8 w-8 place-items-center rounded-lg border border-slate-300 text-slate-500 hover:text-blue-600 disabled:opacity-60 dark:border-slate-600">
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          </button>
        </div>

        {error ? (
          <p className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
            <AlertTriangle size={15} /> {error}
          </p>
        ) : null}

        {!data && loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-slate-500"><Loader2 size={16} className="animate-spin" /> Counting leads…</div>
        ) : null}

        {data?.totals ? <SynopsisContent data={data} loading={loading} onOpenLeads={onOpenLeads} /> : null}
      </div>
    </Modal>
  );
};

export default ExecutiveSynopsis;
