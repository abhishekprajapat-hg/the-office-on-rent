import React, { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertTriangle, ArrowLeft, BarChart3, BellRing, BookOpenCheck, Building2, FileText, Hammer, History, Landmark, LogOut, PiggyBank, Plus, ReceiptText, Scale, ShieldCheck, Upload, Users, Wallet, Zap,
} from "lucide-react";
import { toErrorMessage } from "../../utils/errorMessage";
import { usePermissions } from "../../context/usePermissions";
import { uploadFile } from "../../services/uploadService";
import {
  getEnterpriseReport, getOffice, getOfficeBooks, recordNotice, syncEnterpriseBooks, recoverFromTenant, reviewEnterpriseDocument, updateLedgerEntry, updateOffice, uploadEnterpriseDocument,
} from "../../services/enterpriseService";
import { FNT, MUT, field } from "../inventory/components/contactGlassTokens";
import { Btn, ErrorLine, Input, Panel, Select, Stat, Table, Tag } from "../database/dbUi";
import {
  AgreementDialog, ChargeDialog, EndOccupancyDialog, PortalCheckDialog, FitOutBudgetDialog, OperatorDialog, RenewAgreementDialog, GstMonthTable, TdsQuarterTable, LedgerDialog, NoticeDialog, ObligationActionDialog, OfficeCostFields, OwnerContactChips, OwnerKycPanel, PaymentDialog, StaffSelect, TenantDialog, TenantPicker,
  WizardInput, WizardSelect, WizardTextArea,
} from "./enterpriseForms";
import { tenureLabel } from "../../utils/noticePeriod";
import { Attachments, FilePickButton, ReminderList } from "./enterpriseWidgets";
import FormWizard from "../../components/ui/FormWizard";
import { FormGroup, ReviewGroup } from "../../components/ui/formKit";
import { SEVERITY_TONE, STATUS_TONE, currentFinancialYear, financialYears, officeCostPayload, periodParams, officeName, statusLabel, statusOptions, useEnterpriseMeta } from "./enterpriseHelpers";
import { fmtDate, isoDate, money, options, titleCase, useLoader } from "../database/dbHelpers";

/* One Enterprise office (2.2-2.9): both agreements, money both ways, deposits, fit-out, documents. */
const TABS = [
  ["overview", "Overview", Building2], ["owner", "Owner lease", Landmark], ["tenant", "Tenant", Users], ["payable", "Pay landlord", Wallet],
  ["receivable", "Collect from tenant", ReceiptText], ["deposits", "Deposits", PiggyBank], ["fitout", "Fit-out", Hammer], ["costs", "Electricity, registration & tax", Zap],
  ["statement", "Statement", BarChart3], ["documents", "Documents", FileText], ["books", "In the books", BookOpenCheck],
];
const OB_TONE = { PAID: "ok", PARTIALLY_PAID: "info", OVERDUE: "bad", DUE: "warn", UPCOMING: "mute", DISPUTED: "vio", WAIVED_ADJUSTED: "mute" };
const DOC_TONE = { PENDING: "mute", UPLOADED: "info", UNDER_REVIEW: "warn", VERIFIED: "ok", REJECTED: "bad", NOT_APPLICABLE: "mute" };

