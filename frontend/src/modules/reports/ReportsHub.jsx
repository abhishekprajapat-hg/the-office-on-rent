import React, { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ClipboardCheck } from "lucide-react";
import ToastNotice from "../../components/ui/ToastNotice";
import { TabButton, Tabs } from "../../components/ui/Tabs";
import { currentMonthKey } from "../salary/salaryFormat";
import { TeamPerformance } from "../performance/PerformanceHub";
import LeadResponseReport from "../dailyReports/LeadResponseReport";
import IntelligenceReports from "./IntelligenceReports";

/*
 * Reports - management and performance reporting (change request 4, 9 Dec 2026).
 *
 * Two different things used to share the word "report":
 *   - Daily Reports (/daily-reports): the activity each person ENTERS every day
 *     - calls, follow-ups, meetings, site visits, deals / cabins closed.
 *   - Reports (here): what management READS - results against targets, tasks,
 *     attendance and sales, worked out by the CRM.
 * So this page now holds the team performance view (moved from Performance,
 * which keeps "My performance"), the sales analytics that were already here,
 * and lead response time (moved out of Daily Reports - nobody enters it).
 */
const TABS = [
  { id: "team", label: "Team performance", hint: "Monthly score from targets, tasks, attendance and punctuality" },
  { id: "sales", label: "Sales analytics", hint: "Leads, sources, conversions and where leads are lost" },
  { id: "response", label: "Lead response time", hint: "How fast new leads get their first call or message" },
];

const Intro = ({ tab, onTab }) => (
  <div className="space-y-2">
    <Tabs>
      {TABS.map((entry) => (
        <TabButton key={entry.id} active={tab === entry.id} onClick={() => onTab(entry.id)}>{entry.label}</TabButton>
      ))}
    </Tabs>
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[12.5px] text-slate-500">
      <span>{TABS.find((entry) => entry.id === tab)?.hint}.</span>
      <span className="text-slate-300">|</span>
      <span className="inline-flex items-center gap-1">
        <ClipboardCheck size={13} /> The activity people enter each day is in
        <Link to="/daily-reports" className="font-semibold text-blue-700 hover:underline">Daily Reports</Link>
      </span>
    </p>
  </div>
);

export default function ReportsHub() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("tab");
  const tab = TABS.some((entry) => entry.id === requested) ? requested : "team";
  const setTab = useCallback((id) => {
    setSearchParams((params) => { const next = new URLSearchParams(params); next.set("tab", id); return next; }, { replace: true });
  }, [setSearchParams]);

  const [month, setMonth] = useState(currentMonthKey());
  const [toast, setToast] = useState(null);
  const onToast = useCallback((t) => setToast({ ...t, key: Date.now() }), []);
  const onError = useCallback((message) => onToast({ type: "error", message }), [onToast]);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const intro = <Intro tab={tab} onTab={setTab} />;

  // Sales analytics draws its own page (styles and scrolling), so the tabs go inside it.
  if (tab === "sales") return <IntelligenceReports topSlot={intro} />;

  return (
    <div className="ui-page-shell custom-scrollbar space-y-4 bg-slate-50/70 text-slate-900">
      {toast ? <ToastNotice key={toast.key} message={toast.message} type={toast.type} /> : null}
      {intro}
      {tab === "team" ? <TeamPerformance month={month} setMonth={setMonth} onError={onError} /> : null}
      {tab === "response" ? <LeadResponseReport onToast={onToast} /> : null}
    </div>
  );
}
