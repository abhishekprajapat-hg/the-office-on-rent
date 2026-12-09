import React, { useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ArrowLeft, Building2, FileText, History, Landmark, Pencil, ReceiptText, ShieldCheck, Users, Wallet } from "lucide-react";
import { getOwnerDetail, getTenantDetail } from "../../services/enterpriseService";
import { usePermissions } from "../../context/usePermissions";
import { FNT, MUT, field } from "../inventory/components/contactGlassTokens";
import { Btn, ErrorLine, Panel, Stat, Table, Tag } from "../database/dbUi";
import { fmtDate, money, titleCase, useLoader } from "../database/dbHelpers";
import { tenureLabel } from "../../utils/noticePeriod";
import { EnterpriseOwnerDialog, GstMonthTable, OwnerKycPanel, TdsQuarterTable, TenantDialog } from "./enterpriseForms";
import { OccupancyHistory } from "./EnterpriseOfficePage";
import { Attachments } from "./enterpriseWidgets";
import { STATUS_TONE, statusLabel } from "./enterpriseHelpers";

/*
 * One owner or one tenant with everything about them (Enhancement Nov 2026):
 * profile and contacts, each agreement with its terms, money, deposit, TDS /
 * GST, notice and documents, the offices involved, KYC and history. Replaces
 * the separate Agreements and Documents pages.
 */
const DOC_TONE = { PENDING: "mute", UPLOADED: "info", UNDER_REVIEW: "warn", VERIFIED: "ok", REJECTED: "bad", NOT_APPLICABLE: "mute" };
const AG_TONE = { ACTIVE: "ok", NOTICE: "warn", DRAFT: "mute", EXPIRED: "mute", TERMINATED: "bad", RENEWED: "info" };
const Row = ({ label, children }) => <div className="flex justify-between gap-3 py-1 text-[13px]" style={{ borderTop: "1px solid var(--g-div)" }}><span style={MUT}>{label}</span><span className="text-right font-medium">{children ?? "–"}</span></div>;

const DocList = ({ docs = [], canDownload, empty = "No document" }) => (docs.length ? docs.map((d) => {
  const latest = d.versions?.[d.versions.length - 1];
  return <div key={d._id} className="flex flex-wrap items-center gap-2 py-1.5 text-[13px]" style={{ borderTop: "1px solid var(--g-div)" }}>
    <span className="min-w-[160px] flex-1"><b>{d.label}</b><span className="text-[12px]" style={FNT}>{[d.category ? titleCase(d.category) : "", latest ? `v${d.versions.length} · ${fmtDate(latest.uploadedAt)}` : ""].filter(Boolean).map((x) => ` · ${x}`).join("")}</span></span>
    <Tag tone={DOC_TONE[d.status] || "mute"}>{titleCase(d.status)}</Tag>
    {latest ? (canDownload ? <a href={latest.url} target="_blank" rel="noreferrer" className="text-[12.5px] font-semibold" style={{ color: "var(--g-b)" }}>Open</a> : <span className="text-[12px]" style={FNT}>restricted</span>) : null}
  </div>;
}) : <div className="text-[13px]" style={FNT}>{empty}</div>);

