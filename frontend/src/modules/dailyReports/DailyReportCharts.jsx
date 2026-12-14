import React, { useMemo, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import {
  Activity, BarChart3, CalendarRange, Filter, Handshake, ListChecks, MapPin, PhoneCall, PieChart as PieIcon, Users,
} from "lucide-react";
import { cardClass } from "../salary/salaryUi";
import { columnsFor, formatDateKey } from "./dailyReportExport";
import "./DailyReportCharts.css";

/*
 * Visual summaries for Daily Reports (9 Dec 2026, redesigned same day).
 *
 * Everything is worked out from the /daily-reports/summary response the tables
 * use, so a filter change, a refresh or a manager's correction redraws charts
 * and tables together. Charts sit above the tables; they never replace them.
 *
 * Calls: forms with "Total calls" split it into new-lead and follow-up calls
 * (partOf). A parent and its parts are never added together; whatever the parts
 * don't explain is "Other calls".
 */

const V = {
  s1: "var(--drc-1)", s2: "var(--drc-2)", s3: "var(--drc-3)", s4: "var(--drc-4)",
  other: "var(--drc-other)", grid: "var(--drc-grid)", axis: "var(--drc-axis)", ink: "var(--drc-ink)",
};

const CALL_PARTS = [
  { key: "newLead", label: "New lead calls", color: V.s1 },
  { key: "followUp", label: "Follow-up calls", color: V.s2 },
  { key: "inventory", label: "Inventory calls", color: V.s3 },
  { key: "otherCalls", label: "Other calls", color: V.other },
];
const CALL_KEYS = ["totalCalls", "newLeadCalls", "followUpCalls", "inventoryCalls"];
const VISIT_KEYS = ["siteVisitsScheduled", "siteVisitsCompleted"];
const CLOSE_KEYS = ["dealsClosed", "cabinsClosed"];
const GROUPED = new Set([...CALL_KEYS, ...VISIT_KEYS, ...CLOSE_KEYS]);

const n = (v) => Number(v) || 0;
const fmt = (v) => new Intl.NumberFormat("en-IN").format(Math.round(n(v) * 10) / 10);
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null);

const dayMetrics = (counts = {}) => {
  const newLead = n(counts.newLeadCalls);
  const followUp = n(counts.followUpCalls);
  const inventory = n(counts.inventoryCalls);
  const parts = newLead + followUp + inventory;
  const hasTotal = counts.totalCalls !== undefined && counts.totalCalls !== null;
  const calls = hasTotal ? Math.max(n(counts.totalCalls), parts) : parts;
  const deals = n(counts.dealsClosed);
  const cabins = n(counts.cabinsClosed);
  return {
    calls, newLead, followUp, inventory, otherCalls: Math.max(0, calls - parts),
    visitsScheduled: n(counts.siteVisitsScheduled), visitsCompleted: n(counts.siteVisitsCompleted),
    deals, cabins, closures: deals + cabins, meetings: n(counts.meetings),
  };
};
const addMetrics = (a, b) => Object.fromEntries(Object.keys(b).map((k) => [k, n(a[k]) + n(b[k])]));
const sumMetrics = (list) => list.reduce((acc, m) => addMetrics(acc, m), dayMetrics({}));

const countFieldsFor = (employees, forms) => {
  const seen = new Map();
  employees.forEach((e) => columnsFor(e, forms).counts.forEach((f) => { if (!seen.has(f.key)) seen.set(f.key, f); }));
  return [...seen.values()];
};

/* A person's period call target: the "Total calls" target, else the sum of its parts' targets. */
const callTarget = (pt = {}) => (pt.totalCalls !== undefined ? n(pt.totalCalls) : n(pt.newLeadCalls) + n(pt.followUpCalls) + n(pt.inventoryCalls));

/* ------------------------------------------------------------ pieces -- */