const EnterpriseOfficePage = () => {
  const { officeId } = useParams();
  const meta = useEnterpriseMeta();
  const { canDownloadClientDocuments, role } = usePermissions();
  const canManage = ["ADMIN", "MANAGER"].includes(String(role || "").toUpperCase());
  const [tab, setTab] = useState("overview");
  const { data: d, error, setError, reload: load } = useLoader(() => getOffice(officeId), [officeId]);
  const [dialog, setDialog] = useState(null);
  if (!d) return <div className="p-5"><ErrorLine message={error} /></div>;
  const { office, ownerAgreement, tenantAgreement, tenant, obligations, deposits, fitOut, checklist, alerts, metrics, financial, landlord, transactions, ledger, escalations, assignedUser, otherContacts = [], reminders = [], vacancy = {}, occupancy = [], taxSummary = [], links = null, operator = null, agreements: allAgreements = [] } = d;
  const renewalOf = (a) => (a?.renewedByAgreementId ? allAgreements.find((x) => String(x._id) === String(a.renewedByAgreementId)) : null);
  const noticeOpen = ["SCHEDULED", "ACTIVE"].includes(tenantAgreement?.notice?.status);
  const canDownload = Boolean(canDownloadClientDocuments) || String(role || "").toUpperCase() === "ADMIN";
  const close = () => setDialog(null);
  const done = () => { setDialog(null); load(); };

  return (
    // Its own scroll area, like the other Enterprise pages, so long tabs scroll.
    <div className="custom-scrollbar h-full min-h-0 w-full overflow-y-auto overscroll-contain">
    <div className="flex w-full min-w-0 flex-col gap-4 p-3 sm:p-5" style={{ color: "var(--g-ink)" }}>
      <Link to="/enterprise/offices" className="inline-flex items-center gap-1.5 text-[13px]" style={MUT}><ArrowLeft size={15} /> Enterprise Offices</Link>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-semibold">{officeName(office)}</h1>
          <div className="flex flex-wrap items-center gap-1.5 text-[13px]" style={MUT}>
            <span>{office.officeCode}</span>
            <Tag tone={STATUS_TONE[office.operationalStatus] || "mute"}>{statusLabel(office.operationalStatus)}</Tag>
            <Tag tone="mute">Fit-out: {titleCase(office.fitOutStatus)}</Tag>
            {noticeOpen ? <Tag tone="warn">Vacating {fmtDate(tenantAgreement.notice.expectedVacatingDate)}</Tag> : null}
            <span>· Building {office.buildingId ? <Link to={`/database/buildings/${office.buildingId}`} style={{ color: "var(--g-b)" }}>{office.name}</Link> : office.name}</span>{office.unit ? <span>· Unit {office.unit}</span> : null}{office.floor ? <span>· floor {office.floor}</span> : null}
            {office.area ? <span>· {office.area} {office.areaBasis}</span> : null}
            <span>· {assignedUser ? `Handled by ${assignedUser.name}` : "No one assigned"}</span>
          </div>
          {office.address ? <div className="mt-1 text-[13px]" style={MUT}>Building address: {office.address}</div> : null}
        </div>
        <Btn onClick={() => setDialog({ kind: "office" })}>Edit office</Btn>
      </div>
      <ErrorLine message={error} />

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {TABS.map(([k, l, TabIcon]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium"
            style={tab === k ? { background: "var(--g-bs)", color: "var(--g-b)", border: "1.5px solid var(--g-b)" } : { ...field, borderWidth: 1.5 }}>
            {React.createElement(TabIcon, { size: 14 })} {l}
          </button>
        ))}
      </div>

      {tab === "overview" ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Owner rent / month" value={money(metrics.ownerRentMonthly)} tone="warn" />
            <Stat label="Tenant rent / month" value={money(metrics.tenantRentMonthly)} tone="info" />
            <Stat label="Contribution / month" value={money(metrics.operatingContributionMonthly)} tone={metrics.operatingContributionMonthly >= 0 ? "ok" : "bad"} note="Estimate" />
            <Stat label="Payback" value={metrics.paybackMonths ? `${metrics.paybackMonths} months` : "–"} note="Estimate on actual fit-out" />
            <Stat label="Owe landlord" value={money(financial.payableOutstanding)} tone="warn" note={`Overdue ${money(financial.payableOverdue)}`} />
            <Stat label="Tenant owes" value={money(financial.receivableOutstanding)} tone="info" note={`Overdue ${money(financial.receivableOverdue)}`} />
            <Stat label="Holding cost / month" value={money(metrics.holdingCostMonthly)} tone={vacancy.currentlyVacant ? "bad" : "mute"} note={`Rent ${money(metrics.holdingBreakdown?.rent)} · maint. ${money(metrics.holdingBreakdown?.maintenance)} · elec. ${money(metrics.holdingBreakdown?.electricity)} · other ${money(metrics.holdingBreakdown?.other)}`} />
            <Stat label="Current vacancy" value={vacancy.currentlyVacant ? `${vacancy.current?.days || 0} days` : "Let"} tone={vacancy.currentlyVacant ? "bad" : "mute"} note={vacancy.currentlyVacant ? `${vacancy.current?.months || 0} months · cost so far ${money(vacancy.current?.accumulated)}${vacancy.current?.since ? ` · since ${fmtDate(vacancy.current.since)}` : ""}` : "Not vacant now"} />
            <Stat label="All vacancy so far" value={`${vacancy.days || 0} days`} tone={vacancy.days ? "warn" : "mute"} note={`Accumulated ${money(vacancy.accumulated)} since the lease began`} />
            <Stat label="Total investment" value={money(metrics.totalInvestment)} note="Fit-out + electricity connection + registration" />
            <Stat label="Revenue / month" value={money(metrics.revenueMonthly)} tone="info" note={`Expenses ${money(metrics.expensesMonthly)}`} />
          </div>
          <p className="text-[12px]" style={FNT}>{metrics.basis}</p>
          {links ? <Panel title="Linked records" icon={FileText}>
            <div className="flex flex-wrap gap-1.5 text-[12.5px]">
              {links.building ? <Link to={`/database/buildings/${links.building.id}`}><Tag tone="info">Building · {links.building.name}</Tag></Link> : <Tag tone="warn">No building linked</Tag>}
              {links.landlord ? <Link to={`/enterprise/owners/${links.landlord.id}`}><Tag tone="info">Landlord · {links.landlord.name}</Tag></Link> : <Tag tone="warn">No landlord</Tag>}
              <Tag tone="a">Operator · {operator?.legalName || "The Office On Rent"}</Tag>
              {[["Landlord agreements", links.ownerAgreements], ["Tenant agreements", links.tenantAgreements], ["Tenants over time", links.tenants], ["Renewals", links.renewals], ["Notices", links.notices], ["Rent & charges", links.obligations], ["Payments", links.transactions], ["Deposit entries", links.deposits], ["Electricity bills", links.electricityBills], ["Fit-out expenses", links.fitOutExpenses], ["Registration expenses", links.registrationExpenses], ["Tax records", links.taxRecords], ["Documents", links.documents]].map(([l, n]) => <Tag key={l} tone={n ? "mute" : "mute"}>{l} · {n}</Tag>)}
            </div>
            <p className="mt-2 text-[12px]" style={FNT}>Every record here carries this office, and the agreement it belongs to; each tenant period and each renewal is its own agreement.</p>
          </Panel> : null}
          {(vacancy.byStatus || []).length ? <Panel title="Holding cost by status period" icon={Landmark}>
            <Table rows={[...vacancy.byStatus].reverse()} rowKey={(r) => `${r.status}-${r.from}`} columns={[
              { key: "s", label: "Status", render: (r) => <Tag tone={STATUS_TONE[r.status] || "mute"}>{statusLabel(r.status)}</Tag> },
              { key: "d", label: "Dates", render: (r) => <span>{fmtDate(r.from)} – {r.to ? fmtDate(r.to) : "now"}<div className="text-[11px]" style={FNT}>{r.days} days{r.rentFreeDays ? ` · ${r.rentFreeDays} rent-free` : ""}</div></span> },
              { key: "r", label: "Lease rent", right: true, render: (r) => money(r.rent) },
              { key: "m", label: "Maintenance", right: true, render: (r) => money(r.maintenance) },
              { key: "e", label: "Electricity", right: true, render: (r) => money(r.electricity) },
              { key: "o", label: "Other", right: true, render: (r) => money(r.other) },
              { key: "t", label: "Holding cost", right: true, render: (r) => <b>{money(r.total)}</b> },
            ]} />
            <p className="mt-2 text-[12px]" style={FNT}>Each period is costed on its real status dates and the lease terms on those days: rent-free days cost no rent, rent starts on the rent commencement date, and electricity stops on the tenant's hand-over. Occupied and notice periods are not vacancy (the tenant pays).</p>
          </Panel> : null}
          <Panel title={`Reminders · ${reminders.length} open`} icon={BellRing}>
            <ReminderList reminders={reminders} showOffice={false} onChanged={load} onError={setError} empty="No open reminders for this office" />
            <p className="mt-2 text-[12px]" style={FNT}>Sent to Admin, Managers and the assigned employee (and to their phones when notifications are on). Overdue money is reminded every week.</p>
          </Panel>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel title={`Alerts · ${alerts.length}`} icon={AlertTriangle}>
              {alerts.length ? alerts.map((a, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 py-1.5 text-[13px]" style={{ borderTop: i ? "1px solid var(--g-div)" : undefined }}>
                  <Tag tone={SEVERITY_TONE[a.severity]}>{a.severity}</Tag><span>{a.message}</span><span style={MUT}>{a.date ? fmtDate(a.date) : ""}{a.amount ? ` · ${money(a.amount)}` : ""}</span>
                </div>
              )) : <div className="text-[13px]" style={FNT}>Nothing needs attention</div>}
            </Panel>
            <Panel title="Status history" icon={History}>
              {[...(office.statusHistory || [])].reverse().map((h, i) => <div key={i} className="flex flex-wrap gap-2 py-1 text-[12.5px]" style={{ borderTop: i ? "1px solid var(--g-div)" : undefined }}><Tag tone={STATUS_TONE[h.status] || "mute"}>{statusLabel(h.status)}</Tag><span>{fmtDate(h.from)} – {h.to ? fmtDate(h.to) : "now"}</span>{h.note ? <span style={MUT}>· {h.note}</span> : null}</div>)}
              {!(office.statusHistory || []).length ? <div className="text-[13px]" style={FNT}>No status change yet</div> : null}
            </Panel>
            <Panel title="History" icon={History}>
              <ul className="max-h-[300px] overflow-y-auto">
                {[...(office.history || [])].reverse().map((h, i) => <li key={i} className="py-1 text-[12.5px]" style={{ borderTop: i ? "1px solid var(--g-div)" : undefined }}><span style={MUT}>{fmtDate(h.at)} · {h.byName}</span> {h.change}</li>)}
              </ul>
            </Panel>
          </div>
        </>
      ) : null}

      {tab === "owner" ? (
        <AgreementPanel side="OWNER" agreement={ownerAgreement} party={landlord ? <span className="flex flex-col gap-1.5"><Link to="/enterprise/owners" style={{ color: "var(--g-b)" }}>{landlord.name}</Link><OwnerContactChips owner={landlord} /></span> : <span style={{ color: "var(--g-warn)" }}>Enterprise Owner not set</span>}
          escalations={escalations.OWNER} onEdit={() => setDialog({ kind: "agreement", side: "OWNER", agreement: ownerAgreement ? { ...ownerAgreement, landlord, otherContacts } : null })}
          renewal={renewalOf(ownerAgreement)} onOpenRenewal={(r) => setDialog({ kind: "agreement", side: "OWNER", agreement: { ...r, landlord, otherContacts } })}
          onRenew={canManage && ownerAgreement && !ownerAgreement.renewedByAgreementId && ["ACTIVE", "NOTICE", "EXPIRED"].includes(ownerAgreement.status) ? () => setDialog({ kind: "renew", agreement: ownerAgreement }) : null}
          operator={operator} canManage={canManage} onEditOperator={() => setDialog({ kind: "operator" })}
          onNotice={ownerAgreement && ["ACTIVE", "NOTICE"].includes(ownerAgreement.status) ? () => setDialog({ kind: "notice", agreement: ownerAgreement }) : null} />
      ) : null}
      {tab === "owner" && landlord ? (
        <Panel title={`Landlord KYC · ${landlord.name}`} icon={ShieldCheck}>
          <OwnerKycPanel owner={landlord} canManage={canManage} canDownload={canDownload} />
        </Panel>
      ) : null}

      {tab === "tenant" ? (
        <>
          {tenant ? (
            <Panel title={`${tenant.legalName}${tenant.tradeName ? ` (${tenant.tradeName})` : ""}`} icon={Users} action={<span className="flex flex-wrap gap-1.5">
              <Btn onClick={() => setDialog({ kind: "tenant", tenant })}>Edit tenant</Btn>
              {tenantAgreement && ["ACTIVE", "NOTICE"].includes(tenantAgreement.status) ? (noticeOpen
                ? <Btn onClick={async () => { const remarks = window.prompt("Why is the notice withdrawn?", ""); if (remarks === null) return; try { await recordNotice(tenantAgreement._id, { withdraw: true, remarks }); load(); } catch (e) { setError(toErrorMessage(e)); } }}>Withdraw notice</Btn>
                : <Btn onClick={() => setDialog({ kind: "notice", agreement: tenantAgreement })}><BellRing size={14} /> Record notice</Btn>) : null}
              {canManage && office.tenantAgreementId ? <Btn onClick={() => setDialog({ kind: "endOccupancy" })}><LogOut size={14} /> End occupancy</Btn> : null}
              {!office.tenantAgreementId ? <Btn tone="primary" onClick={() => setDialog({ kind: "pickTenant" })}><Plus size={14} /> New tenant</Btn> : <Btn onClick={() => setDialog({ kind: "pickTenant", renewal: true })} title="Renewal or a new agreement with the same tenant">New agreement</Btn>}
            </span>}>
              {noticeOpen ? <div className="mb-2 rounded-xl px-3 py-2 text-[13px]" style={{ background: "var(--g-warn-bg, #fff7ed)", color: "var(--g-warn)" }}>
                Notice {tenantAgreement.notice.status === "ACTIVE" ? "running" : "starts"} from {fmtDate(tenantAgreement.notice.activationDate)} ({tenantAgreement.notice.durationMonths ? tenureLabel(tenantAgreement.notice.durationMonths) : `${tenantAgreement.notice.durationDays} days`}) · expected to vacate <b>{fmtDate(tenantAgreement.notice.expectedVacatingDate)}</b>{tenantAgreement.notice.remarks ? ` · ${tenantAgreement.notice.remarks}` : ""}
              </div> : null}
              <div className="text-[13px]" style={MUT}>{[tenant.tenantCode, titleCase(tenant.entityType), tenant.pan && `PAN ${tenant.pan}`, tenant.gstin && `GSTIN ${tenant.gstin}`].filter(Boolean).join(" · ")}</div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(tenant.contacts || []).map((c) => (
                  <div key={c._id} className="rounded-xl p-2.5 text-[13px]" style={field}>
                    <Tag tone={c.role === "SIGNATORY" ? "vio" : "a"}>{c.role === "SIGNATORY" ? "Signing authority" : titleCase(c.role)}</Tag> <b>{c.name}</b>
                    <div style={MUT}>{[c.designation, c.phone, c.email].filter(Boolean).join(" · ")}</div>
                  </div>
                ))}
              </div>
            </Panel>
          ) : (
            <Panel title="No tenant yet" icon={Users}>
              <p className="mb-3 text-[13px]" style={MUT}>The owner lease runs on its own - holding cost {money(metrics.holdingCostMonthly)} a month while empty. Add the tenant and their agreement when the office is let.</p>
              <Btn tone="primary" onClick={() => setDialog({ kind: "pickTenant" })}><Plus size={14} /> Add tenant agreement</Btn>
            </Panel>
          )}
          {tenantAgreement ? (
            <AgreementPanel side="TENANT" agreement={tenantAgreement} party={tenant?.legalName} escalations={escalations.TENANT} onEdit={() => setDialog({ kind: "agreement", side: "TENANT", agreement: tenantAgreement, tenantId: tenantAgreement.tenantId })}
              renewal={renewalOf(tenantAgreement)} onOpenRenewal={(r) => setDialog({ kind: "agreement", side: "TENANT", agreement: r, tenantId: r.tenantId })}
              onRenew={canManage && !tenantAgreement.renewedByAgreementId && !tenantAgreement.occupancyEndedAt && ["ACTIVE", "NOTICE", "EXPIRED"].includes(tenantAgreement.status) && tenantAgreement.notice?.status !== "ACTIVE" ? () => setDialog({ kind: "renew", agreement: tenantAgreement }) : null}
              operator={operator} canManage={canManage} onEditOperator={() => setDialog({ kind: "operator" })} />
          ) : null}
          <OccupancyHistory rows={occupancy} />
        </>
      ) : null}

      {tab === "payable" || tab === "receivable" ? (
        <MoneyTab direction={tab === "payable" ? "PAYABLE" : "RECEIVABLE"} obligations={obligations} transactions={transactions} canManage={canManage} canDownload={canDownload}
          agreementId={(tab === "payable" ? ownerAgreement : tenantAgreement)?._id} setDialog={setDialog} reload={load} setError={setError} />
      ) : null}

      {tab === "deposits" ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {["OWNER", "TENANT"].map((side) => {
            const x = deposits[side];
            return (
              <Panel key={side} title={side === "OWNER" ? "Deposit with landlord" : "Deposit from tenant"} icon={PiggyBank} action={<Btn disabled={!(side === "OWNER" ? ownerAgreement : tenantAgreement)} title="Add the agreement before recording its deposit" onClick={() => setDialog({ kind: "ledger", ledgerKind: "DEPOSIT", side })}><Plus size={14} /> Entry</Btn>}>
                <div className="mb-2 grid grid-cols-2 gap-2">
                  <Stat label="Required" value={money(x.required)} />
                  <Stat label={side === "OWNER" ? "Paid" : "Collected"} value={money(x.paidOrCollected)} tone={x.shortfall ? "warn" : "ok"} note={x.shortfall ? `Short by ${money(x.shortfall)}` : undefined} />
                  <Stat label="Refunded / deducted" value={`${money(x.refunded)} / ${money(x.deducted + x.adjusted)}`} />
                  <Stat label={side === "OWNER" ? "Still with landlord" : "Still owed to tenant"} value={money(x.outstanding)} tone="info" note={x.expectedSettlementDate ? `Settle by ${fmtDate(x.expectedSettlementDate)}` : undefined} />
                </div>
                <Table rows={[...x.entries].reverse()} empty="No entries" columns={[
                  { key: "d", label: "Date", render: (e) => fmtDate(e.date) },
                  { key: "t", label: "Entry", render: (e) => titleCase(e.entryType) },
                  { key: "a", label: "Amount", right: true, render: (e) => money(e.amount) },
                  { key: "r", label: "Ref / reason", render: (e) => <span style={MUT}>{[e.reference, e.reason].filter(Boolean).join(" · ")}</span> },
                  { key: "f", label: "Proof", render: (e) => <Attachments files={e.attachments} canDownload={canDownload} target="ledger" id={e._id} onChanged={load} onError={setError} /> },
                ]} />
              </Panel>
            );
          })}
        </div>
      ) : null}

      {tab === "fitout" ? (
        <Panel title="Fit-out" icon={Hammer} action={<div className="flex gap-2">{canManage ? <Btn onClick={() => setDialog({ kind: "fitOutBudget" })}>Approve budget</Btn> : null}<Btn tone="primary" onClick={() => setDialog({ kind: "ledger", ledgerKind: "EXPENSE" })}><Plus size={14} /> Expense</Btn></div>}>
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Approved budget" value={money(fitOut.budget)} note={fitOut.approval ? `by ${fitOut.approval.byName} · ${fmtDate(fitOut.approval.at)}` : "Not approved yet"} />
            <Stat label="Actual" value={money(fitOut.actual)} tone={fitOut.overBudget ? "bad" : "a"} note={fitOut.variance != null ? (fitOut.overBudget ? `Over by ${money(-fitOut.variance)}` : `Under by ${money(fitOut.variance)}`) : "No budget set"} />
            <Stat label="Paid to vendors" value={money(fitOut.vendorPaid)} tone="ok" />
            <Stat label="Owed to vendors" value={money(fitOut.vendorOutstanding)} tone="warn" />
            <Stat label="Electricity connection" value={office.electricityConnection === "NO" ? money(fitOut.electricityConnection) : office.electricityConnection === "YES" ? "Available" : "Not recorded"} note={office.electricityConnection === "NO" ? "Paid by us - part of setup investment" : undefined} />
            <Stat label="Total setup investment" value={money(fitOut.totalInvestment)} tone="a" note={`Fit-out + electricity connection${fitOut.totalVariance != null ? ` · ${fitOut.totalVariance < 0 ? `over budget by ${money(-fitOut.totalVariance)}` : `${money(fitOut.totalVariance)} within budget`}` : ""}`} />
            <Stat label="Bills uploaded" value={`${(fitOut.items || 0) - (fitOut.withoutBill || 0)} / ${fitOut.items || 0}`} tone={fitOut.withoutBill ? "warn" : "ok"} note={fitOut.withoutBill ? `${fitOut.withoutBill} expense(s) still need a bill` : "Every expense has its bill"} />
          </div>
          <Table rows={fitOut.categories || []} rowKey={(r) => r.category} empty="Set a budget by head with Approve budget, or add an expense" columns={[
            { key: "c", label: "Head", render: (r) => <b>{titleCase(r.category)}</b> },
            { key: "b", label: "Approved budget", right: true, render: (r) => (r.budget == null ? "–" : money(r.budget)) },
            { key: "a", label: "Actual spend", right: true, render: (r) => money(r.actual) },
            { key: "v", label: "Variance", right: true, render: (r) => (r.variance == null ? "–" : <span style={{ color: r.variance < 0 ? "var(--g-warn)" : undefined }}>{r.variance < 0 ? `over ${money(-r.variance)}` : `${money(r.variance)} left`}</span>) },
            { key: "f", label: "Bills", right: true, render: (r) => r.bills },
          ]} />
          <div className="mb-3" />
          <Table rows={ledger.filter((l) => l.kind === "EXPENSE")} empty="No expense yet" columns={[
            { key: "d", label: "Date", render: (e) => fmtDate(e.date) },
            { key: "c", label: "Category", render: (e) => titleCase(e.category) },
            { key: "v", label: "Vendor", render: (e) => e.vendor || "–" },
            { key: "a", label: "Bill", right: true, render: (e) => money(e.amount) },
            { key: "p", label: "Paid", right: true, render: (e) => money(e.amountPaid) },
            { key: "s", label: "Status", render: (e) => <Tag tone={e.paymentStatus === "PAID" ? "ok" : e.paymentStatus === "PARTIALLY_PAID" ? "info" : "warn"}>{titleCase(e.paymentStatus)}</Tag> },
            { key: "f", label: "Invoice / receipt", render: (e) => <Attachments files={e.attachments} canDownload={canDownload} target="ledger" id={e._id} onChanged={load} onError={setError} /> },
            { key: "x", label: "", render: (e) => (e.paymentStatus !== "PAID" ? <Btn onClick={async () => { const v = window.prompt("Total paid to the vendor so far (₹)", e.amountPaid); if (v === null) return; try { await updateLedgerEntry(e._id, { amountPaid: Number(v) }); load(); } catch (err) { setError(toErrorMessage(err)); } }}>Update paid</Btn> : null) },
          ]} />
        </Panel>
      ) : null}

      {tab === "costs" ? <CostsTab office={office} ledger={ledger} taxSummary={taxSummary} tdsQuarters={d.tdsQuarters || []} gstMonths={d.gstMonths || []} canManage={canManage} canDownload={canDownload} setDialog={setDialog} reload={load} setError={setError} /> : null}
      {tab === "statement" ? <StatementTab officeId={office._id} /> : null}
      {tab === "books" ? <BooksTab officeId={office._id} canManage={canManage} /> : null}

      {tab === "documents" ? (
        <div className="flex flex-col gap-4">
          <OfficeDocuments officeId={office._id} ownerAgreement={ownerAgreement} tenantAgreement={tenantAgreement} documents={d.documents} canManage={canManage} canDownload={canDownload} reload={load} setError={setError} />
          <DocumentsTab tenant={tenant} officeId={office._id} agreementId={tenantAgreement?._id} checklist={checklist} documents={d.documents} canManage={canManage} canDownload={canDownload} reload={load} setError={setError} />
        </div>
      ) : null}

      {dialog?.kind === "office" ? <OfficeEdit office={office} meta={meta} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "agreement" ? <AgreementDialog side={dialog.side} officeId={office._id} agreement={dialog.agreement} tenantId={dialog.tenantId} officeArea={office.area} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "notice" ? <NoticeDialog agreement={dialog.agreement} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "endOccupancy" ? <EndOccupancyDialog office={office} agreement={tenantAgreement} tenant={tenant} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "pickTenant" ? <TenantPicker onClose={close} onPick={(t) => setDialog({ kind: "agreement", side: "TENANT", agreement: null, tenantId: t._id })} /> : null}
      {dialog?.kind === "tenant" ? <TenantDialog tenant={dialog.tenant} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "payment" ? <PaymentDialog officeId={office._id} direction={dialog.direction} obligations={obligations} transaction={dialog.transaction} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "action" ? <ObligationActionDialog obligation={dialog.obligation} action={dialog.action} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "charge" ? <ChargeDialog officeId={office._id} direction={dialog.direction} agreementId={dialog.agreementId} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "renew" ? <RenewAgreementDialog agreement={dialog.agreement} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "operator" ? <OperatorDialog operator={operator} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "fitOutBudget" ? <FitOutBudgetDialog office={office} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "ledger" ? <LedgerDialog officeId={office._id} kind={dialog.ledgerKind} side={dialog.side} defaults={dialog.defaults} agreementId={dialog.side === "OWNER" ? ownerAgreement?._id : tenantAgreement?._id} onClose={close} onSaved={done} /> : null}
    </div>
    </div>
  );
};

