import React, { useMemo } from "react";
import { ArrowRight, Users } from "lucide-react";
import { EmptyState, Skeleton, cn } from "../../../components/ui";
import AvatarFace from "../../../components/ui/AvatarFace";

const initialsOf = (name) => {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "??";
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : parts[0].slice(0, 2)).toUpperCase();
};

const titleCase = (value) => String(value || "")
  .replace(/_/g, " ")
  .toLowerCase()
  .replace(/\b\w/g, (character) => character.toUpperCase());

const employeeIdOf = (employee) => String(employee?._id || employee?.id || "").trim();

const toMember = (source = {}) => ({
  id: employeeIdOf(source) || String(source?.userId || "").trim(),
  name: source.name || source.fullName || "Unnamed employee",
  role: source.role,
  profileImageUrl: source.profileImageUrl || "",
  count: 0,
  statuses: new Map(),
});

/*
 * Only people who work sales leads are shown (change request 2A): `employees`
 * comes from the sales-only list, and summary rows the server marks
 * salesEligible: false are left out - their leads are reported in a note
 * instead, so nothing quietly disappears.
 *
 * One card per team member. Counts come from `summary` (GET /leads/team-summary,
 * every lead in scope) when it is available; `leads` (the loaded page only) is
 * a fallback if that request fails. Everyone on the team is listed, including
 * people with no leads yet, so the tab shows the whole team.
 */
const PipelineTeam = ({ leads = [], summary = null, employees = [], search = "", loading = false, onOpenEmployee, className }) => {
  const { team, outsideSales } = useMemo(() => {
    const byId = new Map();
    const outside = { people: [], leads: 0 };

    employees.forEach((employee) => {
      const member = toMember(employee);
      if (member.id) byId.set(member.id, member);
    });

    if (summary && Array.isArray(summary.members)) {
      summary.members.forEach((row) => {
        const id = String(row?.userId || "").trim();
        if (!id) return;
        if (row.salesEligible === false) {
          outside.people.push({ ...toMember({ ...row, _id: id }), count: Number(row.total || 0) });
          outside.leads += Number(row.total || 0);
          byId.delete(id);
          return;
        }
        const current = byId.get(id) || toMember({ ...row, _id: id });
        current.count = Number(row.total || 0);
        current.statuses = new Map(Object.entries(row.statuses || {}));
        byId.set(id, current);
      });
    } else {
      leads.forEach((lead) => {
        const assigned = lead?.assignedTo;
        const id = String(assigned?._id || assigned?.id || assigned || "").trim();
        if (!id) return;
        const current = byId.get(id) || toMember({ ...(typeof assigned === "object" ? assigned : {}), _id: id });
        current.count += 1;
        const status = String(lead?.status || "NEW").toUpperCase();
        current.statuses.set(status, (current.statuses.get(status) || 0) + 1);
        byId.set(id, current);
      });
    }

    const needle = String(search || "").trim().toLowerCase();
    const list = [...byId.values()]
      .filter((employee) => !needle || employee.name.toLowerCase().includes(needle))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return { team: list, outsideSales: outside };
  }, [employees, leads, summary, search]);

  const unassigned = Number(summary?.unassigned || 0);

  if (loading) {
    return (
      <div className={cn("grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3", className)}>
        {[0, 1, 2, 3, 4, 5].map((item) => (
          <div key={item} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="mt-4 h-8 w-2/3" />
          </div>
        ))}
      </div>
    );
  }

  if (!team.length) {
    return (
      <div className={cn("p-4", className)}>
        <EmptyState
          title={search ? "No team member matches your search" : "No team members yet"}
          description={search ? "Try a different name." : "Employees who can be assigned leads will appear here."}
          icon={Users}
        />
      </div>
    );
  }

  return (
    <div className={cn("p-4", className)}>
      <p className="mb-3 text-[12px] text-slate-500 dark:text-slate-400">
        {team.length} team member{team.length === 1 ? "" : "s"}
        {unassigned ? ` · ${unassigned} unassigned lead${unassigned === 1 ? "" : "s"}` : ""}
        {!summary ? ` · counts cover only the ${leads.length} lead${leads.length === 1 ? "" : "s"} loaded so far` : ""}
        {" · click a person for their full pipeline summary"}
      </p>
      {outsideSales.leads ? (
        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <p>
            {outsideSales.leads} lead{outsideSales.leads === 1 ? " is" : "s are"} still with {outsideSales.people.length === 1 ? "someone who isn't" : "people who aren't"} in the sales team. Open them and transfer the leads:
          </p>
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            {outsideSales.people.map((person) => (
              <button key={person.id} type="button" onClick={() => onOpenEmployee?.(person)}
                className="rounded-full border border-amber-300 bg-white px-2.5 py-0.5 font-semibold text-amber-800 hover:border-amber-500 dark:border-amber-500/40 dark:bg-transparent dark:text-amber-200">
                {person.name} · {person.count}
              </button>
            ))}
          </span>
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {team.map((employee) => {
        const topStatuses = [...employee.statuses.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3);
        return (
          <button
            key={employee.id}
            type="button"
            onClick={() => onOpenEmployee?.(employee)}
            className="group rounded-xl border border-slate-200 bg-white p-4 text-left shadow-crm-soft transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-blue-600"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700 dark:bg-blue-500/20 dark:text-blue-200">
                  <AvatarFace user={employee} initials={initialsOf(employee.name)} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-bold text-slate-900 dark:text-slate-100">{employee.name}</span>
                  <span className="block truncate text-[11.5px] text-slate-500 dark:text-slate-400">{titleCase(employee.role) || "Employee"}</span>
                </span>
              </div>
              <ArrowRight size={17} className="mt-1 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-blue-600" />
            </div>

            <div className="mt-5 flex items-end justify-between gap-3">
              <span>
                <span className="block text-2xl font-bold leading-none text-slate-900 dark:text-slate-100">{employee.count}</span>
                <span className="mt-1 block text-[11.5px] text-slate-500 dark:text-slate-400">Assigned leads</span>
              </span>
              <span className="flex flex-wrap justify-end gap-1">
                {!employee.count ? (
                  <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">No leads yet</span>
                ) : null}
                {topStatuses.map(([status, count]) => (
                  <span key={status} className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {titleCase(status)} {count}
                  </span>
                ))}
              </span>
            </div>
            <span className="mt-4 block text-[11.5px] font-semibold text-blue-600 dark:text-blue-400">View pipeline summary</span>
          </button>
        );
      })}
      </div>
    </div>
  );
};

export default PipelineTeam;