const Card = ({ icon: Icon, title, subtitle, action, children, className = "" }) => (
  <section className={`${cardClass} flex min-w-0 flex-col ${className}`}>
    <header className="flex flex-wrap items-center gap-3 px-5 pt-4">
      {Icon ? <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600"><Icon size={15} /></span> : null}
      <div className="min-w-0 flex-1">
        <h5 className="text-[13.5px] font-semibold text-slate-900">{title}</h5>
        {subtitle ? <p className="text-[12px] text-slate-500">{subtitle}</p> : null}
      </div>
      {action}
    </header>
    <div className="flex-1 px-5 pb-5 pt-4">{children}</div>
  </section>
);

const Empty = ({ children = "Nothing recorded in this period." }) => (
  <p className="grid h-full min-h-[120px] place-items-center text-center text-[12.5px] text-slate-400">{children}</p>
);

const Segmented = ({ value, onChange, options, label }) => (
  <div role="radiogroup" aria-label={label} className="drc-seg inline-flex flex-wrap rounded-lg p-0.5">
    {options.map(([v, l]) => (
      <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
        className={`rounded-md px-2.5 py-1 text-[12px] font-semibold transition ${value === v ? "drc-seg-on" : "text-slate-500 hover:text-slate-800"}`}>
        {l}
      </button>
    ))}
  </div>
);

const TooltipBox = ({ title, rows }) => (
  <div className="min-w-[150px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12px] shadow-lg">
    {title ? <p className="mb-1 font-semibold text-slate-800">{title}</p> : null}
    {rows.map((r) => (
      <p key={r.label} className="flex items-center gap-2 text-slate-600">
        {r.color ? <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: r.color }} /> : null}
        <span className="flex-1">{r.label}</span>
        <span className="font-mono font-semibold tabular-nums text-slate-900">{fmt(r.value)}</span>
      </p>
    ))}
  </div>
);