const AgreementPanel = ({ side, agreement, party, escalations = [], onEdit, onNotice = null, onRenew = null, renewal = null, onOpenRenewal = null, operator = null, canManage = false, onEditOperator = null }) => {
  if (!agreement) {
    return (
      <Panel title={side === "OWNER" ? "Owner master lease" : "Tenant agreement"} icon={Landmark}>
        <p className="mb-3 text-[13px]" style={MUT}>Not entered yet.</p>
        <Btn tone="primary" onClick={onEdit}><Plus size={14} /> Add {side === "OWNER" ? "master lease" : "agreement"}</Btn>
      </Panel>
    );
  }
  const a = agreement;
  // As recorded on the agreement when it was made; the current operator details otherwise.
  const op = a.operator?.legalName ? a.operator : operator;
  const row = (l, v) => <div className="flex justify-between gap-3 py-1 text-[13px]" style={{ borderTop: "1px solid var(--g-div)" }}><span style={MUT}>{l}</span><span className="text-right font-medium">{v ?? "–"}</span></div>;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Panel title={`${side === "OWNER" ? "Owner master lease" : "Tenant agreement"} · ${a.agreementCode}`} icon={Landmark} action={<span className="flex gap-1.5">{onNotice && !["SCHEDULED", "ACTIVE"].includes(a.notice?.status) ? <Btn onClick={onNotice}><BellRing size={14} /> Record notice</Btn> : null}{onRenew ? <Btn onClick={onRenew}>Renew</Btn> : null}<Btn onClick={onEdit}>Edit / amend</Btn></span>}>
        {row(side === "OWNER" ? "Landlord" : "Tenant", party)}
        {row(side === "OWNER" ? "Lessee (operator)" : "Licensor (operator)", <span>{op?.legalName || "The Office On Rent"}<span className="block text-[11px] font-normal" style={FNT}>{[op?.gstin && `GSTIN ${op.gstin}`, op?.pan && `PAN ${op.pan}`, op?.tan && `TAN ${op.tan}`].filter(Boolean).join(" · ")}{canManage && onEditOperator ? <button type="button" className="ml-1 underline" onClick={onEditOperator}>edit</button> : null}</span></span>)}
        {a.renewalOfAgreementId ? row("Renewal of", "an earlier agreement (see occupancy history)") : null}
        {renewal ? row("Renewed by", <span>{renewal.agreementCode} · {titleCase(renewal.status)} · from {fmtDate(renewal.commencementDate)} {onOpenRenewal ? <button type="button" className="ml-1 underline" style={{ color: "var(--g-b)" }} onClick={() => onOpenRenewal(renewal)}>open</button> : null}</span>) : null}
        {row("Status", <Tag tone={a.status === "ACTIVE" ? "ok" : a.status === "NOTICE" ? "warn" : "mute"}>{titleCase(a.status)}</Tag>)}
        {row("Type", a.agreementType || "–")}
        {row("Signed", fmtDate(a.signingDate))}
        {row("Possession", fmtDate(a.possessionDate))}
        {row("Commencement", fmtDate(a.commencementDate))}
        {row("Rent starts", fmtDate(a.rentCommencementDate))}
        {row("Ends", fmtDate(a.endDate))}
        {row("Tenure", a.tenureMonths ? tenureLabel(a.tenureMonths) : "–")}
        {row("Lock-in", [a.lockInMonths ? tenureLabel(a.lockInMonths) : "", a.lockInEndDate ? `expires ${fmtDate(a.lockInEndDate)}` : ""].filter(Boolean).join(" · ") || "–")}
        {row("Notice period", a.noticePeriodMonths ? `${a.noticePeriodMonths} months` : "–")}
        {row("Rent", `${money(a.baseRent)} / month${a.rentDueDay ? `, due on the ${a.rentDueDay}` : ""}`)}
        {row("Maintenance", a.maintenance?.method === "PER_SQFT" ? `${money(a.maintenance.rate)}/sq ft × ${a.maintenance.area} sq ft = ${money(a.maintenance.amount)} / month` : `${titleCase(a.maintenance?.method)}${a.maintenance?.amount ? ` ${money(a.maintenance.amount)}` : ""}${a.maintenance?.passThroughAllowed ? " · pass-through allowed" : ""}`)}
        {row("GST", a.gstApplicable === false ? "Not applicable" : a.gstPercent != null ? `${a.gstPercent}%` : a.gstApplicable ? "Applicable · rate not set" : "Not set")}
        {row("TDS", a.tdsPercent != null ? `${a.tdsPercent}% · ${money((Number(a.baseRent) || 0) * a.tdsPercent / 100)} on ${money(a.baseRent)} → net ${money((Number(a.baseRent) || 0) * (1 - a.tdsPercent / 100))}` : "None")}
        {a.escalationRule?.percent ? row("Escalation", `${a.escalationRule.percent}% every ${tenureLabel(a.escalationRule.everyMonths)} from ${fmtDate(a.escalationRule.firstEffectiveDate)}`) : null}
        {a.notice?.status ? row("Notice", `${titleCase(a.notice.status)} · from ${fmtDate(a.notice.activationDate)} · vacating ${fmtDate(a.notice.expectedVacatingDate)}`) : null}
        {row("Deposit", money(a.depositRequired))}
        {a.noticeReceivedDate ? row("Notice received", `${fmtDate(a.noticeReceivedDate)} · ends ${fmtDate(a.noticeExpiryDate)}`) : null}
        {a.vacatingDate ? row("Vacating", fmtDate(a.vacatingDate)) : null}
      </Panel>
      <div className="flex flex-col gap-4">
        <Panel title="Rent and escalations" icon={History}>
          <div className="py-1 text-[13px]">From {fmtDate(a.rentCommencementDate || a.commencementDate)}: <b>{money(a.baseRent)}</b></div>
          {escalations.map((e, i) => <div key={i} className="py-1 text-[13px]" style={{ borderTop: "1px solid var(--g-div)" }}>From {fmtDate(e.effectiveDate)}: {money(e.rentBefore)} → <b>{money(e.rentAfter)}</b> <span style={MUT}>({e.method === "PERCENT" ? `+${e.value}%` : e.method === "AMOUNT" ? `+${money(e.value)}` : "new rent"}{e.auto ? " · repeating rule" : ""})</span></div>)}
        </Panel>
        <Panel title="Amendments" icon={History}>
          {(a.amendments || []).length ? [...a.amendments].reverse().map((m, i) => <div key={i} className="py-1 text-[12.5px]" style={{ borderTop: i ? "1px solid var(--g-div)" : undefined }}><span style={MUT}>{fmtDate(m.at)} · {m.byName}</span> {m.note || "Changed"}: {(m.changes || []).join(", ")}</div>) : <div className="text-[13px]" style={FNT}>No amendment</div>}
        </Panel>
      </div>
    </div>
  );
};