const AgreementCard = ({ a, isOwner, canDownload }) => {
  const [open, setOpen] = useState(a.isCurrent);
  const m = a.money || {};
  return <Panel title={`${a.agreementCode} · ${a.officeName}`} icon={Landmark} action={<span className="flex flex-wrap items-center gap-1.5">
    <Tag tone={AG_TONE[a.status] || "mute"}>{titleCase(a.status)}</Tag>{a.isCurrent ? <Tag tone="info">Current</Tag> : null}
    <Btn onClick={() => setOpen((x) => !x)}>{open ? "Hide details" : "Show details"}</Btn>
    <Link to={`/enterprise/offices/${a.officeId}`}><Btn>Open office</Btn></Link>
  </span>}>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      <Stat label="Rent now" value={a.rentNow == null ? "–" : money(a.rentNow)} note={`Base ${money(a.baseRent)}`} />
      <Stat label="Term" value={`${fmtDate(a.commencementDate)} – ${fmtDate(a.endDate)}`} note={a.tenureMonths ? tenureLabel(a.tenureMonths) : undefined} />
      <Stat label={isOwner ? "Billed by landlord (due so far)" : "Billed to tenant (due so far)"} value={money(m.billed)} note={`Upcoming ${money(m.upcoming)}${m.gst ? ` · incl. GST ${money(m.gst)}` : ""}`} />
      <Stat label={isOwner ? "Paid" : "Received"} value={money(m.settledCash)} tone="ok" note={m.tds ? `+ TDS ${money(m.tds)}` : undefined} />
      <Stat label="Outstanding" value={money(m.outstanding)} tone={m.overdue ? "bad" : "warn"} note={m.overdue ? `Overdue ${money(m.overdue)}` : undefined} />
      <Stat label="Deposit held" value={money(a.deposit?.held)} note={`${isOwner ? "Paid" : "Collected"} ${money(a.deposit?.paidOrCollected)} of ${money(a.deposit?.required)}`} />
    </div>
    {open ? <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div>
        <Row label="Office">{a.officeName} <span style={FNT}>({statusLabel(a.officeStatus)})</span></Row>
        <Row label="Building address">{a.officeAddress}</Row>
        <Row label="Agreement type">{a.agreementType || "–"}</Row>
        <Row label="Signed / possession">{fmtDate(a.signingDate)} / {fmtDate(a.possessionDate)}</Row>
        <Row label="Commencement / rent starts">{fmtDate(a.commencementDate)} / {fmtDate(a.rentCommencementDate || a.commencementDate)}</Row>
        <Row label="Expiry">{fmtDate(a.endDate)}{a.billingEndDate ? ` · billed to ${fmtDate(a.billingEndDate)}` : ""}</Row>
        <Row label="Tenure">{a.tenureMonths ? tenureLabel(a.tenureMonths) : "–"}</Row>
        <Row label="Lock-in">{[a.lockInMonths ? tenureLabel(a.lockInMonths) : "", a.lockInEndDate ? `expires ${fmtDate(a.lockInEndDate)}` : ""].filter(Boolean).join(" · ") || "–"}</Row>
        <Row label="Notice period">{a.noticePeriodMonths ? tenureLabel(a.noticePeriodMonths) : "–"}</Row>
        {a.notice?.status ? <Row label="Notice">{titleCase(a.notice.status)} · from {fmtDate(a.notice.activationDate)} · vacating {fmtDate(a.notice.expectedVacatingDate)}{a.notice.remarks ? ` · ${a.notice.remarks}` : ""}</Row> : null}
        {a.occupancyEndedAt ? <Row label="Occupancy ended">{fmtDate(a.occupancyEndedAt)}{a.occupancyEndReason ? ` · ${a.occupancyEndReason}` : ""}</Row> : null}
        <Row label="Rent due day">{a.rentDueDay || "–"}</Row>
        <Row label="Maintenance">{a.maintenance?.method === "PER_SQFT" ? `${money(a.maintenance.rate)}/sq ft × ${a.maintenance.area} = ${money(a.maintenanceMonthly)}` : a.maintenanceMonthly ? money(a.maintenanceMonthly) : titleCase(a.maintenance?.method || "INCLUDED")}</Row>
        <Row label="GST">{a.gstApplicable === false ? "Not applicable" : a.gstPercent != null ? `${a.gstPercent}%` : "Not set"}</Row>
        <Row label="TDS">{a.tdsPercent != null ? `${a.tdsPercent}% · expected ${money(m.tdsExpected)} · recorded ${money(m.tds)}` : "None"}</Row>
        <Row label="Deposit">{`Required ${money(a.deposit?.required)} · refunded ${money(a.deposit?.refunded)} · deducted ${money(a.deposit?.deducted)}`}</Row>
        {a.renewalTerms ? <Row label="Renewal terms">{a.renewalTerms}</Row> : null}
        {a.terminationTerms ? <Row label="Termination terms">{a.terminationTerms}</Row> : null}
      </div>
      <div className="flex flex-col gap-3">
        <div className="rounded-2xl p-3" style={field}>
          <div className="mb-1 text-[12.5px] font-semibold">Rent and escalations</div>
          <div className="text-[13px]">From {fmtDate(a.rentCommencementDate || a.commencementDate)}: <b>{money(a.baseRent)}</b></div>
          {(a.escalationHistory || []).map((e, i) => <div key={i} className="text-[13px]">From {fmtDate(e.effectiveDate)}: {money(e.rentBefore)} → <b>{money(e.rentAfter)}</b> <span style={FNT}>({e.method === "PERCENT" ? `+${e.value}%` : e.method === "AMOUNT" ? `+${money(e.value)}` : "new rent"})</span></div>)}
        </div>
        <div className="rounded-2xl p-3" style={field}>
          <div className="mb-1 text-[12.5px] font-semibold">Due next</div>
          {(m.dueNow || []).length ? m.dueNow.map((o) => <div key={o._id} className="flex justify-between text-[13px]"><span>{o.label} · {fmtDate(o.dueDate)}</span><span style={{ color: o.daysOverdue ? "var(--g-bad, #dc2626)" : undefined }}>{money(o.balance)}{o.daysOverdue ? ` · ${o.daysOverdue}d late` : ""}</span></div>) : <div className="text-[13px]" style={FNT}>Nothing outstanding</div>}
        </div>
        <div className="rounded-2xl p-3" style={field}>
          <div className="mb-1 text-[12.5px] font-semibold">Agreement documents · {a.documents?.length || 0}</div>
          <DocList docs={a.documents} canDownload={canDownload} empty="No agreement document yet - upload on the office's Documents tab or in the agreement form" />
        </div>
      </div>
      <div className="lg:col-span-2">
        <div className="mb-1 text-[12.5px] font-semibold">{isOwner ? "Payments made" : "Money received"} · {a.payments?.length || 0}</div>
        <Table rows={a.payments || []} empty="No payment yet" columns={[
          { key: "d", label: "Date", render: (t) => fmtDate(t.date) },
          { key: "a", label: "Cash", right: true, render: (t) => money(t.amount) },
          { key: "t", label: "TDS", right: true, render: (t) => money(t.tdsAmount) },
          { key: "m", label: "Mode / ref", render: (t) => <span style={MUT}>{[titleCase(t.mode), t.reference].filter(Boolean).join(" · ")}</span> },
          { key: "f", label: "Proof", render: (t) => <Attachments files={t.attachments} canDownload={canDownload} target="transaction" id={t._id} /> },
        ]} />
      </div>
      {(a.agreementExpenses || []).length || (a.taxRecords || []).length ? <div className="lg:col-span-2 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div><div className="mb-1 text-[12.5px] font-semibold">Registration / stamp duty</div>
          <Table rows={a.agreementExpenses || []} empty="None" columns={[
            { key: "d", label: "Date", render: (r) => fmtDate(r.date) },
            { key: "t", label: "Expense", render: (r) => titleCase(r.expenseType) },
            { key: "a", label: "Amount", right: true, render: (r) => money(r.amount) },
            { key: "s", label: "Status", render: (r) => titleCase(r.paymentStatus) },
          ]} /></div>
        <div><div className="mb-1 text-[12.5px] font-semibold">TDS / GST records</div>
          <Table rows={a.taxRecords || []} empty="None" columns={[
            { key: "t", label: "Record", render: (r) => `${r.taxType} · ${[r.financialYear, r.period].filter(Boolean).join(" ")}` },
            { key: "a", label: "Amount", right: true, render: (r) => money(r.amount) },
            { key: "s", label: "Status", render: (r) => titleCase(r.taxStatus) },
          ]} /></div>
      </div> : null}
    </div> : null}
  </Panel>;
};