/* Progress against a target: bar + "82% of 300 target". */
const TargetBar = ({ value, target, compact = false }) => {
  const p = pct(value, target);
  if (p === null) return null;
  return (
    <div className={compact ? "mt-1.5" : "mt-3"} title={`${fmt(value)} of ${fmt(target)} target`}>
      <div className="drc-track h-1.5 overflow-hidden rounded-full">
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, p)}%`, background: p >= 100 ? "var(--drc-good)" : V.s1 }} />
      </div>
      {!compact ? (
        <p className="mt-1 text-[11.5px] text-slate-500">
          <span className={`font-semibold ${p >= 100 ? "drc-good" : "drc-warn"}`}>{p}%</span> of {fmt(target)} target
        </p>
      ) : null}
    </div>
  );
};

/* Tiny day-by-day bars inside a headline tile. */
const Spark = ({ values }) => {
  if (!values || values.length < 2 || !values.some((v) => v > 0)) return null;
  const max = Math.max(...values);
  const w = 100 / values.length;
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="h-7 w-24 shrink-0" aria-hidden="true">
      {values.map((v, i) => {
        const h = v > 0 ? Math.max(3, (v / max) * 28) : 1;
        return <rect key={i} x={i * w + w * 0.15} width={w * 0.7} y={28 - h} height={h} rx={0.8} fill={v > 0 ? V.s1 : V.grid} />;
      })}
    </svg>
  );
};

const KpiTile = ({ icon, label, value, sub, target, spark }) => {
  const Icon = icon;
  return (
  <div className={`${cardClass} flex min-w-0 flex-col p-4`}>
    <div className="flex items-center gap-2">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600"><Icon size={14} /></span>
      <span className="truncate text-[12.5px] font-medium text-slate-500">{label}</span>
    </div>
    <div className="mt-2.5 flex items-end justify-between gap-2">
      <span className={`font-mono text-[26px] font-bold leading-none tabular-nums ${n(value) ? "drc-num" : "drc-zero"}`}>{fmt(value)}</span>
      <Spark values={spark} />
    </div>
    {sub ? <p className="mt-1.5 truncate text-[12px] text-slate-500" title={sub}>{sub}</p> : null}
    {target > 0 ? <TargetBar value={value} target={target} /> : null}
  </div>
  );
};

/* Small number chip used for "All activities", per employee and on today's report. */
const MetricChip = ({ label, value, target, sub }) => {
  const p = target > 0 ? pct(value, target) : null;
  return (
    <div className="min-w-[128px] flex-1 rounded-lg border border-slate-200 bg-white/60 px-3 py-2"
      title={target > 0 ? `${label}: ${fmt(value)} of ${fmt(target)} target` : `${label}: ${fmt(value)}`}>
      <p className={`truncate text-[11.5px] ${sub ? "text-slate-400" : "text-slate-500"}`}>{sub ? "↳ " : ""}{label}</p>
      <p className="mt-0.5 flex items-baseline gap-1.5">
        <span className={`font-mono text-[18px] font-bold tabular-nums ${n(value) ? "drc-num" : "drc-zero"}`}>{fmt(value)}</span>
        {p !== null ? <span className={`text-[11px] font-semibold ${p >= 100 ? "drc-good" : "drc-warn"}`}>{p}% of {fmt(target)}</span> : null}
      </p>
      {target > 0 ? <TargetBar value={value} target={target} compact /> : null}
    </div>
  );
};

const CallMix = ({ metrics, size = 168 }) => {
  const data = CALL_PARTS.map((p) => ({ ...p, value: metrics[p.key] })).filter((p) => p.value > 0);
  const total = data.reduce((a, d) => a + d.value, 0);
  if (!total) return <Empty>No calls recorded.</Empty>;
  return (
    <div className="flex flex-wrap items-center justify-center gap-6">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="label" innerRadius="70%" outerRadius="100%" startAngle={90} endAngle={-270}
              paddingAngle={data.length > 1 ? 3 : 0} cornerRadius={4} stroke="none" isAnimationActive={false}>
              {data.map((d) => <Cell key={d.key} fill={d.color} />)}
            </Pie>
            <Tooltip content={({ active, payload }) => (active && payload?.length
              ? <TooltipBox rows={[{ label: payload[0].payload.label, value: payload[0].value, color: payload[0].payload.color }]} /> : null)} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div><p className="drc-num font-mono text-[24px] font-bold leading-none tabular-nums">{fmt(total)}</p><p className="mt-1 text-[11px] text-slate-500">calls</p></div>
        </div>
      </div>
      <ul className="w-full min-w-[180px] max-w-[260px] flex-1 space-y-3">
        {data.map((d) => (
          <li key={d.key}>
            <div className="flex items-center gap-2 text-[12.5px]">
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: d.color }} />
              <span className="flex-1 text-slate-700">{d.label}</span>
              <span className="drc-num font-mono font-semibold tabular-nums">{fmt(d.value)}</span>
              <span className="w-9 text-right text-[11.5px] text-slate-500">{pct(d.value, total)}%</span>
            </div>
            <div className="drc-track ml-[18px] mt-1.5 h-1 overflow-hidden rounded-full">
              <div className="h-full rounded-full" style={{ width: `${pct(d.value, total)}%`, background: d.color }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};

/* Funnel as labelled rows: name and number sit outside the bar, so nothing is cut off. */
const Funnel = ({ metrics, stages }) => {
  const list = stages.filter((s) => s.show);
  if (list.length < 2 || list.every((s) => !metrics[s.key])) return <Empty />;
  const top = Math.max(1, ...list.map((s) => metrics[s.key]));
  const first = metrics[list[0].key];
  const last = metrics[list[list.length - 1].key];
  return (
    <div>
      <ol>
        {list.map((s, i) => {
          const value = metrics[s.key];
          const prev = i > 0 ? metrics[list[i - 1].key] : null;
          const conv = prev !== null ? pct(value, prev) : null;
          const width = value > 0 ? Math.max(3, (value / top) * 100) : 0;
          return (
            <li key={s.key}>
              {i > 0 ? (
                <div className="flex items-center gap-2 py-1 pl-[11px]">
                  <span className="h-4 w-px bg-slate-300" />
                  <span className="pl-3 text-[11.5px] text-slate-500">
                    {conv === null ? "–" : <><span className="font-semibold text-slate-700">{conv}%</span> moved to the next step</>}
                  </span>
                </div>
              ) : null}
              <div className="flex items-center gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-blue-50 text-[11px] font-bold text-blue-700">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-[12.5px] font-medium text-slate-700">{s.label}</span>
                    <span className={`font-mono text-[15px] font-bold tabular-nums ${value ? "drc-num" : "drc-zero"}`}>{fmt(value)}</span>
                  </div>
                  <div className="drc-track mt-1 flex h-2.5 justify-center overflow-hidden rounded-full">
                    <div className="h-full rounded-full" style={{ width: `${width}%`, background: V.s1, opacity: 1 - i * 0.18 }} />
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {first > 0 ? (
        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-600">
          Overall, <span className="font-semibold text-slate-800">{pct(last, first)}%</span> of {list[0].label.toLowerCase()} reached the last step ({list[list.length - 1].label.toLowerCase()}).
        </p>
      ) : null}
    </div>
  );
};

const FUNNEL_STAGES = (fieldKeys) => [
  { key: "calls", label: "Calls", show: CALL_KEYS.some((k) => fieldKeys.has(k)) },
  { key: "visitsScheduled", label: "Site visits scheduled", show: fieldKeys.has("siteVisitsScheduled") },
  { key: "visitsCompleted", label: "Site visits completed", show: fieldKeys.has("siteVisitsCompleted") },
  { key: "closures", label: "Closed (deals + cabins)", show: CLOSE_KEYS.some((k) => fieldKeys.has(k)) },
];

const TREND_VIEWS = {
  calls: { label: "Calls", total: "calls", series: CALL_PARTS },
  visits: { label: "Site visits", total: "visitsScheduled", grouped: true, series: [
    { key: "visitsScheduled", label: "Scheduled", color: V.s1 },
    { key: "visitsCompleted", label: "Completed", color: V.s2 },
  ] },
  meetings: { label: "Meetings", total: "meetings", series: [{ key: "meetings", label: "Meetings", color: V.s1 }] },
  closures: { label: "Closures", total: "closures", series: [
    { key: "deals", label: "Deals closed", color: V.s1 },
    { key: "cabins", label: "Cabins closed", color: V.s2 },
  ] },
};

const axisProps = { tick: { fontSize: 11, fill: V.axis }, tickLine: false, axisLine: false };

const Trend = ({ days, view }) => {
  const def = TREND_VIEWS[view];
  const series = def.series.filter((s) => days.some((d) => d[s.key] > 0));
  if (!series.length) return <Empty />;
  const active = days.filter((d) => d[def.total] > 0);
  const avg = active.length ? active.reduce((a, d) => a + d[def.total], 0) / active.length : 0;
  const best = active.reduce((b, d) => (!b || d[def.total] > b[def.total] ? d : b), null);
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        {series.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5 text-[12px] text-slate-600">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.label}
          </span>
        ))}
        {!def.grouped && avg > 0 ? (
          <span className="flex items-center gap-1.5 text-[12px] text-slate-500">
            <span className="inline-block w-4 border-t-2 border-dashed border-slate-400" />Average on days with a report ({fmt(avg)})
          </span>
        ) : null}
        {best ? <span className="ml-auto text-[12px] text-slate-500">Best day: <span className="font-semibold text-slate-700">{best.full}</span> ({fmt(best[def.total])})</span> : null}
      </div>
      <div className="h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={days} margin={{ top: 6, right: 6, bottom: 0, left: -14 }} barCategoryGap="18%" barGap={2}>
            <CartesianGrid vertical={false} stroke={V.grid} />
            <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={14} />
            <YAxis {...axisProps} allowDecimals={false} width={44} />
            <Tooltip cursor={{ fill: "rgba(148,163,184,0.12)" }} content={({ active: on, payload }) => (on && payload?.length
              ? <TooltipBox title={payload[0].payload.full} rows={[...payload].reverse().map((p) => ({ label: p.name, value: p.value, color: p.color }))} /> : null)} />
            {!def.grouped && avg > 0 ? <ReferenceLine y={avg} stroke={V.axis} strokeDasharray="4 4" strokeWidth={1.5} /> : null}
            {series.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} stackId={def.grouped ? undefined : "a"} fill={s.color} maxBarSize={28}
                radius={def.grouped || i === series.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
};

const People = ({ rows, metricLabel }) => {
  if (!rows.some((r) => r.value > 0)) return <Empty />;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol className="space-y-2.5">
      {rows.map((r, i) => (
        <li key={r.id} className="grid grid-cols-[22px_minmax(90px,160px)_1fr_64px] items-center gap-3" title={`${r.name}: ${fmt(r.value)} ${metricLabel.toLowerCase()}`}>
          <span className="text-right font-mono text-[11.5px] text-slate-400">{i + 1}</span>
          <span className="truncate text-[12.5px] font-medium text-slate-700">{r.name}</span>
          <span className="drc-track h-2.5 overflow-hidden rounded-full">
            <span className="block h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: V.s1, minWidth: r.value > 0 ? 4 : 0 }} />
          </span>
          <span className={`text-right font-mono text-[13px] font-semibold tabular-nums ${r.value ? "drc-num" : "drc-zero"}`}>{fmt(r.value)}</span>
        </li>
      ))}
    </ol>
  );
};

/* ------------------------------------------------------------ panels -- */

export const DailyReportsOverview = ({ summary, isManager }) => {
  const employees = useMemo(() => summary?.employees || [], [summary]);
  const forms = useMemo(() => summary?.forms || [], [summary]);
  const fields = useMemo(() => countFieldsFor(employees, forms), [employees, forms]);
  const fieldKeys = useMemo(() => new Set(fields.map((f) => f.key)), [fields]);
  const totals = useMemo(() => sumMetrics(employees.flatMap((e) => e.days.map((d) => dayMetrics(d.counts)))), [employees]);
  const reports = employees.reduce((a, e) => a + e.days.length, 0);
  const reporters = employees.filter((e) => e.days.length).length;

  const fieldRows = useMemo(() => fields.map((f) => ({
    key: f.key, label: f.label, sub: Boolean(f.partOf),
    value: employees.reduce((a, e) => a + n(e.totals?.[f.key]), 0),
    target: employees.reduce((a, e) => a + n(e.periodTargets?.[f.key]), 0),
  })), [fields, employees]);

  const days = useMemo(() => {
    if (!summary) return [];
    const byDate = new Map();
    const raw = new Map();
    employees.forEach((e) => e.days.forEach((d) => {
      byDate.set(d.reportDate, addMetrics(byDate.get(d.reportDate) || dayMetrics({}), dayMetrics(d.counts)));
      const r = raw.get(d.reportDate) || {};
      Object.entries(d.counts || {}).forEach(([k, v]) => { r[k] = n(r[k]) + n(v); });
      raw.set(d.reportDate, r);
    }));
    // Every date in the period, so quiet days show as gaps instead of disappearing.
    const out = [];
    const cur = new Date(`${summary.from}T00:00:00Z`);
    const end = new Date(`${summary.to}T00:00:00Z`);
    for (let i = 0; cur <= end && i < 400; i += 1) {
      const key = cur.toISOString().slice(0, 10);
      out.push({ date: key, label: formatDateKey(key).slice(0, 5), full: formatDateKey(key), raw: raw.get(key) || {}, ...(byDate.get(key) || dayMetrics({})) });
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return out;
  }, [summary, employees]);
  const multiDay = days.length > 1;

  const trendViews = Object.entries(TREND_VIEWS).filter(([, v]) => v.series.some((s) => totals[s.key] > 0));
  const [trendView, setTrendView] = useState("calls");
  const activeTrend = trendViews.some(([k]) => k === trendView) ? trendView : trendViews[0]?.[0];

  const peopleOptions = [
    ...(totals.calls ? [["calls", "All calls"]] : []),
    ...(fieldKeys.has("siteVisitsCompleted") ? [["visitsCompleted", "Visits"]] : []),
    ...(CLOSE_KEYS.some((k) => fieldKeys.has(k)) ? [["closures", "Closures"]] : []),
    ...fields.filter((f) => !GROUPED.has(f.key)).map((f) => [`field:${f.key}`, f.label]),
  ].slice(0, 5);
  const [peopleMetric, setPeopleMetric] = useState("calls");
  const activePeople = peopleOptions.some(([k]) => k === peopleMetric) ? peopleMetric : peopleOptions[0]?.[0];
  const peopleLabel = peopleOptions.find(([k]) => k === activePeople)?.[1] || "";
  const peopleRows = useMemo(() => employees.map((e) => {
    const m = sumMetrics(e.days.map((d) => dayMetrics(d.counts)));
    const value = activePeople?.startsWith("field:") ? n(e.totals?.[activePeople.slice(6)]) : n(m[activePeople]);
    return { id: e.user?._id || e.user?.name, name: e.user?.name || "-", value };
  }).sort((a, b) => b.value - a.value), [employees, activePeople]);

  const issueRows = useMemo(() => {
    const counts = {};
    employees.forEach((e) => e.days.forEach((d) => (d.issues || []).forEach((i) => { const k = i.status || "PENDING"; counts[k] = (counts[k] || 0) + 1; })));
    return Object.entries(counts).map(([k, v]) => ({ key: k, label: k.charAt(0) + k.slice(1).toLowerCase(), value: v }));
  }, [employees]);

  if (!summary || !reports) return null;

  const spark = (pick) => (multiDay ? days.map(pick) : null);
  /* Headline tiles: calls, visits, closures, then each other activity (production, admin...). */
  const tiles = [];
  if (CALL_KEYS.some((k) => fieldKeys.has(k))) {
    tiles.push({
      // "All calls": every call of any kind. The forms' own "Total calls" field
      // (in All activities below) only exists on some forms, so it can be lower.
      key: "calls", icon: PhoneCall, label: "All calls", value: totals.calls,
      sub: [totals.newLead && `${fmt(totals.newLead)} new lead`, totals.followUp && `${fmt(totals.followUp)} follow-up`, totals.inventory && `${fmt(totals.inventory)} inventory`]
        .filter(Boolean).join(" · ") || `${fmt(totals.calls / reports)} per report`,
      target: employees.reduce((a, e) => a + callTarget(e.periodTargets), 0), spark: spark((d) => d.calls),
    });
  }
  if (VISIT_KEYS.some((k) => fieldKeys.has(k))) {
    const conv = pct(totals.visitsCompleted, totals.visitsScheduled);
    tiles.push({
      key: "visits", icon: MapPin, label: "Site visits completed", value: totals.visitsCompleted,
      sub: `${fmt(totals.visitsScheduled)} scheduled${conv !== null ? ` · ${conv}% took place` : ""}`,
      target: employees.reduce((a, e) => a + n(e.periodTargets?.siteVisitsCompleted), 0), spark: spark((d) => d.visitsCompleted),
    });
  }
  if (CLOSE_KEYS.some((k) => fieldKeys.has(k))) {
    tiles.push({
      key: "closures", icon: Handshake, label: "Closures", value: totals.closures,
      sub: [fieldKeys.has("dealsClosed") && `${fmt(totals.deals)} deals`, fieldKeys.has("cabinsClosed") && `${fmt(totals.cabins)} cabins`].filter(Boolean).join(" · "),
      target: employees.reduce((a, e) => a + n(e.periodTargets?.dealsClosed) + n(e.periodTargets?.cabinsClosed), 0), spark: spark((d) => d.closures),
    });
  }
  // Other activities get a headline tile only when someone reported some (they all stay in All activities).
  fieldRows.filter((r) => !GROUPED.has(r.key) && r.value > 0).forEach((r) => tiles.push({
    key: r.key, icon: Activity, label: r.label, value: r.value, sub: `${fmt(r.value / reports)} per report`, target: r.target, spark: spark((d) => n(d.raw[r.key])),
  }));

  const stages = FUNNEL_STAGES(fieldKeys);
  const showFunnel = stages.filter((s) => s.show).length >= 2;
  const showMix = totals.calls > 0;
  const showPeople = isManager && employees.length > 1 && peopleOptions.length > 0;

  return (
    <section className="drc space-y-3">
      <div className="px-1 pt-1">
        <h4 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900"><BarChart3 size={16} className="text-blue-600" /> Activity at a glance</h4>
        <p className="text-[12.5px] text-slate-500">
          {fmt(reports)} report{reports === 1 ? "" : "s"}{reporters > 1 ? ` from ${reporters} employees` : ""} · updates with the filters and any correction · full details in the tables below
        </p>
      </div>

      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(210px,1fr))]">
        {tiles.slice(0, 8).map(({ key, ...t }) => <KpiTile key={key} {...t} />)}
      </div>

      {showFunnel || showMix ? (
        <div className={`grid gap-3 ${showFunnel && showMix ? "lg:grid-cols-5" : ""}`}>
          {showFunnel ? (
            <Card icon={Filter} title="Sales funnel" subtitle="How calls turned into visits and closures" className={showMix ? "lg:col-span-3" : ""}>
              <Funnel metrics={totals} stages={stages} />
            </Card>
          ) : null}
          {showMix ? (
            <Card icon={PieIcon} title="Call mix" subtitle="Share of each kind of call" className={showFunnel ? "lg:col-span-2" : ""}>
              <CallMix metrics={totals} />
            </Card>
          ) : null}
        </div>
      ) : null}

      {multiDay && trendViews.length ? (
        <Card icon={CalendarRange} title="Day by day" subtitle="One bar per day; an empty day had no report"
          action={trendViews.length > 1 ? <Segmented label="Show" value={activeTrend} onChange={setTrendView} options={trendViews.map(([k, v]) => [k, v.label])} /> : null}>
          <Trend days={days} view={activeTrend} />
        </Card>
      ) : null}

      <div className={`grid gap-3 ${showPeople || issueRows.length ? "lg:grid-cols-2" : ""}`}>
        <Card icon={ListChecks} title="All activities" subtitle={fieldRows.some((r) => r.target) ? "Period totals, with % of target achieved" : "Period totals"}>
          <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(150px,1fr))]">
            {fieldRows.map((r) => <MetricChip key={r.key} label={r.label} value={r.value} target={r.target} sub={r.sub} />)}
          </div>
        </Card>
        {showPeople ? (
          <Card icon={Users} title="Activity ranking" subtitle={`By ${peopleLabel.toLowerCase()}, as entered in daily reports`}
            action={peopleOptions.length > 1 ? <Segmented label="Rank by" value={activePeople} onChange={setPeopleMetric} options={peopleOptions} /> : null}>
            <People rows={peopleRows} metricLabel={peopleLabel} />
          </Card>
        ) : issueRows.length ? (
          <Card icon={ListChecks} title="Issues reported" subtitle="By status">
            <div className="flex flex-wrap gap-2">{issueRows.map((r) => <MetricChip key={r.key} label={r.label} value={r.value} />)}</div>
          </Card>
        ) : null}
      </div>
    </section>
  );
};

/* Per-employee strip above their table: one chip per activity, with target progress. */
export const EmployeeActivityChart = ({ employee, forms }) => {
  const cols = columnsFor(employee, forms);
  return (
    <div className="drc flex flex-wrap gap-2 border-b border-slate-100 px-5 py-3">
      {cols.counts.map((f) => (
        <MetricChip key={f.key} label={f.label} sub={Boolean(f.partOf)} value={n(employee.totals?.[f.key])} target={n(employee.periodTargets?.[f.key])} />
      ))}
    </div>
  );
};

/* Today's submitted numbers against the daily targets, plus the call mix. */
export const TodayActivityChart = ({ form, report, targets = {} }) => {
  const counts = (form?.fields || []).filter((f) => f.kind === "count");
  const metrics = dayMetrics(report?.counts);
  return (
    <div className="drc grid gap-5 lg:grid-cols-[3fr_2fr]">
      <div>
        <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-slate-500">Today's activity</p>
        <div className="flex flex-wrap gap-2">
          {counts.map((f) => <MetricChip key={f.key} label={f.label} sub={Boolean(f.partOf)} value={n(report?.counts?.[f.key])} target={n(targets[f.key])} />)}
        </div>
      </div>
      {metrics.calls > 0 ? (
        <div>
          <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-slate-500">Call mix</p>
          <CallMix metrics={metrics} size={140} />
        </div>
      ) : null}
    </div>
  );
};