const MoneyTab = ({ direction, obligations, transactions, canManage, canDownload, agreementId, setDialog, reload, setError }) => {
  const [show, setShow] = useState("open");
  // Open = unsettled and due within the next 45 days (or already late).
  const [horizon] = useState(() => Date.now() + 45 * 86400000);
  const isPay = direction === "PAYABLE";
  const rows = obligations.filter((o) => o.direction === direction).filter((o) => (show === "all" ? true : show === "open" ? o.balance > 0 && new Date(o.dueDate).getTime() <= horizon : o.balance <= 0));
  const txs = transactions.filter((t) => t.direction === direction);
  const recover = async (o) => {
    try { await recoverFromTenant(o._id); reload(); } catch (e) { setError(toErrorMessage(e)); }
  };
  return (
    <div className="flex flex-col gap-4">
      <Panel title={isPay ? "What we owe the landlord" : "What the tenant owes us"} icon={isPay ? Wallet : ReceiptText} action={(
        <span className="flex flex-wrap gap-1.5">
          <Select value={show} onChange={(e) => setShow(e.target.value)} options={[{ value: "open", label: "Open (due soon / late)" }, { value: "settled", label: "Settled" }, { value: "all", label: "Everything" }]} />
          <Btn onClick={() => setDialog({ kind: "charge", direction, agreementId })}><Plus size={14} /> Charge</Btn>
          <Btn tone="primary" onClick={() => setDialog({ kind: "payment", direction })}>{isPay ? "Record payment" : "Record receipt"}</Btn>
        </span>
      )}>
        <Table rows={rows} empty="Nothing here" columns={[
          { key: "i", label: "Item", render: (o) => <span><b>{o.label || titleCase(o.chargeType)}</b>{o.billReference ? <div className="text-[11.5px]" style={FNT}>Bill {o.billReference}</div> : null}</span> },
          { key: "d", label: "Due", render: (o) => fmtDate(o.dueDate) },
          { key: "a", label: "Amount", right: true, render: (o) => <span>{money(o.totalDue)}{o.taxAmount ? <div className="text-[11px]" style={FNT}>incl. GST {money(o.taxAmount)}</div> : null}</span> },
          { key: "s", label: "Settled", right: true, render: (o) => <span>{money(o.paidCash)}{o.paidTds ? <div className="text-[11px]" style={FNT}>+ TDS {money(o.paidTds)}</div> : null}{o.tdsDifference ? <div className="text-[11px]" style={{ color: "var(--g-warn)" }}>TDS diff {money(o.tdsDifference)}</div> : null}</span> },
          { key: "b", label: "Balance", right: true, render: (o) => <b>{money(o.balance)}</b> },
          { key: "st", label: "Status", render: (o) => <span className="inline-flex flex-wrap gap-1"><Tag tone={OB_TONE[o.status]}>{titleCase(o.status)}{o.daysOverdue ? ` · ${o.daysOverdue}d` : ""}</Tag>{o.latestPromise ? <Tag tone="vio">Promised {fmtDate(o.latestPromise.promisedDate)}</Tag> : null}</span> },
          { key: "x", label: "", render: (o) => (
            <span className="inline-flex flex-wrap justify-end gap-1">
              {o.balance > 0 && !isPay ? <Btn onClick={() => setDialog({ kind: "action", action: "promise", obligation: o })}>Promise</Btn> : null}
              {o.balance > 0 ? <Btn onClick={() => setDialog({ kind: "action", action: "followup", obligation: o })}>Follow-up</Btn> : null}
              <Btn onClick={() => setDialog({ kind: "action", action: "dispute", obligation: o })}>{o.disputed ? "Undispute" : "Dispute"}</Btn>
              {canManage && o.balance > 0 ? <Btn onClick={() => setDialog({ kind: "action", action: "adjust", obligation: o })}>Adjust</Btn> : null}
              {isPay && !o.generated ? <Btn onClick={() => recover(o)} title="Bill this to the tenant if their agreement allows it">Recover from tenant</Btn> : null}
            </span>
          ) },
        ]} />
      </Panel>
      <Panel title={isPay ? "Payments made" : "Money received"} icon={History}>
        <Table rows={txs} empty="No payment yet" columns={[
          { key: "d", label: "Date", render: (t) => fmtDate(t.date) },
          { key: "a", label: "Cash", right: true, render: (t) => money(t.amount) },
          { key: "t", label: "TDS", right: true, render: (t) => money(t.tdsAmount) },
          { key: "m", label: "Mode / ref", render: (t) => <span style={MUT}>{[titleCase(t.mode), t.reference, t.bankReference].filter(Boolean).join(" · ")}</span> },
          { key: "n", label: "Items", render: (t) => `${t.allocations.length}` },
          { key: "f", label: "Receipt / proof", render: (t) => <Attachments files={t.attachments} canDownload={canDownload} target="transaction" id={t._id} onChanged={reload} onError={setError} /> },
          { key: "u", label: "Unallocated", right: true, render: (t) => (t.unallocatedCash || t.unallocatedTds ? <span className="inline-flex items-center gap-1.5">{money(t.unallocatedCash)}<Btn onClick={() => setDialog({ kind: "payment", direction, transaction: t })}>Allocate</Btn></span> : "–") },
        ]} />
      </Panel>
    </div>
  );
};

