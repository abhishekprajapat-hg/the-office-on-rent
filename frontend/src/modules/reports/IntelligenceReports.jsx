import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import ToastNotice from "../../components/ui/ToastNotice";
import { getLeadReport } from "../../services/leadService";
import { toErrorMessage } from "../../utils/errorMessage";
import AvatarFace from "../../components/ui/AvatarFace";

const RANGE_OPTIONS = [
  { key: "THIS_MONTH", label: "This month" },
  { key: "QUARTER", label: "Quarter" },
  { key: "YEAR", label: "Year" },
  { key: "CUSTOM", label: "Custom" },
];

const SOURCE_LABELS = { META: "Meta ads", MANUAL: "Manual entry", WHATSAPP: "WhatsApp", WEBSITE: "Website", OTHER: "Other" };
const LOST_REASON_LABELS = {
  NPC_1: "NPC 1",
  NPC_2: "NPC 2",
  NPC_3: "NPC 3",
  MISSING_IN_ACTION: "Missing in action",
  SITE_VISIT_OVERDUE: "Visit no-show",
  INVALID: "Invalid number",
  LOST: "Lost",
};

const parseLocalDateInput = (value) => {
  const raw = String(value || "").trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);

  if (
    Number.isNaN(date.getTime())
    || date.getFullYear() !== year
    || date.getMonth() !== month - 1
    || date.getDate() !== day
  ) {
    return null;
  }

  return date;
};

const toDateInputValue = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
};

const startOfDay = (date) => {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
};

const endOfDay = (date) => {
  const copy = new Date(date);
  copy.setHours(23, 59, 59, 999);
  return copy;
};

const resolveRangeBounds = ({ rangeKey, customRange, offset = 0 }) => {
  const now = new Date();

  if (rangeKey === "THIS_MONTH") {
    return {
      start: new Date(now.getFullYear(), now.getMonth() + offset, 1),
      end: endOfDay(new Date(now.getFullYear(), now.getMonth() + offset + 1, 0)),
    };
  }

  if (rangeKey === "QUARTER") {
    const quarterStartMonth = Math.floor(now.getMonth() / 3) * 3 + offset * 3;
    return {
      start: new Date(now.getFullYear(), quarterStartMonth, 1),
      end: endOfDay(new Date(now.getFullYear(), quarterStartMonth + 3, 0)),
    };
  }

  if (rangeKey === "YEAR") {
    return {
      start: new Date(now.getFullYear() + offset, 0, 1),
      end: endOfDay(new Date(now.getFullYear() + offset, 11, 31)),
    };
  }

  if (rangeKey === "CUSTOM") {
    const start = parseLocalDateInput(customRange.startDate);
    const end = parseLocalDateInput(customRange.endDate);
    return {
      start: start ? startOfDay(start) : null,
      end: end ? endOfDay(end) : null,
    };
  }

  return { start: null, end: null };
};

const formatPercent = (value, digits = 0) =>
  `${(Number(value) || 0).toFixed(digits).replace(/\.0+$/, "")}%`;

const formatCurrencyCompact = (value) => {
  const amount = Number(value) || 0;
  if (Math.abs(amount) >= 100000) {
    const lakhs = amount / 100000;
    return `₹${lakhs.toFixed(lakhs >= 10 ? 1 : 2).replace(/\.0+$/, "")} L`;
  }
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
};

const changePercent = (current, previous) => (previous > 0 ? ((current - previous) / previous) * 100 : 0);

const formatSignedDelta = (current, previous, { suffix = "%", inverse = false, known = true } = {}) => {
  if (!known || !Number.isFinite(previous)) return { text: "No previous data", tone: "" };
  const change = current - previous;
  const tone = inverse ? (change <= 0 ? "up" : "down") : (change >= 0 ? "up" : "down");
  const symbol = change >= 0 ? "▲" : "▼";
  const absolute = Math.abs(change);
  if ((suffix === "pt" ? absolute < 0.05 : absolute < 0.5)) return { text: "No change", tone: "" };
  const value = suffix === "pt"
    ? `${absolute.toFixed(1).replace(/\.0$/, "")}pt`
    : `${Math.round(absolute)}${suffix}`;
  return { text: `${symbol} ${value}`, tone };
};

const versusPrevious = (delta) => (delta.text === "No previous data" ? "" : " vs previous period");

