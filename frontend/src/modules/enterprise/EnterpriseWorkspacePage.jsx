import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Building2, Download, FileText, History, Plus, ShieldCheck } from "lucide-react";
import { toErrorMessage } from "../../utils/errorMessage";
import { getEnterpriseReport, getOccupancyHistory, listEnterpriseBuildings, listEnterpriseAgreements, listEnterpriseOwners, listOffices, listTenants } from "../../services/enterpriseService";
import { Btn, ErrorLine, Input, Panel, Select, Table, Tag } from "../database/dbUi";
import { FNT, MUT } from "../inventory/components/contactGlassTokens";
import { useLoader, fmtDate, money, titleCase } from "../database/dbHelpers";
import { BuildingDialog, EnterpriseOwnerDialog, OfficeDialog, OwnerKycDialog, TenantDialog } from "./enterpriseForms";
import { OccupancyHistory, PeriodPicker, StatementView } from "./EnterpriseOfficePage";
import { currentFinancialYear, officeName, periodParams, statusLabel } from "./enterpriseHelpers";
import { usePermissions } from "../../context/usePermissions";
import { STATUS_META } from "../coworking/booking/cabinData";

const Head = ({ title, description, action }) => <div className="mb-4 flex flex-wrap items-end gap-2"><div className="min-w-0 flex-1"><h1 className="text-[22px] font-semibold">{title}</h1><p className="text-[13px]" style={MUT}>{description}</p></div>{action}</div>;
const Page = ({ children }) => <div className="custom-scrollbar h-full min-h-0 w-full overflow-y-auto overscroll-contain p-3 sm:p-4 lg:p-5" style={{ color: "var(--g-ink)" }}><div className="flex w-full flex-col gap-4">{children}</div></div>;
const officeLabel = (o) => [o.officeCode, officeName(o)].filter(Boolean).join(" · ");
const officeLink = (office) => office?._id ? <Link to={`/enterprise/offices/${office._id}`} onClick={(e) => e.stopPropagation()} style={{ color: "var(--g-b)" }}>{officeLabel(office)}</Link> : "—";

/*
 * One office as a tile, in the same visual language as the coworking CabinTile:
 * status colour carries the whole card, the name leads, a pill holds the
 * floor and unit, and whoever holds it sits underneath. Offices carry money
 * both ways, so a slim footer shows what is owed each side.
 */
const officeCity = (address = "") => {
  const parts = String(address).split(",").map((x) => x.trim()).filter(Boolean);
  if (parts.length <= 2) return parts[parts.length - 1] || "";
  return parts[parts.length - 2];
};