const DocumentsTab = ({ tenant, officeId, agreementId, checklist, documents, canManage, canDownload, reload, setError }) => {
  const fileRef = useRef(null);
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState("");
  if (!tenant || !checklist) return <Panel title="Tenant documents" icon={FileText}><p className="text-[13px]" style={MUT}>Add the tenant first; their checklist follows their entity type.</p></Panel>;
  const keyOf = (r) => `${r.key}:${r.signatoryId || ""}`;
  const pick = (r) => { setTarget(r); fileRef.current?.click(); };
  const onFile = async (e) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file || !target) return;
    setBusy(keyOf(target));
    try {
      const up = await uploadFile(file, "enterprise-documents");
      await uploadEnterpriseDocument({ tenantId: tenant._id, officeId, agreementId: target.scope === "AGREEMENT" ? agreementId : null, signatoryId: target.signatoryId, scope: target.scope, checklistKey: target.key, label: target.label, url: up.url, name: file.name });
      reload();
    } catch (err) { setError(toErrorMessage(err, "Upload failed")); }
    finally { setBusy(""); }
  };
  const review = async (r, status) => {
    const notes = status === "REJECTED" || status === "NOT_APPLICABLE" ? window.prompt(status === "REJECTED" ? "Why is it rejected?" : "Why is it not applicable?", "") : "";
    if (notes === null) return;
    try {
      await reviewEnterpriseDocument(r.document?._id, { status, notes, row: { tenantId: tenant._id, officeId, scope: r.scope, checklistKey: r.key, signatoryId: r.signatoryId, agreementId: r.scope === "AGREEMENT" ? agreementId : null, label: r.label } });
      reload();
    } catch (err) { setError(toErrorMessage(err)); }
  };
  return (
    <Panel title={`Checklist · ${titleCase(tenant.entityType)} · ${checklist.verified}/${checklist.required} verified`} icon={FileText}>
      <input ref={fileRef} type="file" className="hidden" onChange={onFile} accept="image/*,application/pdf" />
      <p className="mb-2 text-[12.5px]" style={FNT}>Files are kept in a protected folder: only the Admin or a user allowed to download client documents can open them, and each download is logged. An upload is not proof; a manager marks it verified.</p>
      {checklist.sourceNeedsConfirmation ? <p className="mb-2 rounded-xl px-3 py-2 text-[12.5px]" style={{ color: "var(--g-warn)", background: "var(--g-warn-bg, #fff7ed)" }}>This checklist is based on existing onboarding records. Confirm the current company approved version in Enterprise → Document checklists.</p> : null}
      {checklist.rows.length ? checklist.rows.map((r) => {
        const doc = r.document;
        const status = doc?.status || "PENDING";
        const latest = doc?.versions?.[doc.versions.length - 1];
        return (
          <div key={keyOf(r)} className="flex flex-wrap items-center gap-2 py-2 text-[13px]" style={{ borderTop: "1px solid var(--g-div)" }}>
            <div className="min-w-[200px] flex-1">
              <b>{r.label}</b>{r.required ? null : <span style={FNT}> (optional)</span>}
              <div className="text-[12px]" style={MUT}>{r.scope === "SIGNATORY" ? `Signing authority: ${r.signatoryName}` : r.scope === "AGREEMENT" ? "Agreement" : "Entity"}{r.hint ? ` · ${r.hint}` : ""}{doc?.notes ? ` · ${doc.notes}` : ""}</div>
            </div>
            <Tag tone={DOC_TONE[status]}>{titleCase(status)}</Tag>
            {latest ? (canDownload ? <a href={latest.url} target="_blank" rel="noreferrer" className="text-[12.5px] font-semibold" style={{ color: "var(--g-b)" }}>Open v{doc.versions.length}</a> : <span className="text-[12px]" style={FNT}>v{doc.versions.length} · restricted</span>) : null}
            {r.needsSignatory ? <span className="text-[12px]" style={{ color: "var(--g-warn)" }}>Add a signing authority to the tenant first</span> : (
              <span className="inline-flex flex-wrap gap-1">
                <Btn disabled={busy === keyOf(r)} onClick={() => pick(r)}><Upload size={13} /> {latest ? "New version" : "Upload"}</Btn>
                {canManage && latest && status !== "VERIFIED" ? <Btn onClick={() => review(r, "VERIFIED")}>Verify</Btn> : null}
                {canManage && latest && status === "UPLOADED" ? <Btn onClick={() => review(r, "UNDER_REVIEW")}>Reviewing</Btn> : null}
                {canManage && latest && status !== "REJECTED" ? <Btn onClick={() => review(r, "REJECTED")}>Reject</Btn> : null}
                {canManage && status !== "NOT_APPLICABLE" && !latest ? <Btn onClick={() => review(r, "NOT_APPLICABLE")}>N/A</Btn> : null}
              </span>
            )}
          </div>
        );
      }) : <p className="text-[13px]" style={FNT}>No checklist for this entity type yet. The Admin can set one under Document checklists.</p>}
      {(documents || []).filter((x) => !x.checklistKey).length ? <div className="mt-3 text-[12.5px]" style={MUT}>{documents.filter((x) => !x.checklistKey).length} other document(s) on file</div> : null}
    </Panel>
  );
};

/*
 * Office and agreement papers (2.2 "Documents and audit"): lease deed,
 * amendments, bills, receipts, approvals, handover notes. Replacing a file
 * adds a version; Admin / Manager can verify or reject.
 */
const docType = (c) => (c === "NOC" ? "NOC" : titleCase(c));
const DOC_STATUS_TONE = { UPLOADED: "info", UNDER_REVIEW: "warn", VERIFIED: "ok", REJECTED: "bad", PENDING: "mute", NOT_APPLICABLE: "mute" };
const OfficeDocuments = ({ officeId, ownerAgreement, tenantAgreement, documents = [], canManage, canDownload, reload, setError }) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState({ label: "", category: "LEASE_DEED", link: ownerAgreement ? "OWNER" : "OFFICE" });
  const rows = documents.filter((x) => !x.tenantId);
  const agreementLabel = (x) => (x.agreementId && String(x.agreementId) === String(ownerAgreement?._id) ? "Owner lease" : x.agreementId && String(x.agreementId) === String(tenantAgreement?._id) ? "Tenant agreement" : x.agreementId ? "Earlier agreement" : "Office");
  const upload = async (file) => {
    if (!form.label.trim()) { setError("Name the document first (e.g. Lease deed, Electricity bill Oct)"); return; }
    const agreementId = form.link === "OWNER" ? ownerAgreement?._id : form.link === "TENANT" ? tenantAgreement?._id : null;
    await uploadEnterpriseDocument({ officeId, agreementId, scope: agreementId ? "AGREEMENT" : "OFFICE", label: form.label, category: form.category, url: file.url, name: file.name });
    setForm((f) => ({ ...f, label: "" }));
    reload();
  };
  const review = async (x, status) => {
    const notes = status === "REJECTED" ? window.prompt("Why is it rejected?", "") : "";
    if (notes === null) return;
    try { await reviewEnterpriseDocument(x._id, { status, notes }); reload(); } catch (e) { setError(toErrorMessage(e)); }
  };
  return (
    <Panel title={`Office and lease documents · ${rows.length}`} icon={FileText}>
      <div className="mb-3 grid grid-cols-1 items-end gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
        <Input label="Document" placeholder="e.g. Registered lease deed, CAM bill Oct" value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} />
        <Select label="Type" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} options={options(meta?.documentCategories || ["LEASE_DEED", "BILL", "RECEIPT", "APPROVAL", "OTHER"], docType)} />
        <Select label="Belongs to" value={form.link} onChange={(e) => setForm((f) => ({ ...f, link: e.target.value }))} options={[{ value: "OFFICE", label: "Office" }, ...(ownerAgreement ? [{ value: "OWNER", label: "Owner lease" }] : []), ...(tenantAgreement ? [{ value: "TENANT", label: "Tenant agreement" }] : [])]} />
        <FilePickButton label="Upload" onError={setError} onUploaded={upload} disabled={!form.label.trim()} />
      </div>
      {rows.length ? rows.map((x) => {
        const latest = x.versions?.[x.versions.length - 1];
        return (
          <div key={x._id} className="flex flex-wrap items-center gap-2 py-2 text-[13px]" style={{ borderTop: "1px solid var(--g-div)" }}>
            <div className="min-w-[200px] flex-1">
              <b>{x.label}</b>
              <div className="text-[12px]" style={MUT}>{[x.category ? docType(x.category) : "", agreementLabel(x), latest ? `v${x.versions.length} · ${fmtDate(latest.uploadedAt)} · ${latest.uploadedByName || ""}` : "", x.notes].filter(Boolean).join(" · ")}</div>
            </div>
            <Tag tone={DOC_STATUS_TONE[x.status] || "mute"}>{titleCase(x.status)}</Tag>
            {latest ? (canDownload ? <a href={latest.url} target="_blank" rel="noreferrer" className="text-[12.5px] font-semibold" style={{ color: "var(--g-b)" }}>Open</a> : <span className="text-[12px]" style={FNT}>restricted</span>) : null}
            <FilePickButton label="New version" onError={setError} onUploaded={async (file) => { await uploadEnterpriseDocument({ documentId: x._id, officeId, scope: x.scope, url: file.url, name: file.name }); reload(); }} />
            {canManage && x.status !== "VERIFIED" ? <Btn onClick={() => review(x, "VERIFIED")}>Verify</Btn> : null}
            {canManage && x.status !== "REJECTED" ? <Btn onClick={() => review(x, "REJECTED")}>Reject</Btn> : null}
          </div>
        );
      }) : <div className="text-[13px]" style={FNT}>No office or lease document yet</div>}
    </Panel>
  );
};