const getInitials = (name = "") =>
  String(name || "Unassigned")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "UN";

const toCsvValue = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;

const downloadCsv = (filename, rows) => {
  const csv = rows.map((row) => row.map((value) => toCsvValue(value)).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const EMPTY_PERIOD = { received: 0, visits: 0, closed: 0, revenue: 0, closedWithoutBrokerage: 0, averageDaysToClose: 0 };

const toSummary = (period) => {
  const row = { ...EMPTY_PERIOD, ...(period || {}) };
  return { ...row, conversion: row.received > 0 ? (row.closed / row.received) * 100 : 0 };
};

// topSlot: the Reports page's tabs, drawn inside this page's own shell (change request 4).
const IntelligenceReports = ({ topSlot = null }) => {
  const [rangeKey, setRangeKey] = useState("THIS_MONTH");
  const [customRange, setCustomRange] = useState(() => {
    const now = new Date();
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    return {
      startDate: toDateInputValue(start),
      endDate: toDateInputValue(now),
    };
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  // Every figure is counted on the server over all the leads this person can
  // see (14 Dec 2026); the page used to add up a list that stopped at 5,000.
  const [report, setReport] = useState(null);
  const requestRef = useRef(0);

  const currentBounds = useMemo(
    () => resolveRangeBounds({ rangeKey, customRange }),
    [customRange, rangeKey],
  );
  const previousBounds = useMemo(
    () => (rangeKey === "CUSTOM" ? null : resolveRangeBounds({ rangeKey, customRange, offset: -1 })),
    [customRange, rangeKey],
  );

  const loadReports = useCallback(async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    try {
      setRefreshing(true);
      setError("");
      const next = await getLeadReport({ bounds: currentBounds, previousBounds });
      // A slower answer for a range the person has already left is ignored.
      if (requestRef.current === request) setReport(next);
    } catch (fetchError) {
      if (requestRef.current !== request) return;
      setError(toErrorMessage(fetchError, "Failed to load reports"));
      setReport(null);
    } finally {
      if (requestRef.current === request) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [currentBounds, previousBounds]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const transferredLeadCount = Number(report?.transferred || 0);
  const summary = useMemo(() => toSummary(report?.current), [report]);
  const previousSummary = useMemo(() => toSummary(report?.previous), [report]);

  const statRows = useMemo(() => {
    const leadsDelta = formatSignedDelta(changePercent(summary.received, previousSummary.received), 0, { known: previousSummary.received > 0 });
    const conversionDelta = formatSignedDelta(summary.conversion, previousSummary.conversion, { suffix: "pt", known: previousSummary.received > 0 });
    const daysDelta = formatSignedDelta(summary.averageDaysToClose, previousSummary.averageDaysToClose, {
      suffix: " days",
      inverse: true,
      known: summary.closed > 0 && previousSummary.closed > 0,
    });
    const revenueDelta = formatSignedDelta(changePercent(summary.revenue, previousSummary.revenue), 0, { known: previousSummary.revenue > 0 });

    return [
      { key: "Leads received", value: summary.received, delta: leadsDelta, detail: versusPrevious(leadsDelta) },
      { key: "Conversion", value: formatPercent(summary.conversion, 1), delta: conversionDelta, detail: versusPrevious(conversionDelta) },
      { key: "Avg. days to close", value: summary.closed ? Math.round(summary.averageDaysToClose) : "-", delta: daysDelta, detail: daysDelta.tone ? (daysDelta.tone === "down" ? " slower" : " faster") : versusPrevious(daysDelta) },
      // The CRM holds no ad spend, so there is nothing to work this out from yet.
      { key: "Cost per lead", value: "-", detail: "Ad spend is not in the CRM" },
      {
        key: "Revenue",
        value: formatCurrencyCompact(summary.revenue),
        delta: revenueDelta,
        detail: summary.closedWithoutBrokerage
          ? `brokerage received; not entered on ${summary.closedWithoutBrokerage} closed deal${summary.closedWithoutBrokerage === 1 ? "" : "s"}`
          : "brokerage received, vs previous period",
      },
    ];
  }, [previousSummary, summary]);

  const monthlyBars = useMemo(() => {
    const rows = (report?.monthly || []).map((month) => ({ label: month.label, leads: month.received, closed: month.closed }));
    const max = Math.max(...rows.map((row) => row.leads), 1);
    return rows.map((row) => ({
      ...row,
      leadHeight: Math.max(8, Math.round((row.leads / max) * 100)),
      closedHeight: Math.max(6, Math.min(100, Math.round((row.closed / max) * 100))),
    }));
  }, [report]);

  const sourceMix = useMemo(() => {
    const rows = new Map((report?.sources || []).map((row) => [SOURCE_LABELS[row.source] || row.source, row.count]));

    const total = [...rows.values()].reduce((sum, value) => sum + value, 0);
    const colors = ["var(--b500)", "var(--vi500)", "var(--ok500)", "var(--wa500)", "var(--muted)"];
    let cursor = 0;
    const list = [...rows.entries()].map(([label, count], index) => {
      const share = total > 0 ? Math.round((count / total) * 100) : 0;
      const start = cursor;
      cursor += share;
      return { label, count, color: colors[index % colors.length], start, end: cursor };
    });

    return {
      rows: list,
      gradient: list.length
        ? `conic-gradient(${list.map((row) => `${row.color} ${row.start}% ${row.end}%`).join(", ")})`
        : "conic-gradient(var(--line) 0 100%)",
    };
  }, [report]);

  const executiveRows = useMemo(() => {
    return (report?.people || [])
      .map((row) => ({ ...row, conversion: row.leads > 0 ? (row.closed / row.leads) * 100 : 0 }))
      .slice(0, 5);
  }, [report]);

  const lostRows = useMemo(() => {
    const list = (report?.lost || [])
      .map((row) => ({ label: LOST_REASON_LABELS[row.status] || row.status, count: row.count }))
      .slice(0, 5);
    const max = Math.max(...list.map((row) => row.count), 1);
    return list.map((row) => ({ ...row, width: Math.max(8, Math.round((row.count / max) * 100)) }));
  }, [report]);

  const handleExportCsv = () => {
    const rows = [
      ["Section", "Metric", "Value"],
      ["Summary", "Leads received", summary.received],
      ["Summary", "Transferred leads", transferredLeadCount],
      ["Summary", "Conversion", formatPercent(summary.conversion, 1)],
      ["Summary", "Deals closed", summary.closed],
      ["Summary", "Avg. days to close", summary.closed ? Math.round(summary.averageDaysToClose) : ""],
      ["Summary", "Revenue (brokerage received)", summary.revenue],
      ...executiveRows.map((row) => [
        "Executive performance",
        row.name,
        `${row.leads} leads, ${row.visits} visits, ${row.closed} closed, ${formatPercent(row.conversion, 1)}`,
      ]),
      ...lostRows.map((row) => ["Where leads are lost", row.label, row.count]),
    ];
    downloadCsv(`reports_${rangeKey.toLowerCase()}.csv`, rows);
  };

  if (loading) {
    return (
      <div className="ui-page-shell custom-scrollbar text-slate-500">
        {topSlot ? <div className="mb-4">{topSlot}</div> : null}
        <div className="flex items-center justify-center gap-2 py-16">
          <RefreshCw size={18} className="animate-spin" />
          Loading reports...
        </div>
      </div>
    );
  }

  return (
    <div className="reports-doc-screen ui-page-shell custom-scrollbar">
      <ToastNotice message={error} type="error" />
      {topSlot ? <div className="mb-4">{topSlot}</div> : null}

      <section className="mb-4 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
        <strong>{transferredLeadCount} transferred lead{transferredLeadCount === 1 ? "" : "s"}</strong> in this period: handed from one person to another, whatever stage they are at now.
      </section>
      <div className="reports-toolbar">
        <div className="reports-seg">
          {RANGE_OPTIONS.map((range) => (
            <button
              key={range.key}
              type="button"
              className={rangeKey === range.key ? "on" : ""}
              onClick={() => setRangeKey(range.key)}
            >
              {range.label}
            </button>
          ))}
        </div>
        <button type="button" className="reports-chip">+ Branch</button>
        <button type="button" className="reports-chip">+ Executive</button>
        <button type="button" className="reports-chip">+ Source</button>
        <button type="button" className="reports-btn reports-btn-sec reports-btn-sm reports-push" onClick={handleExportCsv}>
          Export CSV
        </button>
        <button type="button" className="reports-btn reports-btn-sec reports-btn-sm">
          Schedule email
        </button>
      </div>

      {rangeKey === "CUSTOM" ? (
        <div className="reports-toolbar reports-custom-range">
          <label>
            From
            <input
              type="date"
              value={customRange.startDate}
              onChange={(event) => setCustomRange((prev) => ({ ...prev, startDate: event.target.value }))}
            />
          </label>
          <label>
            To
            <input
              type="date"
              value={customRange.endDate}
              onChange={(event) => setCustomRange((prev) => ({ ...prev, endDate: event.target.value }))}
            />
          </label>
          <button
            type="button"
            className="reports-btn reports-btn-sec reports-btn-sm"
            disabled={refreshing}
            onClick={() => loadReports()}
          >
            <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
      ) : null}

      <div className="reports-statgrid">
        {statRows.map((stat) => (
          <div key={stat.key} className="reports-stat">
            <div className="reports-k">{stat.key}</div>
            <div className="reports-v">{stat.value}</div>
            <div className="reports-d">
              {stat.delta ? <span className={`reports-delta ${stat.delta.tone}`}>{stat.delta.text}</span> : null}
              {stat.detail}
            </div>
          </div>
        ))}
      </div>

      <div className="reports-split">
        <div className="reports-card">
          <div className="reports-card-h"><h4>Leads and closures by month</h4></div>
          <div className="reports-card-b">
            <div className="reports-bars reports-bars-tall">
              {monthlyBars.map((bar) => (
                <div key={bar.label} title={`${bar.leads} leads, ${bar.closed} closed`}>
                  <i style={{ height: `${bar.leadHeight}%` }} />
                  <i className="closed" style={{ height: `${bar.closedHeight}%` }} />
                  <span>{bar.label}</span>
                </div>
              ))}
            </div>
            <div className="reports-legend reports-inline-legend">
              <div><i style={{ background: "var(--b500)" }} />Leads received</div>
              <div><i style={{ background: "var(--ok500)" }} />Closed</div>
            </div>
          </div>
        </div>

        <div className="reports-card">
          <div className="reports-card-h"><h4>Source mix</h4></div>
          <div className="reports-card-b reports-source-mix">
            <div className="reports-donut" style={{ background: sourceMix.gradient }} />
            <div className="reports-legend">
              {sourceMix.rows.length === 0 ? (
                <div><i style={{ background: "var(--line)" }} />No sources<b>0</b></div>
              ) : null}
              {sourceMix.rows.map((row) => (
                <div key={row.label}><i style={{ background: row.color }} />{row.label}<b>{row.count}</b></div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="reports-split-even">
        <div className="reports-card">
          <div className="reports-card-h"><h4>Executive performance</h4></div>
          <div className="reports-table-wrap">
            <table className="reports-tbl">
              <thead>
                <tr>
                  <th>Executive</th>
                  <th>Leads</th>
                  <th>Visits</th>
                  <th>Closed</th>
                  <th>Conv.</th>
                </tr>
              </thead>
              <tbody>
                {executiveRows.length === 0 ? (
                  <tr><td colSpan={5} className="reports-empty-row">No executive data in this period.</td></tr>
                ) : null}
                {executiveRows.map((row) => (
                  <tr key={row.key}>
                    <td>
                      <div className="reports-cellname">
                        <div className="reports-avatar reports-avatar-sm"><AvatarFace user={row} initials={getInitials(row.name)} /></div>
                        <b>{row.name}</b>
                      </div>
                    </td>
                    <td className="reports-num">{row.leads}</td>
                    <td className="reports-num">{row.visits}</td>
                    <td className="reports-num">{row.closed}</td>
                    <td className={`reports-num reports-conv ${row.conversion >= summary.conversion ? "good" : "risk"}`}>
                      {formatPercent(row.conversion, 1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="reports-card">
          <div className="reports-card-h"><h4>Where leads are lost</h4></div>
          <div className="reports-card-b">
            <div className="reports-rowlist">
              {lostRows.length === 0 ? (
                <div className="reports-empty-row">No lost lead reasons in this period.</div>
              ) : null}
              {lostRows.map((row) => (
                <div key={row.label}>
                  <span className="reports-reason">{row.label}</span>
                  <span className="reports-bar-mini"><i style={{ width: `${row.width}%` }} /></span>
                  <span className="reports-num reports-muted">{row.count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default IntelligenceReports;