const OfficeTile = ({ office: o }) => {
  const rented = Boolean(o.tenantId || o.tenantName);
  const vacant = !rented && o.operationalStatus === "READY_VACANT";
  const tone = rented ? STATUS_META.BOOKED : vacant ? STATUS_META.VACANT : ["NEGOTIATION", "TENANT_ONBOARDING", "NOTICE_EXIT"].includes(o.operationalStatus) ? STATUS_META.RESERVED : STATUS_META.BLOCKED;
  const label = o.operationalStatus === "NOTICE_EXIT" ? "Notice period" : rented ? "Occupied" : vacant ? "Vacant" : statusLabel(o.operationalStatus || "");
  const holder = o.tenantName || (vacant ? `Not rented${o.vacancyDays ? ` · ${o.vacancyDays} days` : ""}` : label);
  const place = [o.unit ? `Unit ${o.unit}` : "", o.floor ? `Floor ${o.floor}` : ""].filter(Boolean).join(" · ");
  const area = o.area != null ? `${Number(o.area).toLocaleString("en-IN")} ${titleCase(o.areaBasis || "sq ft")}` : "";
  const pill = place || area || o.officeCode || "Office";
  const city = officeCity(o.address);
  const owe = Number(o.financial?.payableOutstanding || 0);
  const due = Number(o.financial?.receivableOutstanding || 0);
  const alerts = Number(o.alertCount || 0);
  const details = [officeName(o), o.officeCode, o.address, pill, area, holder, `Owe landlord: ${money(owe)}`, `Tenant owes: ${money(due)}`, o.expectedVacatingDate ? `Vacating ${fmtDate(o.expectedVacatingDate)}` : "", `${alerts} alerts`].filter(Boolean).join(" · ");

  return <Link to={`/enterprise/offices/${o._id}`} title={details} aria-label={`${officeName(o)}, ${pill}, ${holder}. Open office details`}
    className={`group/tile relative flex min-h-[156px] w-full min-w-0 flex-col overflow-hidden rounded-xl border outline-none transition duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/20 focus-visible:z-20 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-slate-950 ${tone.tile}`}>
    <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[3px]" style={{ background: tone.dot }} />
    <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full opacity-[0.14] blur-2xl transition group-hover/tile:opacity-25" style={{ background: tone.dot }} />

    <div className="flex items-center justify-between gap-2 px-3 pt-3">
      <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] opacity-80">
        <i className="h-1.5 w-1.5 rounded-full" style={{ background: tone.dot, boxShadow: `0 0 0 3px ${tone.dot}22` }} />{label}
      </span>
      {alerts ? <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400/90 px-1.5 text-[10.5px] font-bold leading-none text-amber-950" title={`${alerts} alerts`}>{alerts}</span> : null}
    </div>

    <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-3 py-2.5 text-center">
      <span className="w-full truncate text-[18px] font-semibold leading-tight tracking-tight">{o.unit ? `Unit ${o.unit}` : o.name}</span>
      <span className="max-w-full truncate rounded-full bg-black/5 px-2.5 py-0.5 text-[11px] font-semibold leading-tight dark:bg-white/10">{o.unit ? [o.floor ? `Floor ${o.floor}` : "", area].filter(Boolean).join(" · ") || o.officeCode : pill}</span>
      <span className="w-full truncate text-[11.5px] font-medium leading-tight opacity-80">{holder}{city ? <span className="opacity-70"> · {city}</span> : null}</span>
    </div>

    <div className="grid grid-cols-2 border-t border-black/5 text-[10.5px] leading-tight dark:border-white/10">
      <span className="flex flex-col items-center gap-0.5 px-2 py-2">
        <span className="uppercase tracking-[0.06em] opacity-60">Owe landlord</span>
        <span className="text-[12.5px] font-semibold tabular-nums">{money(owe)}</span>
      </span>
      <span className="flex flex-col items-center gap-0.5 border-l border-black/5 px-2 py-2 dark:border-white/10">
        <span className="uppercase tracking-[0.06em] opacity-60">Tenant owes</span>
        <span className="text-[12.5px] font-semibold tabular-nums">{money(due)}</span>
      </span>
    </div>
  </Link>;
};