/* Every tenant period of this office, newest first; ending one never touches the others (12.2). */
const OCC_TONE = { ACTIVE: "ok", NOTICE: "warn", PREVIOUS: "mute", UPCOMING: "info", DRAFT: "mute" };
const OCC_LABEL = { ACTIVE: "Active tenant", NOTICE: "On notice", PREVIOUS: "Previous tenant", UPCOMING: "Upcoming", DRAFT: "Draft" };
export const OccupancyHistory = ({ rows = [], showOffice = false }) => (
  <Panel title={`Occupancy history · ${rows.length}`} icon={History}>
    <Table rows={rows} rowKey={(r) => r.agreementId} empty="No tenant yet" columns={[
      ...(showOffice ? [{ key: "office", label: "Office", render: (r) => <Link to={`/enterprise/offices/${r.officeId}`} style={{ color: "var(--g-b)" }}>{r.officeName}</Link> }] : []),
      { key: "t", label: "Tenant", render: (r) => <span>{r.tenantId ? <Link to={`/enterprise/tenants/${r.tenantId}`} className="font-semibold" style={{ color: "var(--g-b)" }}>{r.tenantName}</Link> : <b>{r.tenantName}</b>}<div className="text-[11.5px]" style={FNT}>{[r.agreementCode, r.contacts?.[0] && `${r.contacts[0].name}${r.contacts[0].phone ? ` · ${r.contacts[0].phone}` : ""}`].filter(Boolean).join(" · ")}</div></span> },
      { key: "p", label: "Occupancy period", render: (r) => <span>{fmtDate(r.from)} – {r.to ? fmtDate(r.to) : "Present"}{!r.to && r.expectedEnd ? <div className="text-[11.5px]" style={FNT}>ends {fmtDate(r.expectedEnd)}</div> : null}</span> },
      { key: "s", label: "Status", render: (r) => <Tag tone={OCC_TONE[r.status] || "mute"}>{OCC_LABEL[r.status] || titleCase(r.status)}</Tag> },
      { key: "rent", label: "Rent / month", right: true, render: (r) => money(r.rent) },
      { key: "b", label: "Billed / received", right: true, render: (r) => <span>{money(r.billed)}<div className="text-[11px]" style={FNT}>received {money(r.received)}{r.tdsByTenant ? ` + TDS ${money(r.tdsByTenant)}` : ""}</div></span> },
      { key: "d", label: "Deposit", right: true, render: (r) => <span>{money(r.deposit?.collected)}<div className="text-[11px]" style={FNT}>held {money(r.deposit?.held)}</div></span> },
      { key: "n", label: "Notice / exit", render: (r) => <span className="text-[12px]" style={MUT}>{r.notice ? `Notice ${fmtDate(r.notice.activationDate)} → ${fmtDate(r.notice.expectedVacatingDate)}` : ""}{r.endReason ? `${r.notice ? " · " : ""}${r.endReason}` : ""}{!r.notice && !r.endReason ? "–" : ""}</span> },
      { key: "ren", label: "Renewal", render: (r) => <span className="text-[12px]" style={MUT}>{[r.renewalOf && `renews ${r.renewalOf}`, r.renewedBy && `renewed by ${r.renewedBy}`].filter(Boolean).join(" · ") || "–"}</span> },
      { key: "docs", label: "Docs · tax", right: true, render: (r) => <span>{r.documents}<div className="text-[11px]" style={FNT}>{r.taxRecords || 0} TDS/GST{r.noticeDocument ? " · notice letter" : ""}</div></span> },
    ]} />
    <p className="mt-2 text-[12px]" style={FNT}>Each tenant period is its own record: agreements, documents, rent, deposits, TDS / GST and notice. Nothing is overwritten when a tenant changes — open a tenant's name for their full record.</p>
  </Panel>
);

/* Electricity (5.1-5.3), registration / agreement expenses (4.5) and TDS / GST (6.2, 7) of one office. */
const TAX_TONE = { PENDING: "warn", DEPOSITED: "info", CERTIFICATE_RECEIVED: "info", VERIFIED: "ok", MISMATCH: "bad", FILED: "ok" };
const CostsTab = ({ office, ledger, taxSummary, tdsQuarters = [], gstMonths = [], canManage, canDownload, setDialog, reload, setError }) => {
  const meta = useEnterpriseMeta();
  const [portalBill, setPortalBill] = useState(null);
  const bills = ledger.filter((l) => l.kind === "ELECTRICITY").sort((a, b) => new Date(b.billingMonth) - new Date(a.billingMonth));
  const regs = ledger.filter((l) => l.kind === "AGREEMENT_EXPENSE");
  const taxes = ledger.filter((l) => l.kind === "TAX");
  const total = (rows) => rows.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const patch = async (row, body) => { try { await updateLedgerEntry(row._id, body); reload(); } catch (e) { setError(toErrorMessage(e)); } };
  const e = office.electricity || {};
  return (
    <div className="flex flex-col gap-4">
      {portalBill ? <PortalCheckDialog bill={portalBill} office={office} onClose={() => setPortalBill(null)} onSaved={reload} /> : null}
      <Panel title="Electricity" icon={Zap} action={<Btn tone="primary" onClick={() => setDialog({ kind: "ledger", ledgerKind: "ELECTRICITY", defaults: { provider: e.provider || "" } })}><Plus size={14} /> Bill</Btn>}>
        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Connection" value={office.electricityConnection === "YES" ? "Available" : office.electricityConnection === "NO" ? "Paid for" : "Not recorded"} note={office.electricityConnection === "NO" ? `Expense ${money(office.electricityConnectionCost)} (in setup investment)` : undefined} />
          <Stat label="We pay while vacant" value={e.applicable ? "Yes" : "No"} note={e.applicable ? `${e.billingType === "METER" ? "Meter-based" : e.billingType === "FIXED" ? "Fixed" : ""} · about ${money(e.monthlyAmount)} / month` : "Edit office to change"} />
          <Stat label="Provider · IVRS" value={e.provider || "–"} note={[e.consumerNumber ? `IVRS ${e.consumerNumber}` : "", e.portalUrl ? "portal link saved" : ""].filter(Boolean).join(" · ") || undefined} />
          <Stat label="Bills outstanding" value={money(bills.reduce((a, b) => a + Math.max(0, (b.amount || 0) - (b.amountPaid || 0)), 0))} tone="warn" note={`${bills.length} bill(s) · ${money(total(bills))} total`} />
        </div>
        <Table rows={bills} empty="No electricity bill recorded" columns={[
          { key: "m", label: "Month", render: (b) => (b.billingMonth ? new Date(b.billingMonth).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }) : "–") },
          { key: "a", label: "Bill (building)", right: true, render: (b) => money(b.amount) },
          { key: "pa", label: "Portal (IVRS)", right: true, render: (b) => (b.portalAmount == null ? <Btn onClick={() => setPortalBill(b)}>Check</Btn> : <button type="button" className="text-right" onClick={() => setPortalBill(b)} title="Open the IVRS check">
            {money(b.portalAmount)}{Math.abs((b.amount || 0) - b.portalAmount) > 0.5 ? <div className="text-[11px]" style={{ color: "var(--g-warn)" }}>diff {money((b.amount || 0) - b.portalAmount)}</div> : <div className="text-[11px]" style={{ color: "var(--g-ok, green)" }}>matches</div>}
            <div className="text-[11px]" style={FNT}>{[b.portalBillingPeriod, b.portalOutstanding != null ? `due ${money(b.portalOutstanding)}` : "", b.portalDueDate ? `by ${fmtDate(b.portalDueDate)}` : "", b.portalConsumerName].filter(Boolean).join(" · ")}</div>
            {b.portalCheckedByName ? <div className="text-[10.5px]" style={FNT}>checked by {b.portalCheckedByName} {fmtDate(b.portalCheckedAt)}</div> : null}
          </button>) },
          { key: "d", label: "Due", render: (b) => fmtDate(b.dueDate) },
          { key: "s", label: "Status", render: (b) => <Tag tone={b.paymentStatus === "PAID" ? "ok" : b.paymentStatus === "PARTIALLY_PAID" ? "info" : "warn"}>{titleCase(b.paymentStatus)}</Tag> },
          { key: "pd", label: "Paid on", render: (b) => fmtDate(b.paymentDate) },
          { key: "f", label: "Bill / receipt", render: (b) => <Attachments files={b.attachments} canDownload={canDownload} target="ledger" id={b._id} onChanged={reload} onError={setError} /> },
          { key: "x", label: "", render: (b) => (b.paymentStatus !== "PAID" ? <Btn onClick={() => { const v = window.prompt("Total paid so far (₹)", b.amount); if (v !== null) patch(b, { amountPaid: Number(v), paymentDate: new Date().toISOString().slice(0, 10) }); }}>Mark paid</Btn> : null) },
        ]} />
        <p className="mt-2 text-[12px]" style={FNT}>Electricity counts in the vacancy holding cost until the tenant takes possession. Tracked only while the office is empty: it stops on the tenant's electricity hand-over date (set on the tenant agreement; otherwise possession, else commencement). IVRS check: press Check, open the board's bill page, and type the last bill, outstanding, billing period, due date and consumer name it shows; any difference from the building's bill is flagged. The board offers no public API - see docs/IVRS_ELECTRICITY_FEASIBILITY.md.</p>
      </Panel>

      <Panel title="Registration and agreement expenses" icon={Scale} action={<Btn tone="primary" onClick={() => setDialog({ kind: "ledger", ledgerKind: "AGREEMENT_EXPENSE", defaults: { side: "OWNER" } })}><Plus size={14} /> Expense</Btn>}>
        <div className="mb-3 grid grid-cols-3 gap-2">
          <Stat label="Landlord agreement" value={money(total(regs.filter((r) => r.side === "OWNER")))} />
          <Stat label="Tenant agreement" value={money(total(regs.filter((r) => r.side === "TENANT")))} />
          <Stat label="Office total" value={money(total(regs))} tone="a" />
        </div>
        <Table rows={regs} empty="No registration or stamp duty recorded" columns={[
          { key: "d", label: "Date", render: (r) => fmtDate(r.date) },
          { key: "s", label: "Agreement", render: (r) => (r.side === "OWNER" ? "Landlord" : "Tenant") },
          { key: "t", label: "Expense", render: (r) => ({ REGISTRATION: "Registration", STAMP_DUTY: "Stamp duty", LEGAL_FEES: "Legal fees" }[r.expenseType] || titleCase(r.expenseType)) },
          { key: "a", label: "Amount", right: true, render: (r) => money(r.amount) },
          { key: "st", label: "Status", render: (r) => <Tag tone={r.paymentStatus === "PAID" ? "ok" : "warn"}>{titleCase(r.paymentStatus)}</Tag> },
          { key: "pd", label: "Paid on", render: (r) => fmtDate(r.paymentDate) },
          { key: "f", label: "Receipt", render: (r) => <Attachments files={r.attachments} canDownload={canDownload} target="ledger" id={r._id} onChanged={reload} onError={setError} /> },
          { key: "x", label: "", render: (r) => (r.paymentStatus !== "PAID" ? <Btn onClick={() => { const v = window.prompt(`Total paid so far (₹) - outstanding ${money((r.amount || 0) - (r.amountPaid || 0))}`, r.amount); if (v === null) return; const d = window.prompt("Payment date (YYYY-MM-DD)", new Date().toISOString().slice(0, 10)); if (d === null) return; patch(r, { amountPaid: Number(v), paymentDate: d }); }}>Mark paid</Btn> : null) },
        ]} />
        {regs.some((r) => r.paymentStatus !== "PAID") ? <p className="mt-2 text-[12px]" style={{ color: "var(--g-warn)" }}>Unpaid: {money(regs.reduce((a, r) => a + Math.max(0, (r.amount || 0) - (r.amountPaid || 0)), 0))}</p> : null}
      </Panel>

      <Panel title="TDS and GST" icon={ReceiptText} action={<Btn tone="primary" onClick={() => setDialog({ kind: "ledger", ledgerKind: "TAX", defaults: { side: "TENANT" } })}><Plus size={14} /> Record</Btn>}>
        <Table rows={taxSummary} rowKey={(r) => `${r.side}-${r.financialYear}`} empty="No rent billed yet" columns={[
          { key: "fy", label: "FY", render: (r) => r.financialYear },
          { key: "side", label: "Side", render: (r) => (r.side === "TENANT" ? "Tenant pays us" : "We pay landlord") },
          { key: "g", label: "Gross rent & charges", right: true, render: (r) => money(r.gross) },
          { key: "gst", label: "GST", right: true, render: (r) => money(r.gst) },
          { key: "tds", label: "TDS expected / recorded", right: true, render: (r) => <span>{money(r.tdsExpected)}<div className="text-[11px]" style={FNT}>recorded {money(r.tdsRecorded)}</div></span> },
          { key: "net", label: "Net cash", right: true, render: (r) => <b>{money(r.net)}</b> },
          { key: "rec", label: "Records", right: true, render: (r) => <span>{r.records}{r.pendingRecords ? <div className="text-[11px]" style={{ color: "var(--g-warn)" }}>{r.pendingRecords} pending</div> : null}</span> },
        ]} />
        <div className="mt-3 mb-1 text-[12.5px] font-semibold">TDS by quarter · tenant deducts from our rent</div>
        <TdsQuarterTable rows={tdsQuarters} side="TENANT" />
        <div className="mt-3 mb-1 text-[12.5px] font-semibold">TDS by quarter · we deduct from the landlord's rent</div>
        <TdsQuarterTable rows={tdsQuarters} side="OWNER" />
        <p className="mt-1 text-[11.5px]" style={FNT}>Record the Form 16A / challan with + Record (Tax: TDS, the side, the FY and the quarter — or the month, for the challan of TDS we deduct from the landlord); its status then shows here.</p>
        <div className="mt-3 mb-1 text-[12.5px] font-semibold">GST by month · collected from tenant</div>
        <GstMonthTable rows={gstMonths} side="TENANT" />
        <div className="mt-3 mb-1 text-[12.5px] font-semibold">GST by month · paid to landlord</div>
        <GstMonthTable rows={gstMonths} side="OWNER" />
        <p className="mt-1 text-[11.5px]" style={FNT}>GST is a tax liability / input credit, not income or cost — it is kept out of revenue, expenses and contribution. Rates come from each agreement, as confirmed by the accountant.</p>
        <div className="mt-3"><Table rows={taxes} empty="No TDS certificate, challan or GST record yet" columns={[
          { key: "t", label: "Record", render: (r) => <span><b>{r.taxType}</b> · {r.side === "OWNER" ? "landlord side" : "tenant side"}<div className="text-[11px]" style={FNT}>{[r.financialYear, r.period, r.reference].filter(Boolean).join(" · ")}</div></span> },
          { key: "b", label: "Taxable", right: true, render: (r) => money(r.baseAmount) },
          { key: "a", label: "Amount", right: true, render: (r) => <span>{money(r.amount)}{r.rate != null ? <div className="text-[11px]" style={FNT}>{r.rate}%</div> : null}</span> },
          { key: "s", label: "Status", render: (r) => <Select value={r.taxStatus} onChange={(ev) => patch(r, { taxStatus: ev.target.value })} options={(meta?.taxStatuses || [r.taxStatus]).filter((x) => canManage || x !== "VERIFIED" || r.taxStatus === "VERIFIED").map((x) => ({ value: x, label: titleCase(x) }))} /> },
          { key: "f", label: "Challan / certificate", render: (r) => <Attachments files={r.attachments} canDownload={canDownload} target="ledger" id={r._id} onChanged={reload} onError={setError} /> },
        ]} /></div>
        <p className="mt-2 text-[12px]" style={FNT}>Rates come from each agreement as the accountant confirms them - none are assumed. TDS and GST are shown apart from rent and are never counted as income or cost.</p>
      </Panel>
    </div>
  );
};