const EnterprisePartyPage = () => {
  const { partyId } = useParams();
  const isOwner = useLocation().pathname.startsWith("/enterprise/owners");
  const { canDownloadClientDocuments, role } = usePermissions();
  const canManage = ["ADMIN", "MANAGER"].includes(String(role || "").toUpperCase());
  const canDownload = Boolean(canDownloadClientDocuments) || String(role || "").toUpperCase() === "ADMIN";
  const { data: d, error, reload } = useLoader(() => (isOwner ? getOwnerDetail(partyId) : getTenantDetail(partyId)), [partyId, isOwner]);
  const [editing, setEditing] = useState(false);
  if (!d) return <div className="p-5"><ErrorLine message={error} /></div>;
  const p = d.party;
  const s = d.summary;
  const contacts = (p.contacts || []).filter((c) => c.active !== false);
  const ROLE = { PRIMARY: "Primary", SIGNATORY: "Signing authority", ACCOUNTS: "Accounts", TDS: "TDS / compliance", FACILITY: "Facility", NOTICE: "Legal notices", ESCALATION: "Escalation contact", PA: "PA", PROPERTY_MANAGER: "Property manager", LEGAL: "Legal", OTHER: "Other" };
  return <div className="custom-scrollbar h-full min-h-0 w-full overflow-y-auto overscroll-contain p-3 sm:p-5" style={{ color: "var(--g-ink)" }}>
    <div className="flex w-full flex-col gap-4">
      <Link to={isOwner ? "/enterprise/owners" : "/enterprise/tenants"} className="inline-flex items-center gap-1.5 text-[13px]" style={MUT}><ArrowLeft size={15} /> {isOwner ? "Owners" : "Tenants"}</Link>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-semibold">{isOwner ? p.name : p.legalName}</h1>
          <div className="text-[13px]" style={MUT}>{[isOwner ? p.ownerCode : p.tenantCode, isOwner ? p.entityName : p.tradeName, titleCase(p.entityType || "INDIVIDUAL"), p.active === false ? "Inactive" : ""].filter(Boolean).join(" · ")}</div>
        </div>
        <Btn onClick={() => setEditing(true)}><Pencil size={14} /> Edit {isOwner ? "owner" : "tenant"}</Btn>
      </div>
      <ErrorLine message={error} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        <Stat label="Offices" value={s.offices} />
        <Stat label="Agreements" value={`${s.currentAgreements} current`} note={`${s.totalAgreements} in all`} />
        <Stat label="Rent / month now" value={money(s.monthlyRent)} tone="info" />
        <Stat label={isOwner ? "Billed by them (due so far)" : "Billed to them (due so far)"} value={money(s.billed)} note={`Upcoming ${money(s.upcoming)}`} />
        <Stat label={isOwner ? "Paid to them" : "Received from them"} value={money(s.settled)} tone="ok" note={s.tds ? `+ TDS ${money(s.tds)}` : undefined} />
        <Stat label="Outstanding" value={money(s.outstanding)} tone={s.overdue ? "bad" : "warn"} note={s.overdue ? `Overdue ${money(s.overdue)}` : undefined} />
        <Stat label="Deposit held" value={money(s.depositHeld)} note={isOwner ? "With this landlord" : "Owed back to this tenant"} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Details" icon={isOwner ? Landmark : Users}>
          {isOwner ? <>
            <Row label="Phone">{p.phone || "–"}</Row><Row label="Email">{p.email || "–"}</Row><Row label="Address">{p.address || "–"}</Row>
            <Row label="PAN">{p.pan || "–"}</Row><Row label="GSTIN">{p.gstin || "–"}</Row>
          </> : <>
            <Row label="Trade name">{p.tradeName || "–"}</Row><Row label="Business address">{p.businessAddress || "–"}</Row><Row label="Registered address">{p.registeredAddress || "–"}</Row>
            <Row label="PAN">{p.pan || "–"}</Row><Row label="GSTIN">{p.gstin || "–"}</Row>{p.cin ? <Row label="CIN">{p.cin}</Row> : null}{p.llpin ? <Row label="LLPIN">{p.llpin}</Row> : null}<Row label="TAN">{p.tan || "–"}</Row>
          </>}
          {p.notes ? <Row label="Notes">{p.notes}</Row> : null}
          <Row label="Added">{fmtDate(p.createdAt)}</Row>
        </Panel>
        <Panel title={`Contacts · ${contacts.length}`} icon={Users}>
          {contacts.length ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{contacts.map((c, i) => <div key={c._id || i} className="rounded-xl p-2.5 text-[13px]" style={field}>
            <Tag tone={c.role === "SIGNATORY" ? "vio" : c.role === "ESCALATION" ? "warn" : "a"}>{ROLE[c.role] || titleCase(c.role)}</Tag> <b>{c.name}</b>
            <div style={MUT}>{[c.designation, c.phone, c.email].filter(Boolean).join(" · ") || "No phone / email"}</div>
          </div>)}</div> : <div className="text-[13px]" style={FNT}>No contact saved</div>}
        </Panel>
      </div>

      <Panel title={`Offices · ${d.offices.length}`} icon={Building2}>
        <Table rows={d.offices} empty={isOwner ? "No office leased from this owner yet" : "No office rented yet"} columns={[
          { key: "o", label: "Office", render: (o) => <Link to={`/enterprise/offices/${o._id}`} className="font-semibold" style={{ color: "var(--g-b)" }}>{o.officeCode} · {o.name}</Link> },
          { key: "a", label: "Building address", render: (o) => <span style={MUT}>{o.address}</span> },
          { key: "s", label: "Status", render: (o) => <Tag tone={STATUS_TONE[o.status] || "mute"}>{statusLabel(o.status)}</Tag> },
        ]} />
      </Panel>

      <div className="flex items-center gap-2"><FileText size={16} color="var(--g-b)" /><h2 className="text-[16px] font-semibold">Agreements · {d.agreements.length}</h2></div>
      {d.agreements.length ? d.agreements.map((a) => <AgreementCard key={a._id} a={a} isOwner={isOwner} canDownload={canDownload} />) : <div className="text-[13px]" style={FNT}>No agreement yet. Add one from an office's {isOwner ? "Owner lease" : "Tenant"} tab.</div>}

      {isOwner ? <Panel title="KYC and company documents" icon={ShieldCheck}><OwnerKycPanel owner={p} canManage={canManage} canDownload={canDownload} /></Panel> : (
        <Panel title={`Documents · ${d.checklist ? `${d.checklist.verified}/${d.checklist.required} required verified` : ""}`} icon={ShieldCheck}>
          {(d.checklist?.rows || []).map((r) => {
            const doc = r.document;
            const latest = doc?.versions?.[doc.versions.length - 1];
            return <div key={`${r.key}-${r.signatoryId || ""}`} className="flex flex-wrap items-center gap-2 py-1.5 text-[13px]" style={{ borderTop: "1px solid var(--g-div)" }}>
              <span className="min-w-[180px] flex-1"><b>{r.label}</b>{r.required ? null : <span style={FNT}> (optional)</span>}<span className="text-[12px]" style={MUT}> · {r.scope === "SIGNATORY" ? r.signatoryName : r.scope === "AGREEMENT" ? "Agreement" : "Company"}</span></span>
              <Tag tone={DOC_TONE[doc?.status || "PENDING"]}>{titleCase(doc?.status || "PENDING")}</Tag>
              {latest ? (canDownload ? <a href={latest.url} target="_blank" rel="noreferrer" className="text-[12.5px] font-semibold" style={{ color: "var(--g-b)" }}>Open</a> : <span className="text-[12px]" style={FNT}>restricted</span>) : null}
            </div>;
          })}
          {d.documents.filter((x) => !x.checklistKey).length ? <><div className="mt-2 text-[12.5px] font-semibold">Other documents</div><DocList docs={d.documents.filter((x) => !x.checklistKey)} canDownload={canDownload} /></> : null}
          <p className="mt-2 text-[12px]" style={FNT}>Upload or verify on the office's Documents tab, or with Edit tenant.</p>
        </Panel>
      )}

      {!isOwner ? <Panel title="TDS deducted by this tenant" icon={ReceiptText}>
        <TdsQuarterTable rows={d.tdsQuarters || []} side="TENANT" />
        <p className="mt-2 text-[12px]" style={FNT}>Gross rent less the agreed TDS is what should arrive; "TDS deducted" and "Net received" come from recorded receipts. Form 16A certificates are recorded on the office's "Electricity, registration & tax" tab.</p>
      </Panel> : null}

      <Panel title={isOwner ? `GST paid to this landlord${p.gstin ? ` · GSTIN ${p.gstin}` : ""}` : `GST collected from this tenant${p.gstin ? ` · GSTIN ${p.gstin}` : ""}`} icon={ReceiptText}>
        <GstMonthTable rows={d.gstMonths || []} side={isOwner ? "OWNER" : "TENANT"} />
        <p className="mt-2 text-[12px]" style={FNT}>GST is kept apart from rent: it is not counted as revenue or expense. GST records (challan / invoice) are added on the office's "Electricity, registration & tax" tab.</p>
      </Panel>

      {isOwner ? <Panel title="TDS we deduct from this landlord's rent" icon={ReceiptText}>
        <TdsQuarterTable rows={d.tdsQuarters || []} side="OWNER" />
        <p className="mt-2 text-[12px]" style={FNT}>Lease rent less TDS is the net paid to the landlord; the TDS is deposited with the government. Record each month's challan (or the quarter's Form 16A) on the office's tax tab.</p>
      </Panel> : null}

      {!isOwner ? <OccupancyHistory rows={d.occupancy || []} showOffice /> : null}

      {isOwner ? <Panel title={`Change history · ${(p.history || []).length}`} icon={History}>
        {(p.history || []).length ? [...p.history].reverse().map((h, i) => <div key={i} className="py-1 text-[12.5px]" style={{ borderTop: i ? "1px solid var(--g-div)" : undefined }}>
          <span style={MUT}>{fmtDate(h.at)} · {h.byName || "–"}</span> changed {(h.changes || []).map((c) => titleCase(c)).join(", ")}
        </div>) : <div className="text-[13px]" style={FNT}>No change since the owner was added</div>}
        <p className="mt-2 text-[11.5px]" style={FNT}>Every upload, review and download of KYC files is also logged with the user and time.</p>
      </Panel> : null}

      <Panel title="Money at a glance" icon={isOwner ? Wallet : ReceiptText}>
        <Table rows={d.agreements} empty="No agreement" columns={[
          { key: "a", label: "Agreement", render: (a) => `${a.agreementCode} · ${a.officeName}` },
          { key: "b", label: "Billed (due so far)", right: true, render: (a) => money(a.money.billed) },
          { key: "u", label: "Upcoming", right: true, render: (a) => money(a.money.upcoming) },
          { key: "p", label: isOwner ? "Paid" : "Received", right: true, render: (a) => money(a.money.settledCash) },
          { key: "t", label: "TDS", right: true, render: (a) => money(a.money.tds) },
          { key: "o", label: "Outstanding", right: true, render: (a) => <b>{money(a.money.outstanding)}</b> },
          { key: "d", label: "Deposit held", right: true, render: (a) => money(a.deposit.held) },
        ]} />
      </Panel>
      <div className="flex items-center gap-2 text-[12px]" style={FNT}><History size={13} /> Previous agreements and tenants stay here; nothing is deleted when an agreement ends.</div>
    </div>
    {editing && isOwner ? <EnterpriseOwnerDialog owner={p} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} /> : null}
    {editing && !isOwner ? <TenantDialog tenant={p} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} /> : null}
  </div>;
};

export default EnterprisePartyPage;