export const EnterpriseOfficesPage = () => {
  const navigate = useNavigate();
  const { data, error, reload } = useLoader(() => Promise.all([listOffices(), listEnterpriseBuildings()]), []);
  const [adding, setAdding] = useState(false);
  const [editingBuilding, setEditingBuilding] = useState(null);
  const offices = data?.[0]?.offices || [];
  const buildingRecords = data?.[1]?.buildings || [];
  return <Page>
    <Head title="Enterprise Offices" description="Choose an office to view its tenant, owner lease, documents, and payments." action={<Btn tone="primary" onClick={() => setAdding(true)}><Plus size={14} /> Add office</Btn>} />
    <ErrorLine message={error} />
    <Panel title={`Offices · ${offices.length}`} bodyClass="p-3" action={<div className="flex flex-wrap gap-3 text-[12px]" style={MUT}>
      <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-emerald-500" />{offices.filter((o) => o.tenantId || o.tenantName).length} rented</span>
      <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-rose-500" />{offices.filter((o) => !o.tenantId && !o.tenantName && o.operationalStatus === "READY_VACANT").length} vacant</span>
      <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-amber-500" />{offices.filter((o) => o.expectedVacatingDate).length} on notice</span>
    </div>}>
      {offices.length ? <div className="flex flex-col gap-4">
        {/* One building, many units (2.2): units are grouped under their building. */}
        {[...offices.reduce((map, o) => { const k = o.buildingId ? String(o.buildingId) : o.buildingKey || o.name; map.set(k, [...(map.get(k) || []), o]); return map; }, new Map()).values()].map((units) => {
          const rec = buildingRecords.find((b) => b._id && String(b._id) === String(units[0].buildingId));
          return <section key={units[0]._id}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Building2 size={15} color="var(--g-b)" />
              <h2 className="text-[15px] font-semibold">{rec ? <Link to={`/database/buildings/${rec._id}`} style={{ color: "var(--g-ink)" }}>{rec.name}</Link> : units[0].name}</h2>
              <span className="text-[12px]" style={MUT}>{[rec?.buildingCode, rec?.address || units[0].address, `${units.length} unit${units.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</span>
              {rec ? <span className="ml-auto flex gap-1.5"><Btn onClick={() => setEditingBuilding(rec)}>Edit building</Btn><Btn onClick={() => setAdding(rec)}><Plus size={13} /> Add unit</Btn></span> : null}
            </div>
            <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))" }}>
              {units.sort((a, b) => String(a.unit || "").localeCompare(String(b.unit || ""), undefined, { numeric: true })).map((o) => <OfficeTile key={o._id} office={o} />)}
            </div>
          </section>;
        })}
      </div> : <div className="py-8 text-center text-[13px]" style={FNT}>No offices added yet. Add your first office to get started.</div>}
    </Panel>
    {adding ? <OfficeDialog building={adding === true ? null : adding} onClose={() => setAdding(false)} onSaved={(o) => { reload(); navigate(`/enterprise/offices/${o._id}`); }} /> : null}
    {editingBuilding ? <BuildingDialog building={editingBuilding} onClose={() => setEditingBuilding(null)} onSaved={reload} /> : null}
  </Page>;
};

export const EnterpriseTenantsPage = () => {
  const navigate = useNavigate();
  const { data, error, reload } = useLoader(() => Promise.all([listTenants(), listOffices()]), []);
  const [tenant, setTenant] = useState(undefined);
  const tenants = data?.[0]?.tenants || [];
  const offices = data?.[1]?.offices || [];
  const officeByTenant = new Map();
  offices.filter((o) => o.tenantId).forEach((o) => officeByTenant.set(String(o.tenantId), [...(officeByTenant.get(String(o.tenantId)) || []), o]));
  return <Page>
    <Head title="Tenants" description="Tenant entities, their current Enterprise offices, and registration details." action={<Btn tone="primary" onClick={() => setTenant(null)}><Plus size={14} /> Add tenant</Btn>} />
    <ErrorLine message={error} />
    <Panel title={`Tenant directory · ${tenants.length}`}>
      <p className="mb-2 text-[12px]" style={FNT}>Open a tenant to see all their details: agreements, rent, payments, deposits, TDS, notice, documents and history.</p>
      <Table rows={tenants} onRow={(t) => navigate(`/enterprise/tenants/${t._id}`)} empty="No tenants added yet" columns={[
        { key: "entity", label: "Tenant", render: (t) => <span><b>{t.tradeName || t.legalName}</b><div className="text-[11.5px]" style={FNT}>{t.tradeName && t.tradeName !== t.legalName ? t.legalName : ""}{t.tenantCode ? ` · ${t.tenantCode}` : ""}</div></span> },
        { key: "type", label: "Entity type", render: (t) => titleCase(t.entityType) },
        { key: "office", label: "Rented office(s)", render: (t) => {
          const linked = officeByTenant.get(String(t._id)) || [];
          return linked.length ? linked.map((o) => <div key={o._id}>{officeLink(o)}</div>) : <span style={MUT}>No current office</span>;
        } },
        { key: "tax", label: "PAN / GSTIN", render: (t) => <span style={FNT}>{[t.pan && `PAN ${t.pan}`, t.gstin && `GSTIN ${t.gstin}`].filter(Boolean).join(" · ") || "—"}</span> },
        { key: "contacts", label: "Contacts", right: true, render: (t) => (t.contacts || []).filter((c) => c.active !== false).length },
        { key: "edit", label: "", render: (t) => <Btn onClick={(e) => { e.stopPropagation(); setTenant(t); }}>Edit</Btn> },
      ]} />
    </Panel>
    <OccupancySearch />
    {tenant !== undefined ? <TenantDialog tenant={tenant || undefined} onClose={() => setTenant(undefined)} onSaved={() => { setTenant(undefined); reload(); }} /> : null}
  </Page>;
};

/* Previous and current tenants of every office, searchable (12.2, 12.3). */
const OccupancySearch = () => {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const { data, error } = useLoader(() => getOccupancyHistory({ q: q || undefined, status: status || undefined }), [q, status]);
  return <div className="flex flex-col gap-2">
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-[260px] flex-1"><Input label="Search tenant history" placeholder="Tenant, office, unit, contact, phone…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="min-w-[180px]"><Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={[{ value: "ACTIVE", label: "Active tenants" }, { value: "NOTICE", label: "On notice" }, { value: "PREVIOUS", label: "Previous tenants" }, { value: "UPCOMING", label: "Upcoming" }]} /></div>
    </div>
    <ErrorLine message={error} />
    <OccupancyHistory rows={data?.rows || []} showOffice />
  </div>;
};

export const EnterpriseOwnersPage = () => {
  const navigate = useNavigate();
  const { data, error, reload } = useLoader(() => Promise.all([listEnterpriseOwners(), listEnterpriseAgreements()]), []);
  const [owner, setOwner] = useState(undefined);
  const [kycOwner, setKycOwner] = useState(null);
  const { canDownloadClientDocuments, role } = usePermissions();
  const isAdmin = String(role || "").toUpperCase() === "ADMIN";
  const canManage = ["ADMIN", "MANAGER"].includes(String(role || "").toUpperCase());
  const owners = data?.[0]?.owners || [];
  // Offices each Enterprise Owner leases to us, from their owner-side master leases.
  const officesByOwner = new Map();
  (data?.[1]?.agreements || []).filter((a) => a.side === "OWNER" && a.enterpriseOwnerId && a.status !== "TERMINATED").forEach((a) => {
    const key = String(a.enterpriseOwnerId);
    const list = officesByOwner.get(key) || [];
    if (!list.some((x) => String(x._id) === String(a.officeId))) list.push({ _id: a.officeId, name: a.officeName, officeCode: a.officeCode });
    officesByOwner.set(key, list);
  });
  return <Page>
    <Head title="Enterprise Owners" description="Landlords and owner entities for leased Enterprise Offices. Stored separately from CRM owners." action={<Btn tone="primary" onClick={() => setOwner(null)}><Plus size={14} /> Add owner</Btn>} />
    <ErrorLine message={error} />
    <Panel title={`Owner directory · ${owners.length}`}><p className="mb-2 text-[12px]" style={FNT}>Open an owner to see all their details: leases, rent, payments, deposits, TDS, KYC and documents.</p><Table rows={owners} onRow={(o) => navigate(`/enterprise/owners/${o._id}`)} empty="No Enterprise Owners added yet" columns={[
      { key: "owner", label: "Owner", render: (o) => <span><b>{o.name}</b><div className="text-[11.5px]" style={FNT}>{[o.entityName, titleCase(o.entityType || "INDIVIDUAL"), o.ownerCode].filter(Boolean).join(" · ")}</div></span> },
      { key: "offices", label: "Leased offices", render: (o) => {
        const linked = officesByOwner.get(String(o._id)) || [];
        return linked.length ? linked.map((x) => <div key={x._id}>{officeLink(x)}</div>) : <span style={MUT}>No office yet</span>;
      } },
      { key: "phone", label: "Phone", render: (o) => o.phone || "—" },
      { key: "email", label: "Email", render: (o) => o.email || "—" },
      { key: "contacts", label: "Contacts", render: (o) => {
        const list = (o.contacts || []).filter((c) => c.active !== false);
        return list.length ? <span title={list.map((c) => `${c.name} (${titleCase(c.role)})`).join(", ")}>{list.slice(0, 2).map((c) => c.name).join(", ")}{list.length > 2 ? ` +${list.length - 2}` : ""}</span> : <span style={MUT}>—</span>;
      } },
      { key: "edit", label: "", render: (o) => <span className="inline-flex gap-1"><Btn onClick={(e) => { e.stopPropagation(); setKycOwner(o); }}><ShieldCheck size={13} /> KYC</Btn><Btn onClick={(e) => { e.stopPropagation(); setOwner(o); }}>Edit</Btn></span> },
    ]} /></Panel>
    {kycOwner ? <OwnerKycDialog owner={kycOwner} canManage={canManage} canDownload={Boolean(canDownloadClientDocuments) || isAdmin} onClose={() => setKycOwner(null)} /> : null}
    {owner !== undefined ? <EnterpriseOwnerDialog owner={owner || undefined} onClose={() => setOwner(undefined)} onSaved={() => { setOwner(undefined); reload(); }} /> : null}
  </Page>;
};

export const EnterprisePaymentsPage = () => {
  const navigate = useNavigate();
  const [range, setRange] = useState({ from: "", to: "" });
  const { data, error } = useLoader(() => getEnterpriseReport(range), [range.from, range.to]);
  const report = data || {};
  return <Page>
    <Head title="Payments & dues" description="Track what is payable to each owner and collectible from each tenant." />
    <ErrorLine message={error} />
    <div className="flex flex-wrap gap-2"><Input type="date" label="From" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} /><Input type="date" label="To" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} /></div>
    <Panel title={`Open / settled items · ${(report.obligations || []).length}`}>
      <Table rows={report.obligations || []} empty="No due items in this range" columns={[
        { key: "office", label: "Office", render: (o) => o.office },
        { key: "side", label: "Direction", render: (o) => o.side === "PAYABLE" ? "Pay owner" : "Collect from tenant" },
        { key: "item", label: "Item", render: (o) => o.label },
        { key: "due", label: "Due", render: (o) => fmtDate(o.dueDate) },
        { key: "balance", label: "Balance", right: true, render: (o) => money(o.balance) },
        { key: "status", label: "Status", render: (o) => titleCase(o.status) },
      ]} />
    </Panel>
    <Panel title={`Payments · ${(report.transactions || []).length}`}>
      <Table rows={report.transactions || []} onRow={(t) => navigate(`/enterprise/offices/${t.officeId}`)} empty="No payments in this range" columns={[
        { key: "office", label: "Office", render: (t) => t.office },
        { key: "side", label: "Direction", render: (t) => t.direction === "PAYABLE" ? "Paid to owner" : "Received from tenant" },
        { key: "date", label: "Date", render: (t) => fmtDate(t.date) },
        { key: "amount", label: "Cash", right: true, render: (t) => money(t.amount) },
        { key: "tds", label: "TDS", right: true, render: (t) => money(t.tdsAmount) },
        { key: "ref", label: "Reference", render: (t) => t.reference || t.bankReference || "—" },
      ]} />
    </Panel>
  </Page>;
};

export const EnterpriseReportsPage = () => {
  const [range, setRange] = useState({ period: "FY", financialYear: currentFinancialYear(), from: "", to: "", officeId: "" });
  const [exportError, setExportError] = useState("");
  const { data, error } = useLoader(() => getEnterpriseReport({ ...periodParams(range), officeId: range.officeId || undefined }), [range.period, range.financialYear, range.from, range.to, range.officeId]);
  const { data: officeData } = useLoader(listOffices, []);
  const officeChoices = (officeData?.offices || []).map((o) => ({ value: o._id, label: officeLabel(o) }));
  const report = data || {};
  const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
  const sideLabel = (side) => (side === "OWNER" || side === "PAYABLE" ? "Landlord" : "Tenant");
  const exportExcel = async () => {
    try {
      const XLSX = await import("xlsx");
      const workbook = XLSX.utils.book_new();
      const addSheet = (name, rows) => XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows.length ? rows : [{ "": "No rows" }]), name);
      const flat = (st) => ({ office: st.office, status: st.status, revenue: st.revenue?.total, rentReceived: st.revenue?.rent, maintenanceBilled: st.revenue?.maintenance, rentPaid: st.expenses?.rent, maintenancePaid: st.expenses?.maintenance, electricity: st.expenses?.electricity, otherExpenses: (st.expenses?.otherCharges || 0) + (st.expenses?.otherRecurring || 0), operatingExpenses: st.expenses?.total, contribution: st.contribution, vacancyDays: st.vacancy?.days, vacancyCost: st.vacancy?.cost, registration: st.registration?.total, investment: st.investment?.total, profitLoss: st.profitLoss, cashReceived: st.cash?.received, cashPaid: st.cash?.paid, gstCollected: st.tax?.gstCollected, gstPaid: st.tax?.gstPaid, tdsByTenants: st.tax?.tdsByTenantsExpected, tdsWeDeduct: st.tax?.tdsWeDeductExpected, depositsPaid: st.deposits?.paidToLandlord, depositsCollected: st.deposits?.collectedFromTenant });
      addSheet("Statement", [...(report.statements || []).map(flat), ...(report.statements?.length > 1 ? [flat({ office: "PORTFOLIO", ...report.portfolioStatement })] : [])]);
      addSheet("Offices", report.offices || []);
      addSheet("Occupancy", (report.occupancy || []).map((r) => ({ office: r.office, tenant: r.tenantName, agreement: r.agreementCode, from: day(r.from), to: r.to ? day(r.to) : "Present", status: r.status, rent: r.rent, billed: r.billed, received: r.received, tds: r.tdsByTenant, depositCollected: r.deposit?.collected, depositHeld: r.deposit?.held, notice: r.notice ? `${day(r.notice.activationDate)} -> ${day(r.notice.expectedVacatingDate)}` : "", endReason: r.endReason })));
      addSheet("TDS-GST", report.taxSummary || []);
      addSheet("Electricity", (report.electricity || []).map((e) => ({ ...e, billingMonth: day(e.billingMonth), dueDate: day(e.dueDate), paymentDate: day(e.paymentDate) })));
      addSheet("Registration", (report.agreementExpenses || []).map((e) => ({ ...e, date: day(e.date), paymentDate: day(e.paymentDate) })));
      addSheet("Dues", (report.obligations || []).map((o) => ({ ...o, dueDate: day(o.dueDate) })));
      addSheet("Payments", (report.transactions || []).map((t) => ({ ...t, date: day(t.date) })));
      addSheet("Maintenance", report.maintenance || []);
      addSheet("Deposits", (report.deposits || []).map((d) => ({ office: d.office, side: sideLabel(d.side), required: d.required, paidOrCollected: d.paidOrCollected, shortfall: d.shortfall, refunded: d.refunded, deducted: d.deducted, adjusted: d.adjusted, outstanding: d.outstanding, expectedSettlement: day(d.expectedSettlementDate) })));
      addSheet("Fit-out", (report.fitOut || []).map((f) => ({ ...f, date: day(f.date) })));
      addSheet("Deadlines", (report.deadlines || []).map((d) => ({ office: d.officeName, type: titleCase(d.type), message: d.message, date: day(d.date) })));
      const officeTag = range.officeId ? `-${(officeChoices.find((o) => o.value === range.officeId)?.label || "office").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}` : "";
      XLSX.writeFile(workbook, `enterprise-offices${officeTag}-${new Date().toISOString().slice(0, 10)}.xlsx`);
      setExportError("");
    } catch (e) { setExportError(toErrorMessage(e, "Could not export report")); }
  };
  const fitOutRows = report.offices || [];
  return <Page>
    <Head title="Enterprise reports" description="Office performance, payments, maintenance, deposits, fit-out and lease deadlines. Filter by office and date range." action={<Btn onClick={exportExcel}><Download size={14} /> Export Excel</Btn>} />
    <ErrorLine message={error || exportError} />
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-[220px]"><Select label="Office" value={range.officeId} onChange={(e) => setRange((r) => ({ ...r, officeId: e.target.value }))} placeholder="All offices" options={officeChoices} /></div>
      <PeriodPicker value={range} onChange={(v) => setRange((r) => ({ ...r, ...v }))} />
    </div>
    <p className="text-[12px]" style={FNT}>The period applies to every figure below: billed rent and charges by their period, payments, bills and expenses by their date. Revenue less operating expenses is the operating contribution; GST, TDS, deposits and investment are shown apart and never counted as profit.</p>
    <StatementView st={range.officeId ? report.statements?.[0] : report.portfolioStatement} />
    {report.reconciliation ? <Panel title={`Reconciliation · ${report.reconciliation.ok ? "all figures match the records" : `${report.reconciliation.checks.filter((c) => !c.ok).length} difference(s)`}`} icon={ShieldCheck}>
      <Table rows={report.reconciliation.checks} rowKey={(r) => r.label} columns={[
        { key: "l", label: "Check", render: (r) => <span><b>{r.label}</b><div className="text-[11px]" style={FNT}>against {r.basis}</div></span> },
        { key: "s", label: "Shown in report", right: true, render: (r) => money(r.shown) },
        { key: "r", label: "From the records", right: true, render: (r) => money(r.source) },
        { key: "d", label: "Difference", right: true, render: (r) => (r.ok ? <Tag tone="ok">Matches</Tag> : <Tag tone="bad">{money(r.difference)}</Tag>) },
      ]} />
      {report.reconciliation.unallocatedCash > 0.5 ? <p className="mt-2 text-[12px]" style={{ color: "var(--g-warn)" }}>Unallocated cash in this period: {money(report.reconciliation.unallocatedCash)}.</p> : null}
      {(report.reconciliation.notes || []).map((n) => <p key={n} className="mt-1 text-[12px]" style={FNT}>{n}</p>)}
    </Panel> : null}
    <Panel title={`Office-wise statement · ${(report.statements || []).length}`}>
      <Table rows={report.statements || []} rowKey={(r) => r.officeId} empty="No Enterprise offices" columns={[
        { key: "office", label: "Office", render: (r) => <span>{r.office}<div className="text-[11px]" style={FNT}>{statusLabel(r.status)}</div></span> },
        { key: "rev", label: "Revenue", right: true, render: (r) => money(r.revenue?.total) },
        { key: "rent", label: "Rent paid", right: true, render: (r) => money(r.expenses?.rent) },
        { key: "mnt", label: "Maint. / elec. / other", right: true, render: (r) => money((r.expenses?.maintenance || 0) + (r.expenses?.electricity || 0) + (r.expenses?.otherCharges || 0) + (r.expenses?.otherRecurring || 0)) },
        { key: "vac", label: "Vacancy", right: true, render: (r) => <span>{money(r.vacancy?.cost)}<div className="text-[11px]" style={FNT}>{r.vacancy?.days || 0} days</div></span> },
        { key: "con", label: "Contribution", right: true, render: (r) => <b style={{ color: r.contribution < 0 ? "var(--g-bad, #dc2626)" : undefined }}>{money(r.contribution)}</b> },
        { key: "inv", label: "Investment + reg.", right: true, render: (r) => money((r.investment?.total || 0) + (r.registration?.total || 0)) },
        { key: "pl", label: "Profit / loss", right: true, render: (r) => <b style={{ color: r.profitLoss < 0 ? "var(--g-bad, #dc2626)" : undefined }}>{money(r.profitLoss)}</b> },
        { key: "dep", label: "Deposits paid / collected", right: true, render: (r) => `${money(r.deposits?.paidToLandlord)} / ${money(r.deposits?.collectedFromTenant)}` },
      ]} />
    </Panel>
    <Panel title={`TDS and GST by financial year · ${(report.taxSummary || []).length}`}>
      <Table rows={report.taxSummary || []} rowKey={(r) => `${r.office}-${r.side}-${r.financialYear}`} empty="No tax rows" columns={[
        { key: "office", label: "Office", render: (r) => r.office },
        { key: "fy", label: "FY", render: (r) => r.financialYear },
        { key: "side", label: "Side", render: (r) => (r.side === "TENANT" ? "Tenant pays us" : "We pay landlord") },
        { key: "g", label: "Gross", right: true, render: (r) => money(r.gross) },
        { key: "gst", label: "GST", right: true, render: (r) => money(r.gst) },
        { key: "tds", label: "TDS", right: true, render: (r) => money(r.tdsExpected) },
        { key: "net", label: "Net", right: true, render: (r) => money(r.net) },
        { key: "p", label: "Pending records", right: true, render: (r) => r.pendingRecords || "–" },
      ]} />
    </Panel>
    <Panel title={`Office performance · ${(report.offices || []).length}`}>
      <Table rows={report.offices || []} empty="No Enterprise offices" columns={[
        { key: "office", label: "Office", render: (o) => o.office },
        { key: "status", label: "Status", render: (o) => titleCase(o.status) },
        { key: "tenant", label: "Tenant", render: (o) => o.tenant || "Not rented" },
        { key: "ownerRent", label: "Owner rent", right: true, render: (o) => money(o.ownerRent) },
        { key: "tenantRent", label: "Tenant rent", right: true, render: (o) => money(o.tenantRent) },
        { key: "holding", label: "Holding cost / mo", right: true, render: (o) => money(o.holdingCost) },
        { key: "contribution", label: "Contribution (est.)", right: true, render: (o) => money(o.contribution) },
        { key: "payOver", label: "Landlord overdue", right: true, render: (o) => money(o.payableOverdue) },
        { key: "recOver", label: "Tenant overdue", right: true, render: (o) => money(o.receivableOverdue) },
      ]} />
    </Panel>
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Panel title={`Maintenance · ${(report.maintenance || []).length}`}>
        <Table rows={report.maintenance || []} empty="No maintenance charges" columns={[
          { key: "office", label: "Office", render: (m) => m.office },
          { key: "ob", label: "Landlord billed", right: true, render: (m) => money(m.ownerBilled) },
          { key: "op", label: "Paid", right: true, render: (m) => money(m.ownerPaid) },
          { key: "tb", label: "Tenant billed", right: true, render: (m) => money(m.tenantBilled) },
          { key: "tc", label: "Collected", right: true, render: (m) => money(m.tenantCollected) },
          { key: "v", label: "Variance", right: true, render: (m) => <span style={{ color: m.variance < 0 ? "var(--g-warn)" : undefined }}>{money(m.variance)}</span> },
        ]} />
      </Panel>
      <Panel title={`Deposits · ${(report.deposits || []).length}`}>
        <Table rows={report.deposits || []} empty="No deposits" columns={[
          { key: "office", label: "Office", render: (d) => d.office },
          { key: "side", label: "Side", render: (d) => <Tag tone={d.side === "OWNER" ? "warn" : "info"}>{d.side === "OWNER" ? "With landlord" : "From tenant"}</Tag> },
          { key: "req", label: "Required", right: true, render: (d) => money(d.required) },
          { key: "paid", label: "Paid / collected", right: true, render: (d) => money(d.paidOrCollected) },
          { key: "back", label: "Refunded / adjusted", right: true, render: (d) => money((d.refunded || 0) + (d.deducted || 0) + (d.adjusted || 0)) },
          { key: "out", label: "Outstanding", right: true, render: (d) => money(d.outstanding) },
          { key: "by", label: "Settle by", render: (d) => (d.expectedSettlementDate ? fmtDate(d.expectedSettlementDate) : "—") },
        ]} />
      </Panel>
    </div>
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Panel title="Fit-out budget vs actual">
        <Table rows={fitOutRows} empty="No offices" columns={[
          { key: "office", label: "Office", render: (o) => o.office },
          { key: "b", label: "Budget", right: true, render: (o) => money(o.fitOutBudget) },
          { key: "a", label: "Actual", right: true, render: (o) => <span style={{ color: (o.fitOutActual || 0) > (o.fitOutBudget || 0) && o.fitOutBudget ? "var(--g-warn)" : undefined }}>{money(o.fitOutActual)}</span> },
          { key: "v", label: "Variance", right: true, render: (o) => money((o.fitOutBudget || 0) - (o.fitOutActual || 0)) },
          { key: "p", label: "Payback (est.)", right: true, render: (o) => (o.paybackMonths != null ? `${o.paybackMonths} mo` : "—") },
        ]} />
      </Panel>
      <Panel title={`Fit-out expenses · ${(report.fitOut || []).length}`}>
        <Table rows={report.fitOut || []} empty="No fit-out expenses in this range" columns={[
          { key: "office", label: "Office", render: (f) => f.office },
          { key: "date", label: "Date", render: (f) => fmtDate(f.date) },
          { key: "cat", label: "Category", render: (f) => titleCase(f.category || "") },
          { key: "vendor", label: "Vendor", render: (f) => f.vendor || "—" },
          { key: "amt", label: "Amount", right: true, render: (f) => money(f.amount) },
          { key: "st", label: "Status", render: (f) => titleCase(f.status || "") },
        ]} />
      </Panel>
    </div>
    <OccupancyHistory rows={(report.occupancy || []).map((r) => ({ ...r, officeName: r.office }))} showOffice />
    <Panel title={`Deadlines · ${(report.deadlines || []).length}`}>
      <Table rows={report.deadlines || []} empty="No upcoming lease deadlines" columns={[
        { key: "office", label: "Office", render: (d) => d.officeName },
        { key: "type", label: "Type", render: (d) => titleCase(d.type) },
        { key: "message", label: "Details", render: (d) => d.message },
        { key: "date", label: "Date", render: (d) => fmtDate(d.date) },
      ]} />
    </Panel>
  </Page>;
};

const EnterpriseWorkspacePage = () => {
  const page = useLocation().pathname.split("/")[2] || "overview";
  if (page === "offices") return <EnterpriseOfficesPage />;
  if (page === "tenants") return <EnterpriseTenantsPage />;
  if (page === "owners") return <EnterpriseOwnersPage />;
  if (page === "payments") return <EnterprisePaymentsPage />;
  if (page === "reports") return <EnterpriseReportsPage />;
  return null;
};

export default EnterpriseWorkspacePage;