/*
 * Office-wise financial statement (10.4) for a month, quarter, financial year
 * or custom range. Revenue and operating expenses make contribution; taxes,
 * deposits and investment are on their own lines.
 */
export const PeriodPicker = ({ value, onChange }) => (
  <div className="flex flex-wrap items-end gap-2">
    <div className="min-w-[170px]"><Select label="Period" value={value.period} onChange={(e) => onChange({ ...value, period: e.target.value })} options={[{ value: "MONTH", label: "Month" }, { value: "LAST_MONTH", label: "Last month" }, { value: "QUARTER", label: "Quarter" }, { value: "FY", label: "Financial year" }, { value: "CUSTOM", label: "Custom dates" }, { value: "ALL", label: "All time" }]} /></div>
    {value.period === "MONTH" ? <Input type="month" label="Month" value={value.month || new Date().toISOString().slice(0, 7)} onChange={(e) => onChange({ ...value, month: e.target.value })} /> : null}
    {value.period === "QUARTER" ? <>
      <div className="min-w-[130px]"><Select label="Financial year" value={value.financialYear || currentFinancialYear()} onChange={(e) => onChange({ ...value, financialYear: e.target.value, quarter: value.quarter || "Q1" })} options={financialYears().map((y) => ({ value: y, label: `FY ${y}` }))} /></div>
      <div className="min-w-[140px]"><Select label="Quarter" value={value.quarter || ""} onChange={(e) => onChange({ ...value, quarter: e.target.value })} options={[{ value: "", label: "Current quarter" }, { value: "Q1", label: "Q1 (Apr–Jun)" }, { value: "Q2", label: "Q2 (Jul–Sep)" }, { value: "Q3", label: "Q3 (Oct–Dec)" }, { value: "Q4", label: "Q4 (Jan–Mar)" }]} /></div>
    </> : null}
    {value.period === "FY" ? <div className="min-w-[130px]"><Select label="Financial year" value={value.financialYear} onChange={(e) => onChange({ ...value, financialYear: e.target.value })} options={financialYears().map((y) => ({ value: y, label: `FY ${y}` }))} /></div> : null}
    {value.period === "CUSTOM" ? <><Input type="date" label="From" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} /><Input type="date" label="To" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} /></> : null}
  </div>
);
const L = ({ label, value, strong, tone }) => <div className="flex justify-between gap-3 py-1 text-[13px]" style={{ borderTop: "1px solid var(--g-div)" }}><span style={strong ? undefined : MUT}>{label}</span><span className={`text-right tabular-nums ${strong ? "font-semibold" : ""}`} style={tone ? { color: tone } : undefined}>{money(value)}</span></div>;
export const StatementView = ({ st }) => {
  if (!st) return null;
  const neg = (v) => (v < 0 ? "var(--g-bad, #dc2626)" : undefined);
  return <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
    <Panel title="Operating" icon={BarChart3}>
      <L label="Rent from tenants" value={st.revenue?.rent} /><L label="Maintenance from tenants" value={st.revenue?.maintenance} /><L label="Other charges to tenants" value={st.revenue?.other} /><L label="Revenue" value={st.revenue?.total} strong />
      <L label="Rent to landlords" value={st.expenses?.rent} /><L label="Building maintenance" value={st.expenses?.maintenance} /><L label="Electricity bills" value={st.expenses?.electricity} /><L label="Other landlord charges" value={st.expenses?.otherCharges} /><L label="Other recurring (estimate)" value={st.expenses?.otherRecurring} /><L label="Operating expenses" value={st.expenses?.total} strong />
      <L label="Operating contribution" value={st.contribution} strong tone={neg(st.contribution)} />
      <div className="pt-1 text-[12px]" style={FNT}>Of which vacancy cost: {money(st.vacancy?.cost)} over {st.vacancy?.days || 0} vacant day(s)</div>
    </Panel>
    <Panel title="Investment and profit / loss" icon={Hammer}>
      <L label="Fit-out" value={st.investment?.fitOut} /><L label="Electricity connection" value={st.investment?.electricityConnection} /><L label="Total investment" value={st.investment?.total} strong />
      <L label="Registration - landlord agreement" value={st.registration?.owner} /><L label="Registration - tenant agreement" value={st.registration?.tenant} /><L label="Registration & stamp duty" value={st.registration?.total} strong />
      <L label="Profit / loss (contribution − registration − investment)" value={st.profitLoss} strong tone={neg(st.profitLoss)} />
    </Panel>
    <Panel title="Cash, tax and deposits" icon={Wallet}>
      <L label="Cash received" value={st.cash?.received} /><L label="Cash paid to landlords" value={st.cash?.paid} /><L label="Electricity paid" value={st.cash?.electricityPaid} />
      <L label="GST collected (tenants)" value={st.tax?.gstCollected} /><L label="GST paid (landlords)" value={st.tax?.gstPaid} />
      <L label="TDS deducted by tenants" value={st.tax?.tdsByTenantsExpected} /><L label="TDS we deduct from landlords" value={st.tax?.tdsWeDeductExpected} />
      <L label="Net GST payable (collected − paid)" value={(st.tax?.gstCollected || 0) - (st.tax?.gstPaid || 0)} strong />
      <L label="Deposits paid to landlords" value={st.deposits?.paidToLandlord} /><L label="Deposits refunded by landlords" value={st.deposits?.refundedByLandlord} />
      <L label="Deposits collected from tenants" value={st.deposits?.collectedFromTenant} /><L label="Deposits refunded to tenants" value={st.deposits?.refundedToTenant} />
      <div className="pt-1 text-[12px]" style={FNT}>Taxes and deposits are not revenue or profit.</div>
    </Panel>
  </div>;
};
const StatementTab = ({ officeId }) => {
  const [p, setP] = useState({ period: "FY", financialYear: currentFinancialYear(), from: "", to: "" });
  const { data, error } = useLoader(() => getEnterpriseReport({ officeId, ...periodParams(p) }), [officeId, p.period, p.financialYear, p.from, p.to]);
  const st = data?.statements?.[0];
  return <div className="flex flex-col gap-3">
    <PeriodPicker value={p} onChange={setP} />
    <ErrorLine message={error} />
    {st ? <><div className="text-[12.5px]" style={MUT}>{st.from ? `${fmtDate(st.from)} – ${fmtDate(st.to)}` : "All time"}</div><StatementView st={st} /></> : <div className="text-[13px]" style={FNT}>Loading…</div>}
  </div>;
};

/* Where each charge, deposit, cost and payment of this office stands in BillStack (TOOR's books). */
const KIND_LABEL = { TENANT_CHARGE: "Tenant charge", LANDLORD_CHARGE: "Landlord charge", DEPOSIT: "Deposit", OFFICE_COST: "Office cost", TENANT_PAYMENT: "Tenant payment", LANDLORD_PAYMENT: "Landlord payment" };
const BooksTab = ({ officeId, canManage }) => {
  const { data, error, setError, reload } = useLoader(() => getOfficeBooks(officeId), [officeId]);
  const [busy, setBusy] = useState(false);
  const sendNow = async () => {
    setBusy(true);
    try { await syncEnterpriseBooks(); reload(); } catch (e) { setError(toErrorMessage(e)); } finally { setBusy(false); }
  };
  if (!data) return <div className="text-[13px]" style={FNT}>{error || "Loading…"}</div>;
  if (!data.enabled) return <Panel title="In the books"><div className="text-[13px]" style={MUT}>BillStack is not linked to this CRM, so nothing is sent to the books.</div></Panel>;
  const tone = (r) => (r.changedAfterPosting ? "warn" : r.books.startsWith("Waiting") || r.books === "Queued" ? "mute" : r.sync === "FAILED" ? "bad" : r.books.startsWith("Skipped") ? "mute" : "ok");
  return <Panel title="In the books (BillStack)" icon={BookOpenCheck} action={canManage ? <Btn onClick={sendNow} disabled={busy}>{busy ? "Sending…" : "Send now"}</Btn> : null}>
    <ErrorLine message={error} />
    <div className="pb-2 text-[12.5px]" style={MUT}>Charges due within a week, deposits, costs and payments go to BillStack every 10 minutes. The accountant posts them there; the invoice or bill number shows here.</div>
    <Table rowKey={(r) => `${r.refType}:${r.refId}`} rows={data.rows} empty="Nothing sent yet" columns={[
      { key: "label", label: "Record", render: (r) => <span>{r.label}{r.cancelled ? <span style={FNT}> (cancelled)</span> : null}</span> },
      { key: "kind", label: "Type", render: (r) => KIND_LABEL[r.kind] || r.kind },
      { key: "amount", label: "Amount", right: true, render: (r) => money(r.amount) },
      { key: "books", label: "In the books", render: (r) => <span className="inline-flex flex-wrap items-center gap-1.5"><Tag tone={tone(r)}>{r.books}</Tag>{r.changedAfterPosting ? <Tag tone="warn">Changed after posting</Tag> : null}{r.sync === "FAILED" && r.lastError ? <span className="text-[12px]" style={FNT}>{r.lastError}</span> : null}</span> },
    ]} />
  </Panel>;
};

const OfficeEdit = ({ office, meta, onClose, onSaved }) => {
  const [form, setForm] = useState({ electricityConnection: office.electricityConnection || "", electricityConnectionCost: office.electricityConnectionCost ?? "", electricity: { ...(office.electricity || {}) }, otherMonthlyExpense: office.otherMonthlyExpense ?? "", otherMonthlyExpenseNote: office.otherMonthlyExpenseNote || "", statusDate: "", name: office.name, operationalStatus: office.operationalStatus, fitOutStatus: office.fitOutStatus, floor: office.floor, unit: office.unit, area: office.area ?? "", areaBasis: office.areaBasis, fitOutBudget: office.fitOutBudget ?? "", fitOutStartDate: isoDate(office.fitOutStartDate), fitOutExpectedEndDate: isoDate(office.fitOutExpectedEndDate), fitOutActualEndDate: isoDate(office.fitOutActualEndDate), ownerConsentRef: office.ownerConsentRef, address: office.address, notes: office.notes, assignedTo: office.assignedTo ? String(office.assignedTo._id || office.assignedTo) : "" });
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async () => {
    setError(""); setSaving(true);
    try { await updateOffice(office._id, { ...form, ...officeCostPayload(form), statusDate: form.statusDate || undefined, area: form.area === "" ? null : Number(form.area), fitOutBudget: form.fitOutBudget === "" ? null : Number(form.fitOutBudget) }); onSaved(); } catch (e) { setError(toErrorMessage(e, "Could not save")); }
    finally { setSaving(false); }
  };
  const steps = [{ key: "office", label: "Office", hint: "Building & unit" }, { key: "fitout", label: "Fit-out & costs", hint: "Budget, electricity" }, { key: "review", label: "Review", hint: "Check & save" }];
  const goToStep = (index) => { setError(""); setDir(index < step ? -1 : 1); setStep(index); };
  const next = () => {
    setError("");
    if (step === 0 && (!form.name.trim() || !form.address.trim())) return setError("Enter the building name and building address to continue.");
    if (step < steps.length - 1) goToStep(step + 1); else save();
  };
  return (
    <FormWizard icon={Building2} title="Edit office" steps={steps} step={step} dir={dir}
      stepState={(index) => index < step ? "done" : "todo"} canOpenStep={(index) => index < step}
      onStep={goToStep} onClose={onClose} onBack={() => goToStep(step - 1)} onNext={next}
      primaryLabel={step === 2 ? "Save changes" : `Next: ${steps[step + 1].label}`}
      primaryIcon={step === 2 ? "save" : "next"} busy={saving} error={error}>
      {step === 0 ? <>
        <WizardInput label="Building name" required value={form.name || ""} onChange={set("name")} hint={office.buildingId ? "Type another building's name to move this unit there. To rename the building itself, use Edit building on the Offices page." : undefined} />
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <WizardInput label="Building address" required wide value={form.address || ""} onChange={set("address")} hint={office.buildingId ? "The building's address: changing it updates every unit in this building" : undefined} />
          <WizardSelect label="Status" value={form.operationalStatus || ""} onChange={set("operationalStatus")} options={statusOptions(meta?.operationalStatuses || [])} />
          {form.operationalStatus !== office.operationalStatus ? <WizardInput label="Status changed on" type="date" value={form.statusDate} onChange={set("statusDate")} hint="Blank = today. Holding cost uses this date." /> : null}
          <StaffSelect wizard value={form.assignedTo} onChange={(value) => setForm((current) => ({ ...current, assignedTo: value }))} />
          <WizardInput label="Floor" value={form.floor || ""} onChange={set("floor")} />
          <WizardInput label="Unit / suite" value={form.unit || ""} onChange={set("unit")} placeholder="e.g. 607A" />
          <WizardInput label="Area" type="number" min="0" value={form.area} onChange={set("area")} />
          <WizardInput label="Area basis" value={form.areaBasis || ""} onChange={set("areaBasis")} />
        </div>
      </> : null}
      {step === 1 ? <>
        <FormGroup icon={Hammer} title="Fit-out details"><div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <WizardSelect label="Fit-out status" value={form.fitOutStatus || ""} onChange={set("fitOutStatus")} options={options(meta?.fitOutStatuses || [])} />
          <WizardInput label="Fit-out budget (₹)" type="number" min="0" value={form.fitOutBudget} onChange={set("fitOutBudget")} />
          <WizardInput label="Fit-out start" type="date" value={form.fitOutStartDate} onChange={set("fitOutStartDate")} />
          <WizardInput label="Expected completion" type="date" value={form.fitOutExpectedEndDate} onChange={set("fitOutExpectedEndDate")} />
          <WizardInput label="Actual completion" type="date" value={form.fitOutActualEndDate} onChange={set("fitOutActualEndDate")} />
          <WizardInput label="Owner consent / approval ref." value={form.ownerConsentRef || ""} onChange={set("ownerConsentRef")} />
          <WizardTextArea label="Notes" wide value={form.notes || ""} onChange={set("notes")} />
        </div></FormGroup>
        <FormGroup icon={Zap} title="Electricity and running costs"><OfficeCostFields wizard form={form} setForm={setForm} /></FormGroup>
      </> : null}
      {step === 2 ? <>
        <ReviewGroup title="Office details" onEdit={() => goToStep(0)} rows={[["Building", form.name], ["Building address", form.address], ["Status", statusLabel(form.operationalStatus)], ["Unit / floor", [form.unit, form.floor && `floor ${form.floor}`].filter(Boolean).join(" · ")], ["Area", form.area ? `${form.area} ${form.areaBasis || ""}` : ""], ["Electricity connection", form.electricityConnection === "NO" ? `No · ${money(form.electricityConnectionCost)}` : form.electricityConnection === "YES" ? "Yes" : ""], ["Other recurring", form.otherMonthlyExpense ? `${money(form.otherMonthlyExpense)} / month` : ""]]} />
        <ReviewGroup title="Fit-out" onEdit={() => goToStep(1)} rows={[["Status", titleCase(form.fitOutStatus)], ["Budget", form.fitOutBudget === "" ? "" : money(form.fitOutBudget)], ["Start", form.fitOutStartDate], ["Expected completion", form.fitOutExpectedEndDate], ["Actual completion", form.fitOutActualEndDate], ["Owner consent", form.ownerConsentRef]]} />
      </> : null}
    </FormWizard>
  );
};

export default EnterpriseOfficePage;
