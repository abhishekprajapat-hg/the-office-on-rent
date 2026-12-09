import React, { useEffect, useMemo, useState } from "react";
import { BellRing, Building2, FileText, KeyRound, LogOut, Plus, ShieldCheck, Trash2, UserRound, Users, Zap } from "lucide-react";
import { toErrorMessage } from "../../utils/errorMessage";
import {
  addAdjustment, addFollowUp, addLedgerEntry, addPromise, allocatePayment, createAgreement, createObligation, createOffice, createTenant, updateOffice, renewAgreement, updateOperator,
  listTenants, listEnterpriseOwners, createEnterpriseOwner, updateEnterpriseOwner, recordPayment, setDispute, updateAgreement, updateTenant,
  listEnterpriseBuildings, updateEnterpriseBuilding, updateLedgerEntry, addEnterpriseAttachment, getOwnerKyc, recordNotice, endOccupancy, uploadEnterpriseDocument, reviewEnterpriseDocument,
} from "../../services/enterpriseService";
import { addDaysIso, endAfterMonths, monthsFrom, noticeEndDate, splitMonths, tenureLabel } from "../../utils/noticePeriod";
import { FNT, MUT, field } from "../inventory/components/contactGlassTokens";
import { Btn, Check, ErrorLine, Input, Label, Modal, Select, Table, Tag, TextArea } from "../database/dbUi";
import { currentFinancialYear, officeCostPayload, statusOptions, useEnterpriseMeta } from "./enterpriseHelpers";
import { fmtDate, isoDate, money, options, titleCase } from "../database/dbHelpers";
import { getUsers } from "../../services/userService";
import { FilePickButton } from "./enterpriseWidgets";
import { AGREEMENT_DOC_TYPES, OWNER_SLOTS, attachAgreementDocs, attachOwnerDocs, attachTenantDocs, hasPicked, useEntityItems } from "./enterpriseDocUpload";

/*
 * Browse and attach documents inside a form (Enhancement Nov 2026). Named
 * slots (PAN, Aadhaar, COI…) take one file each; "Add another document" takes
 * any number more. Files go to the protected folder as soon as they are
 * picked and are linked to the record when the form is saved.
 */
export const DocumentSlots = ({ title = "Documents", slots = [], value = {}, onChange, extraLabel = "Add another document", types = null, onError }) => {
  const [label, setLabel] = useState("");
  const [type, setType] = useState(types?.[0]?.value || "");
  const setSlot = (key, file) => onChange({ ...value, slots: { ...(value.slots || {}), [key]: file } });
  const extra = value.extra || [];
  return <div className="flex flex-col gap-2 rounded-2xl p-3" style={field}>
    <Label>{title}</Label>
    {slots.map((s) => {
      const f = value.slots?.[s.key];
      return <div key={s.key} className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="min-w-[180px] flex-1">{s.label}{s.required === false ? <span style={FNT}> (optional)</span> : null}{s.hint ? <span className="text-[11.5px]" style={FNT}> · {s.hint}</span> : null}</span>
        {f ? <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px]" style={{ background: "var(--g-bs)", color: "var(--g-b)" }}>{f.name}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => setSlot(s.key, null)}><Trash2 size={12} /></button></span> : null}
        <FilePickButton label={f ? "Replace" : "Browse file"} onError={onError} onUploaded={async (file) => setSlot(s.key, { ...file, label: s.label })} />
      </div>;
    })}
    {extra.map((f, i) => <div key={`${f.url}-${i}`} className="flex flex-wrap items-center gap-2 text-[13px]">
      <span className="min-w-[180px] flex-1">{f.label}{f.category && types ? <span style={FNT}> · {types.find((t) => t.value === f.category)?.label}</span> : null}</span>
      <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px]" style={{ background: "var(--g-bs)", color: "var(--g-b)" }}>{f.name}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => onChange({ ...value, extra: extra.filter((_, j) => j !== i) })}><Trash2 size={12} /></button></span>
    </div>)}
    <div className="flex flex-wrap items-end gap-2" style={{ borderTop: slots.length || extra.length ? "1px solid var(--g-div)" : undefined, paddingTop: slots.length || extra.length ? 8 : 0 }}>
      {types ? <div className="min-w-[160px]"><Select label="Type" value={type} onChange={(e) => setType(e.target.value)} options={types} /></div> : null}
      <div className="min-w-[200px] flex-1"><Input label={extraLabel} placeholder="Name it, e.g. MOA, Board resolution" value={label} onChange={(e) => setLabel(e.target.value)} /></div>
      <FilePickButton label="Browse file" onError={onError} onUploaded={async (file) => { onChange({ ...value, extra: [...extra, { ...file, label: label.trim() || (types?.find((t) => t.value === type)?.label) || file.name, category: type || undefined }] }); setLabel(""); }} />
    </div>
    <p className="text-[11.5px]" style={FNT}>PDF or image. Kept in the protected folder; only the Admin or users allowed to download client documents can open them. Linked when you save.</p>
  </div>;
};

/* Years + months side by side, saved as total months (4.3): "1 year 11 months" = 23. */
export const YearsMonths = ({ label, total, onChange, hint }) => {
  const { years, months } = splitMonths(total || 0);
  const set = (y, m) => onChange(monthsFrom(y, m) || "");
  return <div>
    <Label>{label}</Label>
    <div className="grid grid-cols-2 gap-2">
      <Input type="number" min="0" placeholder="Years" aria-label={`${label} years`} value={total ? years : ""} onChange={(e) => set(e.target.value, months)} />
      <Input type="number" min="0" max="11" placeholder="Months" aria-label={`${label} months`} value={total ? months : ""} onChange={(e) => set(years, e.target.value)} />
    </div>
    <p className="mt-1 text-[11.5px]" style={FNT}>{total ? tenureLabel(total) : hint || "e.g. 11 months, 1 year 11 months, 9 years"}</p>
  </div>;
};

/* Electricity connection, electricity while vacant and other running costs of an office (5.1, 5.2, 8.1). */
export const OfficeCostFields = ({ form, setForm, wizard = false }) => {
  const meta = useEnterpriseMeta();
  const I = wizard ? WizardInput : Input;
  const S = wizard ? WizardSelect : Select;
  const e = form.electricity || {};
  const setE = (key) => (ev) => setForm((f) => ({ ...f, electricity: { ...(f.electricity || {}), [key]: ev.target.value } }));
  return <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
    <S label="Electricity connection available?" value={form.electricityConnection || ""} onChange={(ev) => setForm((f) => ({ ...f, electricityConnection: ev.target.value }))} placeholder="Not recorded" options={[{ value: "YES", label: "Yes - already connected" }, { value: "NO", label: "No - we paid for a connection" }]} />
    {form.electricityConnection === "NO" ? <I label="Electricity connection expenses (₹)" type="number" min="0" value={form.electricityConnectionCost ?? ""} onChange={(ev) => setForm((f) => ({ ...f, electricityConnectionCost: ev.target.value }))} hint="Counted in the office's setup investment" /> : <span />}
    <S label="We pay electricity while the office is vacant?" value={e.applicable ? "YES" : "NO"} onChange={(ev) => setForm((f) => ({ ...f, electricity: { ...(f.electricity || {}), applicable: ev.target.value === "YES" } }))} options={[{ value: "NO", label: "No" }, { value: "YES", label: "Yes" }]} />
    {e.applicable ? <>
      <S label="Billing type" value={e.billingType || ""} onChange={setE("billingType")} placeholder="Choose" options={(meta?.electricityBillingTypes || ["FIXED", "METER"]).map((v) => ({ value: v, label: v === "FIXED" ? "Fixed amount" : "Meter-based" }))} />
      <I label="Monthly amount (₹, estimate)" type="number" min="0" value={e.monthlyAmount ?? ""} onChange={setE("monthlyAmount")} />
      <I label="Provider / billed by" value={e.provider || ""} onChange={setE("provider")} placeholder="Building management / MP West Discom" />
      <I label="IVRS / consumer number" value={e.consumerNumber || ""} onChange={setE("consumerNumber")} />
      <I label="Board's bill page (for the IVRS check)" value={e.portalUrl || ""} onChange={setE("portalUrl")} placeholder="https://www.mpwz.co.in/" />
    </> : null}
    <I label="Other recurring expenses (₹ / month)" type="number" min="0" value={form.otherMonthlyExpense ?? ""} onChange={(ev) => setForm((f) => ({ ...f, otherMonthlyExpense: ev.target.value }))} />
    <I label="What are they?" value={form.otherMonthlyExpenseNote || ""} onChange={(ev) => setForm((f) => ({ ...f, otherMonthlyExpenseNote: ev.target.value }))} placeholder="Housekeeping, internet, security…" />
  </div>;
};

import FormWizard from "../../components/ui/FormWizard";
import { ChoiceCards, FormField, FormGroup, FormInput, ReviewGroup } from "../../components/ui/formKit";

/* Forms for Enterprise Leasing (Oct 2026 update 02). */

const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

export const WizardInput = ({ label, required, wide, hint, ...rest }) => <FormField label={label} required={required} wide={wide} hint={hint}><FormInput {...rest} /></FormField>;
export const WizardSelect = ({ label, required, wide, options: rows = [], placeholder, ...rest }) => <FormField label={label} required={required} wide={wide}>
  <select className="gl-field h-[46px] w-full px-3.5 text-[14px] outline-none" style={{ color: "var(--g-ink)" }} {...rest}>
    {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
    {rows.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
  </select>
</FormField>;
export const WizardTextArea = ({ label, wide, ...rest }) => <FormField label={label} wide={wide}>
  <textarea className="gl-field min-h-[86px] w-full px-3.5 py-3 text-[14px] outline-none" style={{ color: "var(--g-ink)" }} {...rest} />
</FormField>;

/* The employee responsible for the office (operations, renewals, collections). */
export const StaffSelect = ({ value, onChange, label = "Assigned employee", wizard = false }) => {
  const [users, setUsers] = useState([]);
  useEffect(() => {
    getUsers({ limit: 500 }).then((d) => setUsers((d.users || d || []).filter((u) => u.isActive !== false && u.role !== "CHANNEL_PARTNER"))).catch(() => {});
  }, []);
  const Picker = wizard ? WizardSelect : Select;
  return <Picker label={label} value={value || ""} onChange={(e) => onChange(e.target.value)} placeholder="Not assigned" options={users.map((u) => ({ value: u._id, label: `${u.name} (${titleCase(u.role)})` }))} />;
};

/* Files picked in a form before the record is saved. */
const PendingFiles = ({ files, setFiles, onError, label = "Receipt / proof" }) => (
  <div className="sm:col-span-full">
    <Label>{label}</Label>
    <div className="flex flex-wrap items-center gap-2">
      {files.map((f, i) => (
        <span key={i} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px]" style={field}>
          {f.name}
          <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((xs) => xs.filter((_, j) => j !== i))}><Trash2 size={12} /></button>
        </span>
      ))}
      <FilePickButton label={files.length ? "Add another" : "Attach file"} onError={onError} onUploaded={async (f) => setFiles((xs) => [...xs, f])} />
    </div>
    <p className="mt-1 text-[11.5px]" style={FNT}>Kept in the protected folder; only the Admin or users allowed to download client documents can open it.</p>
  </div>
);

const OFFICE_STEPS = [
  { key: "office", label: "Office", hint: "Building & unit" },
  { key: "owner", label: "Owner", hint: "Landlord & lease" },
  { key: "tenant", label: "Tenant", hint: "If already rented" },
  { key: "review", label: "Review", hint: "Check & save" },
];

export const OfficeDialog = ({ onClose, onSaved, building = null }) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState({ buildingId: building?._id || null, name: building?.name || "", address: building?.address || "", floor: "", unit: "", area: "", areaBasis: "", fitOutBudget: "", operationalStatus: "", assignedTo: "", notes: "", electricityConnection: "", electricityConnectionCost: "", electricity: { applicable: false }, otherMonthlyExpense: "", otherMonthlyExpenseNote: "" });
  const [buildings, setBuildings] = useState([]);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [owners, setOwners] = useState([]);
  const [ownerMode, setOwnerMode] = useState("new");
  const [ownerId, setOwnerId] = useState("");
  const [owner, setOwner] = useState({ name: "", entityName: "", phone: "", email: "", address: "", pan: "", contacts: [] });
  const [ownerLease, setOwnerLease] = useState({ agreementType: "Lease deed", baseRent: "", commencementDate: "", endDate: "", rentDueDay: "", tenureMonths: "", lockInMonths: "", maintenance: { method: "INCLUDED", amount: "", rate: "" } });
  const [hasTenant, setHasTenant] = useState(false);
  const [ownerDocs, setOwnerDocs] = useState({});
  const [ownerLeaseDocs, setOwnerLeaseDocs] = useState({});
  const [tenantDocs, setTenantDocs] = useState({});
  const [tenantLeaseDocs, setTenantLeaseDocs] = useState({});
  const [tenant, setTenant] = useState({ legalName: "", tradeName: "", entityType: "COMPANY", phone: "", email: "", escalationName: "", escalationPhone: "", escalationEmail: "" });
  const [tenantLease, setTenantLease] = useState({ agreementType: "Lease", baseRent: "", commencementDate: "", endDate: "", rentDueDay: "", tenureMonths: "", lockInMonths: "", maintenance: { method: "INCLUDED", amount: "", rate: "" } });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { listEnterpriseOwners().then((d) => setOwners(d.owners || [])).catch(() => {}); listEnterpriseBuildings().then((d) => setBuildings(d.buildings || [])).catch(() => {}); }, []);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  // Picking a building already on file links this unit to that building record (2.2).
  const setBuilding = (e) => {
    const name = e.target.value;
    const known = buildings.find((b) => b._id && b.name.toLowerCase() === name.trim().toLowerCase());
    setForm((f) => ({ ...f, name, buildingId: known?._id || null, address: known ? known.address || f.address : f.buildingId ? "" : f.address }));
  };
  const knownBuilding = buildings.find((b) => (form.buildingId && String(b._id) === String(form.buildingId)) || (b._id && b.name.toLowerCase() === form.name.trim().toLowerCase()));
  const leaseTerms = (l) => ({ ...l, tenureMonths: num(l.tenureMonths), lockInMonths: num(l.lockInMonths), endDate: l.endDate || endAfterMonths(l.commencementDate, l.tenureMonths) || "", maintenance: { method: l.maintenance?.method || "INCLUDED", amount: num(l.maintenance?.amount), rate: num(l.maintenance?.rate), area: num(form.area) } });
  const save = async () => {
    setSaving(true); setError("");
    try {
      const out = await createOffice({ ...form, ...officeCostPayload(form), assignedTo: form.assignedTo || null, area: num(form.area), fitOutBudget: num(form.fitOutBudget) });
      const selectedOwner = ownerMode === "existing" ? owners.find((o) => String(o._id) === ownerId) : (await createEnterpriseOwner(owner)).owner;
      const failed = [];
      if (hasPicked(ownerDocs)) failed.push(...await attachOwnerDocs(selectedOwner._id, ownerDocs));
      const ownerOut = await createAgreement(out.office._id, { ...leaseTerms(ownerLease), side: "OWNER", status: ownerLease.commencementDate ? "ACTIVE" : "DRAFT", enterpriseOwnerId: selectedOwner._id, baseRent: num(ownerLease.baseRent) ?? 0, rentDueDay: num(ownerLease.rentDueDay) });
      if (hasPicked(ownerLeaseDocs)) failed.push(...await attachAgreementDocs(out.office._id, ownerOut.agreement._id, ownerLeaseDocs));
      if (hasTenant) {
        const contacts = [{ role: "PRIMARY", name: tenant.contactName || tenant.legalName, phone: tenant.phone, email: tenant.email }];
        if (tenant.escalationPhone || tenant.escalationEmail || tenant.escalationName) contacts.push({ role: "ESCALATION", name: tenant.escalationName || "Escalation contact", phone: tenant.escalationPhone, email: tenant.escalationEmail });
        const tenantOut = await createTenant({ legalName: tenant.legalName, tradeName: tenant.tradeName, entityType: tenant.entityType, contacts });
        const tenantAgreementOut = await createAgreement(out.office._id, { ...leaseTerms(tenantLease), side: "TENANT", tenantId: tenantOut.tenant._id, status: tenantLease.commencementDate ? "ACTIVE" : "DRAFT", baseRent: num(tenantLease.baseRent) ?? 0, rentDueDay: num(tenantLease.rentDueDay), depositRequired: num(tenantLease.depositRequired), noticePeriodMonths: num(tenantLease.noticePeriodMonths) });
        if (hasPicked(tenantDocs)) failed.push(...await attachTenantDocs(tenantOut.tenant._id, tenantDocs));
        if (hasPicked(tenantLeaseDocs)) failed.push(...await attachAgreementDocs(out.office._id, tenantAgreementOut.agreement._id, tenantLeaseDocs));
      }
      if (failed.length) window.alert(`The office was saved, but these files could not be attached: ${failed.join(", ")}. Add them on the office's Documents tab.`);
      onSaved(out.office); onClose();
    } catch (e) { setError(toErrorMessage(e, "Could not finish office setup. Any records already saved are available in Enterprise Offices for you to continue.")); }
    finally { setSaving(false); }
  };
  const ownerSet = (key) => (e) => setOwner((x) => ({ ...x, [key]: e.target.value }));
  const ownerLeaseSet = (key) => (e) => setOwnerLease((x) => ({ ...x, [key]: e.target.value }));
  const tenantSet = (key) => (e) => setTenant((x) => ({ ...x, [key]: e.target.value }));
  const tenantLeaseSet = (key) => (e) => setTenantLease((x) => ({ ...x, [key]: e.target.value }));
  const goToStep = (index) => { setError(""); setDir(index < step ? -1 : 1); setStep(index); };
  const next = () => {
    setError("");
    if (step === 0 && (!form.name.trim() || !form.address.trim())) return setError("Enter the building name and building address to continue.");
    if (step === 1 && (ownerMode === "existing" ? !ownerId : !owner.name.trim())) return setError("Choose an Enterprise Owner or enter the owner's name.");
    if (step === 2 && hasTenant && !tenant.legalName.trim()) return setError("Enter the tenant's legal name to continue.");
    if (step < OFFICE_STEPS.length - 1) goToStep(step + 1); else save();
  };
  return (
    <FormWizard icon={Building2} title="Add Enterprise office" steps={OFFICE_STEPS} step={step} dir={dir}
      stepState={(index) => index < step ? "done" : "todo"} canOpenStep={(index) => index < step}
      onStep={goToStep} onClose={onClose} onBack={() => goToStep(step - 1)} onNext={next}
      primaryLabel={step === 3 ? "Save office" : `Next: ${OFFICE_STEPS[step + 1].label}`}
      primaryIcon={step === 3 ? "save" : "next"} busy={saving} error={error}>
      {step === 0 ? <>
        <WizardInput label="Building name" required value={form.name} onChange={setBuilding} placeholder="e.g. Aditya Gateway" list="enterprise-buildings" autoComplete="off"
          hint={knownBuilding ? `Linked to building ${knownBuilding.buildingCode || ""} · ${knownBuilding.units.length} unit${knownBuilding.units.length === 1 ? "" : "s"} already: ${knownBuilding.units.map((u) => u.unit || u.officeCode).join(", ")}` : form.name.trim() ? "New building - it will be created and this unit linked to it" : "Pick a building on file, or type a new one. Several units can share one building."} />
        <datalist id="enterprise-buildings">{buildings.filter((b) => b._id).map((b) => <option key={b.key} value={b.name}>{[b.buildingCode, b.address].filter(Boolean).join(" · ")}</option>)}</datalist>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <WizardInput label="Building address" required wide value={form.address} onChange={set("address")} placeholder="e.g. MR-10, Indore" readOnly={Boolean(knownBuilding?.address)} hint={knownBuilding?.address ? "From the building record - change it with Edit building on the Offices page" : undefined} />
          <WizardInput label="Unit / suite" value={form.unit} onChange={set("unit")} placeholder="e.g. 607A" />
          <WizardInput label="Floor" value={form.floor} onChange={set("floor")} placeholder="e.g. 6" />
          <WizardInput label="Area" type="number" min="0" value={form.area} onChange={set("area")} placeholder="e.g. 2,000" />
          <WizardInput label="Area basis" value={form.areaBasis} onChange={set("areaBasis")} placeholder="Carpet / built-up" />
          <WizardInput label="Fit-out budget (₹)" type="number" min="0" value={form.fitOutBudget} onChange={set("fitOutBudget")} />
          <WizardSelect label="Status" value={form.operationalStatus} onChange={set("operationalStatus")} placeholder="Negotiation" options={statusOptions(meta?.operationalStatuses || [])} />
          <StaffSelect wizard value={form.assignedTo} onChange={(v) => setForm((f) => ({ ...f, assignedTo: v }))} />
          <WizardTextArea label="Notes" wide value={form.notes} onChange={set("notes")} />
        </div>
        <FormGroup icon={Zap} title="Electricity and running costs"><OfficeCostFields wizard form={form} setForm={setForm} /></FormGroup>
      </> : null}
      {step === 1 ? <>
        <FormField label="Enterprise Owner" required><ChoiceCards value={ownerMode} onChange={(value) => { setOwnerMode(value); setError(""); }} options={[{ value: "new", label: "Add new owner", sub: "Create an Enterprise Owner", icon: UserRound }, { value: "existing", label: "Existing owner", sub: "Choose from Enterprise Owners", icon: Users }]} /></FormField>
        {ownerMode === "existing" ? <WizardSelect label="Choose Enterprise Owner" required value={ownerId} onChange={(e) => setOwnerId(e.target.value)} placeholder="Select an owner" options={owners.map((o) => ({ value: o._id, label: `${o.name}${o.ownerCode ? ` · ${o.ownerCode}` : ""}` }))} />
          : <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"><WizardInput label="Owner name" required value={owner.name} onChange={ownerSet("name")} /><WizardInput label="Company / entity" value={owner.entityName} onChange={ownerSet("entityName")} /><WizardSelect label="Owner entity type" value={owner.entityType || "INDIVIDUAL"} onChange={ownerSet("entityType")} options={options(meta?.entityTypes || ["INDIVIDUAL", "COMPANY"])} /><WizardInput label="Phone" type="tel" value={owner.phone} onChange={ownerSet("phone")} /><WizardInput label="Email" type="email" value={owner.email} onChange={ownerSet("email")} /><WizardInput label="Owner address" wide value={owner.address} onChange={ownerSet("address")} /><WizardInput label="PAN" value={owner.pan} onChange={ownerSet("pan")} /></div>}
        {ownerMode === "new" ? <FormGroup icon={Users} title="Owner contacts (optional)"><OwnerContactsEditor contacts={owner.contacts} onChange={(contacts) => setOwner((x) => ({ ...x, contacts }))} /></FormGroup>
          : ownerId ? <FormGroup icon={Users} title="Owner contacts"><OwnerContactChips owner={owners.find((o) => String(o._id) === ownerId)} /></FormGroup> : null}
        <FormGroup icon={FileText} title="Owner lease details"><div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"><WizardInput label="Agreement type" value={ownerLease.agreementType} onChange={ownerLeaseSet("agreementType")} /><WizardInput label="Monthly rent paid to owner (₹)" type="number" min="0" value={ownerLease.baseRent} onChange={ownerLeaseSet("baseRent")} /><WizardInput label="Lease commencement" type="date" value={ownerLease.commencementDate} onChange={ownerLeaseSet("commencementDate")} /><WizardInput label="Lease end" type="date" value={ownerLease.endDate || endAfterMonths(ownerLease.commencementDate, ownerLease.tenureMonths)} onChange={ownerLeaseSet("endDate")} hint={ownerLease.tenureMonths && !ownerLease.endDate ? "Worked out from the tenure; change it if the deed says otherwise" : undefined} /><WizardInput label="Rent due day (1–31)" type="number" min="1" max="31" value={ownerLease.rentDueDay} onChange={ownerLeaseSet("rentDueDay")} /><YearsMonths label="Agreement tenure" total={ownerLease.tenureMonths} onChange={(v) => setOwnerLease((x) => ({ ...x, tenureMonths: v, endDate: "" }))} /><YearsMonths label="Lock-in period" total={ownerLease.lockInMonths} onChange={(v) => setOwnerLease((x) => ({ ...x, lockInMonths: v }))} hint="Landlord lock-in" /><MaintenanceFields value={ownerLease.maintenance} area={form.area} onChange={(m) => setOwnerLease((x) => ({ ...x, maintenance: m }))} label="Building maintenance we pay" /></div></FormGroup>
        <FormGroup icon={FileText} title="Landlord documents">
          {ownerMode === "new" ? <OwnerWizardKyc entityType={owner.entityType || "INDIVIDUAL"} value={ownerDocs} onChange={setOwnerDocs} onError={setError} /> : <OwnerWizardKyc entityType={owners.find((o) => String(o._id) === ownerId)?.entityType || "INDIVIDUAL"} value={ownerDocs} onChange={setOwnerDocs} onError={setError} />}
          <DocumentSlots title="Landlord lease agreement" slots={[{ key: "leaseDeed", label: "Executed lease agreement" }]} types={AGREEMENT_DOC_TYPES} value={ownerLeaseDocs} onChange={setOwnerLeaseDocs} extraLabel="Renewal / supplementary agreement" onError={setError} />
        </FormGroup>
      </> : null}
      {step === 2 ? <>
        <FormField label="Is this office rented to a tenant?"><ChoiceCards value={hasTenant ? "yes" : "no"} onChange={(value) => setHasTenant(value === "yes")} options={[{ value: "no", label: "No tenant yet", sub: "List this office as vacant", icon: KeyRound }, { value: "yes", label: "Tenant available", sub: "Add tenant and rent details", icon: Users }]} /></FormField>
        {hasTenant ? <>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"><WizardInput label="Tenant legal name" required value={tenant.legalName} onChange={tenantSet("legalName")} /><WizardInput label="Trade / brand name" value={tenant.tradeName} onChange={tenantSet("tradeName")} /><WizardSelect label="Entity type" value={tenant.entityType} onChange={tenantSet("entityType")} options={options(meta?.entityTypes || ["COMPANY"])} /><WizardInput label="Primary contact name" value={tenant.contactName || ""} onChange={tenantSet("contactName")} /><WizardInput label="Phone" type="tel" value={tenant.phone} onChange={tenantSet("phone")} /><WizardInput label="Email" type="email" value={tenant.email} onChange={tenantSet("email")} /><WizardInput label="Escalation contact name" value={tenant.escalationName} onChange={tenantSet("escalationName")} /><WizardInput label="Escalation phone" type="tel" value={tenant.escalationPhone} onChange={tenantSet("escalationPhone")} /><WizardInput label="Escalation email" type="email" wide value={tenant.escalationEmail} onChange={tenantSet("escalationEmail")} /></div>
          <FormGroup icon={FileText} title="Tenant agreement"><div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"><WizardInput label="Agreement type" value={tenantLease.agreementType} onChange={tenantLeaseSet("agreementType")} /><WizardInput label="Monthly rent collected (₹)" type="number" min="0" value={tenantLease.baseRent} onChange={tenantLeaseSet("baseRent")} /><WizardInput label="Lease commencement" type="date" value={tenantLease.commencementDate} onChange={tenantLeaseSet("commencementDate")} /><WizardInput label="Lease end" type="date" value={tenantLease.endDate || endAfterMonths(tenantLease.commencementDate, tenantLease.tenureMonths)} onChange={tenantLeaseSet("endDate")} /><WizardInput label="Rent due day (1–31)" type="number" min="1" max="31" value={tenantLease.rentDueDay} onChange={tenantLeaseSet("rentDueDay")} /><YearsMonths label="Agreement tenure" total={tenantLease.tenureMonths} onChange={(v) => setTenantLease((x) => ({ ...x, tenureMonths: v, endDate: "" }))} /><YearsMonths label="Lock-in period" total={tenantLease.lockInMonths} onChange={(v) => setTenantLease((x) => ({ ...x, lockInMonths: v }))} hint="Tenant lock-in" /><MaintenanceFields value={tenantLease.maintenance} area={form.area} onChange={(m) => setTenantLease((x) => ({ ...x, maintenance: m }))} label="Maintenance charged to tenant" /><WizardInput label="Security deposit (₹)" type="number" min="0" value={tenantLease.depositRequired || ""} onChange={tenantLeaseSet("depositRequired")} /><WizardInput label="Notice period (months)" type="number" min="0" value={tenantLease.noticePeriodMonths || ""} onChange={tenantLeaseSet("noticePeriodMonths")} /></div></FormGroup>
          <FormGroup icon={FileText} title="Tenant documents">
            <TenantWizardDocs entityType={tenant.entityType} value={tenantDocs} onChange={setTenantDocs} onError={setError} />
            <DocumentSlots title="Tenant rental agreement" slots={[{ key: "rentalAgreement", label: "Executed rental agreement" }]} types={AGREEMENT_DOC_TYPES} value={tenantLeaseDocs} onChange={setTenantLeaseDocs} extraLabel="Renewal / addendum" onError={setError} />
          </FormGroup>
        </> : <p className="text-[13px]" style={FNT}>You can add a tenant agreement when this office is rented.</p>}
      </> : null}
      {step === 3 ? <>
        <ReviewGroup title="Office details" onEdit={() => goToStep(0)} rows={[["Building", form.name], ["Building address", form.address], ["Unit / floor", [form.unit, form.floor && `floor ${form.floor}`].filter(Boolean).join(" · ")], ["Area", form.area ? `${form.area} ${form.areaBasis}` : ""], ["Electricity connection", form.electricityConnection === "NO" ? `No · ${money(form.electricityConnectionCost)}` : form.electricityConnection === "YES" ? "Yes" : ""]]} />
        <ReviewGroup title="Owner and master lease" onEdit={() => goToStep(1)} rows={[["Enterprise Owner", ownerMode === "existing" ? owners.find((o) => String(o._id) === ownerId)?.name : owner.name], ["Monthly owner rent", ownerLease.baseRent ? money(ownerLease.baseRent) : ""], ["Lease term", [ownerLease.commencementDate, ownerLease.endDate || endAfterMonths(ownerLease.commencementDate, ownerLease.tenureMonths)].filter(Boolean).join(" – ")], ["Tenure / lock-in", [tenureLabel(ownerLease.tenureMonths), ownerLease.lockInMonths ? `lock-in ${tenureLabel(ownerLease.lockInMonths)}` : ""].filter(Boolean).join(" · ")]]} />
        <ReviewGroup title="Tenant and agreement" onEdit={() => goToStep(2)} rows={hasTenant ? [["Tenant", tenant.legalName], ["Monthly tenant rent", tenantLease.baseRent ? money(tenantLease.baseRent) : ""], ["Agreement term", [tenantLease.commencementDate, tenantLease.endDate].filter(Boolean).join(" – ")]] : [["Tenant", "No tenant yet · vacant"]]} />
      </> : null}
    </FormWizard>
  );
};

/* Maintenance in the Add office form (4.1): fixed amount or Rs per sq ft x the office area. */
const MaintenanceFields = ({ value = {}, area, onChange, label }) => {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const total = value.method === "PER_SQFT" ? (Number(value.rate) || 0) * (Number(area) || 0) : value.method === "FIXED" ? Number(value.amount) || 0 : 0;
  return <>
    <WizardSelect label={label} value={value.method || "INCLUDED"} onChange={set("method")} options={[{ value: "INCLUDED", label: "Included in rent" }, { value: "FIXED", label: "Fixed amount per month" }, { value: "PER_SQFT", label: "Per sq ft per month" }]} />
    {value.method === "FIXED" ? <WizardInput label="Maintenance (₹ / month)" type="number" min="0" value={value.amount || ""} onChange={set("amount")} /> : null}
    {value.method === "PER_SQFT" ? <WizardInput label="Rate (₹ per sq ft)" type="number" min="0" value={value.rate || ""} onChange={set("rate")} hint={area ? `${value.rate || 0} × ${area} sq ft = ${money(total)} a month` : "Enter the office area on the first step"} /> : null}
  </>;
};

/* The wizard's KYC and company-document pickers, following the checklist for the entity type. */
const OwnerWizardKyc = ({ entityType, value, onChange, onError }) => {
  const items = useEntityItems(entityType);
  return <DocumentSlots title="Landlord KYC" slots={[...OWNER_SLOTS, ...items]} value={value} onChange={onChange} extraLabel="Other company document" onError={onError} />;
};
const TenantWizardDocs = ({ entityType, value, onChange, onError }) => {
  const items = useEntityItems(entityType);
  return <DocumentSlots title="Tenant company documents" slots={items} value={value} onChange={onChange} onError={onError} />;
};

/* Landlord-side contacts kept on the Enterprise Owner itself (2.2) - never CRM contacts. */
const OWNER_ROLE_FALLBACK = ["PRIMARY", "PA", "PROPERTY_MANAGER", "ACCOUNTS", "LEGAL", "NOTICE", "OTHER"];
export const OwnerContactsEditor = ({ contacts, onChange }) => {
  const meta = useEnterpriseMeta();
  const roles = meta?.ownerContactRoles || OWNER_ROLE_FALLBACK;
  const upd = (i, k, v) => onChange(contacts.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  return <div className="flex flex-col gap-2">
    {contacts.map((c, i) => (
      <div key={c._id || i} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[1.1fr_1.4fr_1fr_1.1fr_1.3fr_auto]" style={{ ...field, borderRadius: 12, padding: 8 }}>
        <Select label="Role" value={c.role || "PRIMARY"} onChange={(e) => upd(i, "role", e.target.value)} options={roles.map((r) => ({ value: r, label: titleCase(r) }))} />
        <Input label="Name" value={c.name || ""} onChange={(e) => upd(i, "name", e.target.value)} />
        <Input label="Designation" value={c.designation || ""} onChange={(e) => upd(i, "designation", e.target.value)} />
        <Input label="Phone" type="tel" value={c.phone || ""} onChange={(e) => upd(i, "phone", e.target.value)} />
        <Input label="Email" type="email" value={c.email || ""} onChange={(e) => upd(i, "email", e.target.value)} />
        <Btn aria-label={`Remove ${c.name || "contact"}`} onClick={() => onChange(contacts.filter((_, j) => j !== i))}><Trash2 size={14} /></Btn>
      </div>
    ))}
    <div><Btn onClick={() => onChange([...contacts, { role: contacts.length ? "PA" : "PRIMARY", name: "", designation: "", phone: "", email: "" }])}><Plus size={14} /> Add contact</Btn></div>
    <p className="text-[11.5px]" style={FNT}>The landlord's PA, property manager, accountant, legal or notice contact. Kept only on this Enterprise Owner, not in the CRM.</p>
  </div>;
};

/* Read-only list of an owner's contacts, e.g. on the master lease. */
export const OwnerContactChips = ({ owner }) => {
  const list = (owner?.contacts || []).filter((c) => c.active !== false);
  if (!list.length) return <span className="text-[12.5px]" style={FNT}>No contacts saved for this owner yet. Add them on the Owners page.</span>;
  return <div className="flex flex-wrap gap-1.5">{list.map((c, i) => (
    <span key={c._id || i} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px]" style={{ background: "var(--g-bs)", color: "var(--g-b)" }} title={[c.designation, c.phone, c.email].filter(Boolean).join(" · ")}>
      {c.name} · {titleCase(c.role || "OTHER")}{c.phone ? <span style={{ opacity: 0.75 }}> · {c.phone}</span> : null}
    </span>
  ))}</div>;
};

export const EnterpriseOwnerDialog = ({ owner, onClose, onSaved }) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState({ name: "", entityName: "", entityType: "INDIVIDUAL", phone: "", email: "", address: "", pan: "", gstin: "", notes: "", contacts: [], ...(owner || {}) });
  const [error, setError] = useState("");
  const [docs, setDocs] = useState({});
  const companyItems = useEntityItems(form.entityType || "INDIVIDUAL");
  const set = (key) => (e) => setForm((x) => ({ ...x, [key]: e.target.value }));
  const save = async () => {
    try {
      const body = { ...form };
      ["_id", "companyId", "ownerCode", "createdBy", "createdAt", "updatedAt", "__v"].forEach((key) => delete body[key]);
      const out = owner?._id ? await updateEnterpriseOwner(owner._id, body) : await createEnterpriseOwner(body);
      const failed = hasPicked(docs) ? await attachOwnerDocs(out.owner._id, docs) : [];
      if (failed.length) { setError(`Owner saved, but these files could not be attached: ${failed.join(", ")}. Add them from the owner's KYC.`); return; }
      onSaved(out.owner); onClose();
    } catch (e) { setError(toErrorMessage(e, "Could not save the Enterprise Owner")); }
  };
  return <Modal width={860} title={owner?._id ? "Edit Enterprise Owner" : "Add Enterprise Owner"} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save}>Save owner</Btn></>}>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Input label="Owner name" value={form.name} onChange={set("name")} /><Input label="Company / entity" value={form.entityName} onChange={set("entityName")} /><Select label="Owner entity type" hint="(decides the company KYC documents)" value={form.entityType || "INDIVIDUAL"} onChange={set("entityType")} options={options(meta?.entityTypes || ["INDIVIDUAL", "COMPANY"])} /><Input label="Phone" value={form.phone} onChange={set("phone")} /><Input label="Email" value={form.email} onChange={set("email")} /><Input label="Address" className="sm:col-span-2" value={form.address} onChange={set("address")} /><Input label="PAN" value={form.pan} onChange={set("pan")} /><Input label="GSTIN" value={form.gstin} onChange={set("gstin")} /><TextArea label="Notes" className="sm:col-span-2" value={form.notes} onChange={set("notes")} />
      <div className="sm:col-span-2"><Label>Other contacts</Label><OwnerContactsEditor contacts={form.contacts || []} onChange={(contacts) => setForm((x) => ({ ...x, contacts }))} /></div>
      <div className="sm:col-span-2"><DocumentSlots title="KYC documents" slots={[...OWNER_SLOTS, ...companyItems]} value={docs} onChange={setDocs} extraLabel="Other company document" onError={setError} /></div>
      <ErrorLine message={error} /></div>
  </Modal>;
};

const EMPTY_AGREEMENT = {
  agreementType: "", status: "ACTIVE", signingDate: "", possessionDate: "", commencementDate: "", rentCommencementDate: "", endDate: "", billingEndDate: "", noticeDeadlineDate: "", renewalDecisionDate: "",
  lockInMonths: "", lockInEndDate: "", noticePeriodMonths: "", baseRent: "", rentDueDay: "", gstPercent: "", tdsPercent: "", depositRequired: "", tenureMonths: "", gstApplicable: "",
  escalationRule: { percent: "", everyMonths: "", firstEffectiveDate: "" },
  depositExpectedSettlementDate: "", depositConditions: "", renewalTerms: "", terminationTerms: "", notes: "", escalations: [], otherCharges: [], rentFreePeriods: [],
  proration: "DAILY", escalationTiming: "EFFECTIVE_DATE", recoverableChargeTypes: [], taxConfirmed: false, taxApprovalRef: "",
  maintenance: { method: "INCLUDED", amount: "", rate: "", area: "", note: "", passThroughAllowed: false },
  noticeReceivedDate: "", noticeExpiryDate: "", vacatingDate: "", closeOutNotes: "", electricityHandoverDate: "",
};
const DATE_KEYS = ["signingDate", "possessionDate", "commencementDate", "rentCommencementDate", "endDate", "billingEndDate", "noticeDeadlineDate", "renewalDecisionDate", "lockInEndDate", "depositExpectedSettlementDate", "noticeReceivedDate", "noticeExpiryDate", "vacatingDate", "electricityHandoverDate"];

const fromAgreement = (a) => {
  if (!a) return EMPTY_AGREEMENT;
  const out = { ...EMPTY_AGREEMENT, ...a };
  DATE_KEYS.forEach((k) => { out[k] = isoDate(a[k]); });
  ["lockInMonths", "noticePeriodMonths", "baseRent", "rentDueDay", "gstPercent", "tdsPercent", "depositRequired", "tenureMonths"].forEach((k) => { out[k] = a[k] ?? ""; });
  out.gstApplicable = a.gstApplicable === true ? "YES" : a.gstApplicable === false ? "NO" : "";
  out.escalationRule = { percent: a.escalationRule?.percent ?? "", everyMonths: a.escalationRule?.everyMonths ?? "", firstEffectiveDate: isoDate(a.escalationRule?.firstEffectiveDate) };
  out.maintenance = { ...EMPTY_AGREEMENT.maintenance, ...(a.maintenance || {}), amount: a.maintenance?.amount ?? "", rate: a.maintenance?.rate ?? "", area: a.maintenance?.area ?? "" };
  out.escalations = (a.escalations || []).map((e) => ({ ...e, effectiveDate: isoDate(e.effectiveDate) }));
  out.otherCharges = (a.otherCharges || []).map((c) => ({ ...c, dueDate: isoDate(c.dueDate) }));
  out.rentFreePeriods = (a.rentFreePeriods || []).map((r) => ({ ...r, startDate: isoDate(r.startDate), endDate: isoDate(r.endDate) }));
  return out;
};

/*
 * Owner master lease or tenant agreement (2.3). Every date is its own field,
 * as written in the executed document; tax rates are blank unless the
 * agreement says so - the accountant confirms them.
 */
export const AgreementDialog = ({ side, officeId, agreement, tenantId, officeArea = null, onClose, onSaved }) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState(() => fromAgreement(agreement));
  const [landlord, setLandlord] = useState(agreement?.enterpriseOwner || agreement?.landlord || null);
  const [enterpriseOwners, setEnterpriseOwners] = useState([]);
  useEffect(() => { if (side === "OWNER") listEnterpriseOwners().then((d) => setEnterpriseOwners(d.owners || [])).catch(() => {}); }, [side]);
  // Owner contacts now live on the Enterprise Owner. Older leases may still carry Database contacts; they can only be unlinked.
  const [others, setOthers] = useState(agreement?.otherContacts || []);
  const [amendmentNote, setAmendmentNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [docs, setDocs] = useState({});
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? (e.target.type === "checkbox" ? e.target.checked : e.target.value) : e }));
  const setM = (k) => (e) => setForm((f) => ({ ...f, maintenance: { ...f.maintenance, [k]: e?.target ? e.target.value : e } }));
  const editing = Boolean(agreement?._id);

  const save = async () => {
    setError(""); setSaving(true);
    const body = {
      ...form,
      lockInMonths: num(form.lockInMonths), noticePeriodMonths: num(form.noticePeriodMonths), baseRent: num(form.baseRent) ?? 0, rentDueDay: num(form.rentDueDay),
      gstPercent: form.gstApplicable === "NO" ? null : num(form.gstPercent), tdsPercent: num(form.tdsPercent), depositRequired: num(form.depositRequired),
      tenureMonths: num(form.tenureMonths),
      gstApplicable: form.gstApplicable === "YES" ? true : form.gstApplicable === "NO" ? false : null,
      escalationRule: { percent: num(form.escalationRule.percent), everyMonths: num(form.escalationRule.everyMonths), firstEffectiveDate: form.escalationRule.firstEffectiveDate || null },
      rentFreePeriods: (form.rentFreePeriods || []).map((r) => ({ ...r })),
      maintenance: { ...form.maintenance, amount: num(form.maintenance.amount), rate: num(form.maintenance.rate), area: num(form.maintenance.area) },
      // Rows made by the repeating rule are rebuilt on the server from the rule.
      escalations: form.escalations.filter((e) => !e.auto).map((e) => ({ ...e, value: num(e.value) })),
      otherCharges: form.otherCharges.map((c) => ({ ...c, amount: num(c.amount) })),
      amendmentNote,
    };
    ["_id", "companyId", "agreementCode", "side", "officeId", "amendments", "createdBy", "createdAt", "updatedAt", "__v", "landlord", "tenant"].forEach((k) => delete body[k]);
    if (side === "OWNER") {
      body.enterpriseOwnerId = landlord?._id || agreement?.enterpriseOwnerId || null;
      body.otherContactIds = others.map((c) => c._id);
    }
    delete body.otherContacts;
    if (side === "TENANT") body.tenantId = tenantId || agreement?.tenantId;
    try {
      const out = editing ? await updateAgreement(agreement._id, body) : await createAgreement(officeId, { ...body, side });
      const failed = hasPicked(docs) ? await attachAgreementDocs(officeId || out.agreement.officeId, out.agreement._id, docs) : [];
      if (failed.length) { setError(`Agreement saved, but these files could not be attached: ${failed.join(", ")}. Add them on the Documents tab.`); return; }
      onSaved(out); onClose();
    } catch (e) { setError(toErrorMessage(e, "Could not save the agreement")); }
    finally { setSaving(false); }
  };

  // Tenure and lock-in fill their end dates from commencement (4.3); a typed date still wins.
  const start = form.commencementDate || form.rentCommencementDate;
  const setTenure = (v) => setForm((f) => ({ ...f, tenureMonths: v, endDate: endAfterMonths(f.commencementDate || f.rentCommencementDate, v) || f.endDate }));
  const setLockIn = (v) => setForm((f) => ({ ...f, lockInMonths: v, lockInEndDate: endAfterMonths(f.commencementDate || f.rentCommencementDate, v) || f.lockInEndDate }));
  const setStart = (k) => (e) => {
    const value = e.target.value;
    setForm((f) => ({ ...f, [k]: value, endDate: f.tenureMonths ? endAfterMonths(k === "commencementDate" ? value : f.commencementDate || value, f.tenureMonths) : f.endDate, lockInEndDate: f.lockInMonths ? endAfterMonths(k === "commencementDate" ? value : f.commencementDate || value, f.lockInMonths) : f.lockInEndDate }));
  };
  const setRule = (k) => (e) => setForm((f) => ({ ...f, escalationRule: { ...f.escalationRule, [k]: e.target.value } }));
  const perSqftTotal = (Number(form.maintenance.rate) || 0) * (Number(form.maintenance.area) || Number(officeArea) || 0);
  const dates = [
    ["signingDate", "Signing / execution"], ["possessionDate", "Possession / handover"], ["commencementDate", "Commencement / licence start"],
    ["rentCommencementDate", "Rent commencement"], ["endDate", "Agreement end / expiry", form.tenureMonths && start ? "(from tenure; editable)" : undefined], ["billingEndDate", "Last billable date", "(if different from expiry)"],
    ["lockInEndDate", "Lock-in expiry", form.lockInMonths && start ? "(from lock-in; editable)" : undefined], ["noticeDeadlineDate", "Notice decision deadline"], ["renewalDecisionDate", "Renewal decision date"],
  ];
  return (
    <Modal width={860} title={`${editing ? "Edit" : "Add"} ${side === "OWNER" ? "owner master lease" : "tenant agreement"}`} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save"}</Btn></>}>
      <div className="flex flex-col gap-4">
        {side === "OWNER" ? <Select label="Enterprise Owner" value={landlord?._id || ""} onChange={(e) => setLandlord(enterpriseOwners.find((o) => String(o._id) === e.target.value) || null)} placeholder="Choose an Enterprise Owner" options={enterpriseOwners.map((o) => ({ value: o._id, label: `${o.name}${o.ownerCode ? ` · ${o.ownerCode}` : ""}` }))} /> : null}
        {side === "OWNER" ? (
          <div className="rounded-2xl p-3" style={field}>
            <div className="mb-2"><Label>Owner contacts for this lease</Label></div>
            {landlord ? <OwnerContactChips owner={enterpriseOwners.find((o) => String(o._id) === String(landlord._id)) || landlord} /> : <span className="text-[12.5px]" style={FNT}>Choose the Enterprise Owner to see their contacts.</span>}
            {others.length ? <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[11.5px]" style={FNT}>Older contacts linked from the Database:</span>
              {others.map((c) => (
                <span key={c._id} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px]" style={field}>
                  {c.name}
                  <button type="button" aria-label={`Unlink ${c.name}`} onClick={() => setOthers((xs) => xs.filter((x) => x._id !== c._id))}><Trash2 size={12} /></button>
                </span>
              ))}
            </div> : null}
          </div>
        ) : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input label="Agreement type" value={form.agreementType} onChange={set("agreementType")} placeholder="Lease deed / leave and licence" />
          <Select label="Status" value={form.status} onChange={set("status")} options={options(meta?.agreementStatuses || ["DRAFT", "ACTIVE"])} />
          <Input label="Rent per month (₹)" type="number" value={form.baseRent} onChange={set("baseRent")} />
          {dates.map(([k, l, h]) => <Input key={k} label={l} hint={h} type="date" value={form[k]} onChange={["commencementDate", "rentCommencementDate"].includes(k) ? setStart(k) : set(k)} />)}
          <YearsMonths label="Agreement tenure" total={form.tenureMonths} onChange={setTenure} />
          <YearsMonths label="Lock-in period" total={form.lockInMonths} onChange={setLockIn} />
          <Input label="Notice period (months)" type="number" value={form.noticePeriodMonths} onChange={set("noticePeriodMonths")} />
          <Input label="Rent due day" hint="(1-31; short months use month end)" type="number" min="1" max="31" value={form.rentDueDay} onChange={set("rentDueDay")} />
          <Select label="Partial month billing" value={form.proration} onChange={set("proration")} options={[{ value: "DAILY", label: "Prorate by day" }, { value: "FULL_PERIOD", label: "Charge full period" }]} />
          <Select label="Escalation timing" value={form.escalationTiming} onChange={set("escalationTiming")} options={[{ value: "EFFECTIVE_DATE", label: "Apply on effective date" }, { value: "PERIOD_START", label: "Apply from next period" }]} />
          <Select label="GST applicable?" value={form.gstApplicable} onChange={set("gstApplicable")} placeholder="Not decided" options={[{ value: "YES", label: "Yes" }, { value: "NO", label: "No" }]} />
          {form.gstApplicable !== "NO" ? <Input label="GST %" hint="(as the accountant confirms)" type="number" value={form.gstPercent} onChange={set("gstPercent")} /> : null}
          <Input label="TDS % expected" hint="(blank = none)" type="number" value={form.tdsPercent} onChange={set("tdsPercent")} />
          <Input label="Security deposit (₹)" type="number" value={form.depositRequired} onChange={set("depositRequired")} />
          {side === "TENANT" ? <Input label="Electricity is the tenant's from" hint="(blank = possession, else commencement)" type="date" value={form.electricityHandoverDate || ""} onChange={set("electricityHandoverDate")} /> : null}
          <Input label="Deposit settlement due" type="date" value={form.depositExpectedSettlementDate} onChange={set("depositExpectedSettlementDate")} />
        </div>
        <p className="text-[12px]" style={FNT}>Tax and TDS rates are not assumed. Enter them only as the executed agreement and the accountant say.</p>
        {(form.gstPercent || form.tdsPercent) ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Check label="Accountant confirmed this tax treatment" checked={form.taxConfirmed} onChange={(v) => setForm((f) => ({ ...f, taxConfirmed: v }))} />
          <Input label="Accountant / approval reference" value={form.taxApprovalRef} onChange={set("taxApprovalRef")} />
        </div> : null}
        <TextArea label="Deposit settlement conditions" value={form.depositConditions || ""} onChange={set("depositConditions")} />

        <div className="rounded-2xl p-3" style={field}>
          <div className="mb-2 flex items-center gap-2"><Label>Rent-free periods (if the agreement provides them)</Label><Btn className="ml-auto" onClick={() => setForm((f) => ({ ...f, rentFreePeriods: [...(f.rentFreePeriods || []), { startDate: "", endDate: "", note: "" }] }))}><Plus size={14} /> Add</Btn></div>
          {(form.rentFreePeriods || []).map((period, i) => <div key={i} className="mb-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_2fr_auto]">
            <Input label="From" type="date" value={period.startDate} onChange={(e) => setForm((f) => ({ ...f, rentFreePeriods: f.rentFreePeriods.map((r, j) => j === i ? { ...r, startDate: e.target.value } : r) }))} />
            <Input label="Through" type="date" value={period.endDate} onChange={(e) => setForm((f) => ({ ...f, rentFreePeriods: f.rentFreePeriods.map((r, j) => j === i ? { ...r, endDate: e.target.value } : r) }))} />
            <Input label="Contract note" value={period.note || ""} onChange={(e) => setForm((f) => ({ ...f, rentFreePeriods: f.rentFreePeriods.map((r, j) => j === i ? { ...r, note: e.target.value } : r) }))} />
            <Btn aria-label="Remove rent-free period" onClick={() => setForm((f) => ({ ...f, rentFreePeriods: f.rentFreePeriods.filter((_, j) => j !== i) }))}><Trash2 size={14} /></Btn>
          </div>)}
        </div>

        <div className="rounded-2xl p-3" style={field}>
          <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Input label="Repeating escalation %" type="number" min="0" value={form.escalationRule.percent} onChange={setRule("percent")} placeholder="e.g. 5" />
            <Select label="Every" value={String(form.escalationRule.everyMonths || "")} onChange={setRule("everyMonths")} placeholder="Choose" options={[{ value: "12", label: "1 year" }, { value: "24", label: "2 years" }, { value: "36", label: "3 years" }, ...(form.escalationRule.everyMonths && ![12, 24, 36].includes(Number(form.escalationRule.everyMonths)) ? [{ value: String(form.escalationRule.everyMonths), label: tenureLabel(form.escalationRule.everyMonths) }] : []), { value: "custom", label: "Custom (months)…" }]} />
            <Input label="First effective date" type="date" value={form.escalationRule.firstEffectiveDate} onChange={setRule("firstEffectiveDate")} />
            {form.escalationRule.everyMonths === "custom" ? <Input label="Every how many months?" type="number" min="1" onChange={(e) => setForm((f) => ({ ...f, escalationRule: { ...f.escalationRule, everyMonths: e.target.value } }))} /> : null}
            <p className="text-[11.5px] sm:col-span-3" style={FNT}>The rent is raised by this % on the rent in force at each date until the agreement ends; the revised rent is worked out and the history kept. Add one-off changes below.</p>
          </div>
          <div className="mb-2 flex items-center gap-2"><Label>Escalations (as in this contract)</Label>
            <Btn className="ml-auto" onClick={() => setForm((f) => ({ ...f, escalations: [...f.escalations, { effectiveDate: "", method: "PERCENT", value: "", note: "" }] }))}><Plus size={14} /> Add</Btn>
          </div>
          {form.escalations.length ? form.escalations.map((e, i) => (e.auto ? <div key={i} className="mb-1 text-[12.5px]" style={MUT}>{fmtDate(e.effectiveDate)} · +{e.value}% · from the repeating rule</div> :
            <div key={i} className="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_2fr_auto]">
              <Input type="date" value={e.effectiveDate} onChange={(ev) => setForm((f) => ({ ...f, escalations: f.escalations.map((x, j) => (j === i ? { ...x, effectiveDate: ev.target.value } : x)) }))} />
              <Select value={e.method} onChange={(ev) => setForm((f) => ({ ...f, escalations: f.escalations.map((x, j) => (j === i ? { ...x, method: ev.target.value } : x)) }))} options={[{ value: "PERCENT", label: "% increase" }, { value: "AMOUNT", label: "₹ increase" }, { value: "NEW_RENT", label: "New rent" }]} />
              <Select value={e.base || "CURRENT_RENT"} onChange={(ev) => setForm((f) => ({ ...f, escalations: f.escalations.map((x, j) => (j === i ? { ...x, base: ev.target.value } : x)) }))} options={[{ value: "CURRENT_RENT", label: "Current rent" }, { value: "BASE_RENT", label: "Original base rent" }]} />
              <Input type="number" placeholder="Value" value={e.value} onChange={(ev) => setForm((f) => ({ ...f, escalations: f.escalations.map((x, j) => (j === i ? { ...x, value: ev.target.value } : x)) }))} />
              <Input placeholder="Note" value={e.note || ""} onChange={(ev) => setForm((f) => ({ ...f, escalations: f.escalations.map((x, j) => (j === i ? { ...x, note: ev.target.value } : x)) }))} />
              <Btn aria-label="Remove" onClick={() => setForm((f) => ({ ...f, escalations: f.escalations.filter((_, j) => j !== i) }))}><Trash2 size={14} /></Btn>
            </div>
          )) : <div className="text-[12.5px]" style={FNT}>No escalation</div>}
        </div>

        <div className="rounded-2xl p-3" style={field}>
          <Label>Maintenance</Label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select value={form.maintenance.method} onChange={setM("method")} options={[
              { value: "INCLUDED", label: "Included in rent" }, { value: "FIXED", label: "Fixed amount per month" }, { value: "PER_SQFT", label: "Per sq ft per month" }, { value: "ACTUAL", label: "Actual cost / reimbursement" }, { value: "OTHER", label: "Other (see note)" }]} />
            {form.maintenance.method === "FIXED" ? <Input type="number" placeholder="₹ per month" value={form.maintenance.amount} onChange={setM("amount")} /> : null}
            {form.maintenance.method === "PER_SQFT" ? <>
              <Input type="number" placeholder="₹ per sq ft" aria-label="Rate per sq ft" value={form.maintenance.rate} onChange={setM("rate")} />
              <Input type="number" placeholder={officeArea ? `Area (office: ${officeArea} sq ft)` : "Area in sq ft"} aria-label="Area in sq ft" value={form.maintenance.area} onChange={setM("area")} />
              <div className="text-[12.5px] sm:col-span-3" style={MUT}>Total maintenance: <b>{money(perSqftTotal)}</b> per month ({form.maintenance.rate || 0} × {form.maintenance.area || officeArea || 0} sq ft)</div>
            </> : null}
            <Input placeholder="Note" value={form.maintenance.note} onChange={setM("note")} />
          </div>
          {side === "TENANT" ? (
            <div className="mt-2 flex flex-col gap-2">
              <Check label="This agreement allows passing landlord maintenance cost increases on to the tenant" checked={form.maintenance.passThroughAllowed} onChange={(v) => setM("passThroughAllowed")(v)} />
              <div className="flex flex-wrap gap-3 text-[12.5px]">{["PARKING", "UTILITIES", "REPAIRS", "OTHER"].map((type) => <Check key={type} label={`Recover ${titleCase(type).toLowerCase()}`} checked={(form.recoverableChargeTypes || []).includes(type)} onChange={(checked) => setForm((f) => ({ ...f, recoverableChargeTypes: checked ? [...new Set([...(f.recoverableChargeTypes || []), type])] : (f.recoverableChargeTypes || []).filter((x) => x !== type) }))} />)}</div>
            </div>
          ) : null}
          <p className="mt-1 text-[12px]" style={FNT}>A landlord's maintenance increase is never passed to the tenant automatically.</p>
        </div>

        <div className="rounded-2xl p-3" style={field}>
          <div className="mb-2 flex items-center gap-2"><Label>Other charges</Label>
            <Btn className="ml-auto" onClick={() => setForm((f) => ({ ...f, otherCharges: [...f.otherCharges, { chargeType: "PARKING", label: "", amount: "", frequency: "MONTHLY", dueDate: "" }] }))}><Plus size={14} /> Add</Btn>
          </div>
          {form.otherCharges.map((c, i) => {
            const upd = (k) => (ev) => setForm((f) => ({ ...f, otherCharges: f.otherCharges.map((x, j) => (j === i ? { ...x, [k]: ev.target.value } : x)) }));
            return (
              <div key={i} className="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1.5fr_1fr_1fr_1fr_auto]">
                <Select value={c.chargeType} onChange={upd("chargeType")} options={options(meta?.chargeTypes?.filter((t) => t !== "RENT" && t !== "MAINTENANCE") || ["PARKING", "UTILITIES", "OTHER"])} />
                <Input placeholder="Name" value={c.label} onChange={upd("label")} />
                <Input type="number" placeholder="₹" value={c.amount} onChange={upd("amount")} />
                <Select value={c.frequency} onChange={upd("frequency")} options={options(meta?.chargeFrequencies || ["MONTHLY", "ONE_TIME"])} />
                <Input type="date" value={c.dueDate || ""} onChange={upd("dueDate")} />
                <Btn aria-label="Remove" onClick={() => setForm((f) => ({ ...f, otherCharges: f.otherCharges.filter((_, j) => j !== i) }))}><Trash2 size={14} /></Btn>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextArea label="Renewal terms" value={form.renewalTerms} onChange={set("renewalTerms")} />
          <TextArea label="Termination terms" value={form.terminationTerms} onChange={set("terminationTerms")} />
        </div>
        {editing ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input label="Notice received" type="date" value={form.noticeReceivedDate} onChange={set("noticeReceivedDate")} />
            <Input label="Notice period ends" type="date" value={form.noticeExpiryDate} onChange={set("noticeExpiryDate")} />
            <Input label="Vacating date" type="date" value={form.vacatingDate} onChange={set("vacatingDate")} />
            <TextArea label="Handover / close-out notes" className="sm:col-span-3" value={form.closeOutNotes} onChange={set("closeOutNotes")} />
            <Input label="What changed (amendment note)" className="sm:col-span-3" value={amendmentNote} onChange={(e) => setAmendmentNote(e.target.value)} />
          </div>
        ) : null}
        <DocumentSlots title="Agreement documents" types={AGREEMENT_DOC_TYPES} value={docs} onChange={setDocs} extraLabel="Document name" onError={setError} />
        {editing ? <p className="text-[12px]" style={FNT}>Saving rebuilds only future, untouched rows of the schedule. Paid, part-paid, promised, disputed and past rows stay exactly as they are.</p> : null}
        <ErrorLine message={error} />
      </div>
    </Modal>
  );
};

/* Tenant entity with its contacts; several signatories are separate people (2.4). */
export const TenantDialog = ({ tenant, onClose, onSaved }) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState(() => ({ legalName: "", tradeName: "", entityType: "COMPANY", businessAddress: "", registeredAddress: "", pan: "", gstin: "", cin: "", llpin: "", tan: "", notes: "", contacts: [{ role: "PRIMARY", name: "", designation: "", phone: "", email: "" }, { role: "ESCALATION", name: "", designation: "", phone: "", email: "" }], ...(tenant || {}) }));
  const [error, setError] = useState("");
  const [dupConfirm, setDupConfirm] = useState(false);
  const [docs, setDocs] = useState({});
  const entityItems = useEntityItems(form.entityType);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setC = (i, k) => (e) => setForm((f) => ({ ...f, contacts: f.contacts.map((c, j) => (j === i ? { ...c, [k]: e.target.value } : c)) }));
  const save = async () => {
    try {
      const body = { ...form, contacts: form.contacts.filter((c) => c.name.trim()), confirmDuplicate: dupConfirm };
      ["_id", "companyId", "tenantCode", "createdBy", "createdAt", "updatedAt", "__v"].forEach((k) => delete body[k]);
      const out = tenant?._id ? await updateTenant(tenant._id, body) : await createTenant(body);
      const failed = hasPicked(docs) ? await attachTenantDocs(out.tenant._id, docs) : [];
      if (failed.length) { setError(`Tenant saved, but these files could not be attached: ${failed.join(", ")}. Add them on the office's Documents tab.`); return; }
      onSaved(out.tenant); onClose();
    } catch (e) {
      if (e.response?.status === 409) setDupConfirm(true);
      setError(toErrorMessage(e, "Could not save the tenant"));
    }
  };
  return (
    <Modal width={820} title={tenant?._id ? `Edit ${tenant.legalName}` : "Add tenant"} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save}>{dupConfirm ? "It's a different entity – save" : "Save tenant"}</Btn></>}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input label="Legal name (as on the agreement)" className="sm:col-span-2" value={form.legalName} onChange={set("legalName")} />
          <Select label="Entity type" value={form.entityType} onChange={set("entityType")} options={options(meta?.entityTypes || ["COMPANY"])} />
          <Input label="Trade / brand name" value={form.tradeName} onChange={set("tradeName")} />
          <Input label="PAN" value={form.pan} onChange={set("pan")} />
          <Input label="GSTIN" value={form.gstin} onChange={set("gstin")} />
          {form.entityType === "COMPANY" ? <Input label="CIN" value={form.cin} onChange={set("cin")} /> : null}
          {form.entityType === "LLP" ? <Input label="LLPIN" value={form.llpin} onChange={set("llpin")} /> : null}
          <Input label="TAN" value={form.tan} onChange={set("tan")} />
          <Input label="Business address" className="sm:col-span-3" value={form.businessAddress} onChange={set("businessAddress")} />
          <Input label="Registered address" className="sm:col-span-3" value={form.registeredAddress} onChange={set("registeredAddress")} />
        </div>
        <div className="rounded-2xl p-3" style={field}>
          <div className="mb-2 flex items-center gap-2"><Label>Contacts (contact person, escalation contact, and each signing authority separately)</Label>
            <Btn className="ml-auto" onClick={() => setForm((f) => ({ ...f, contacts: [...f.contacts, { role: "SIGNATORY", name: "", designation: "", phone: "", email: "" }] }))}><Plus size={14} /> Add</Btn>
          </div>
          {form.contacts.map((c, i) => (
            <div key={c._id || i} className="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1.4fr_1fr_1fr_1.3fr_auto]">
              <Select value={c.role} onChange={setC(i, "role")} options={options(meta?.tenantContactRoles || ["PRIMARY", "SIGNATORY"], (r) => ({ PRIMARY: "Primary", SIGNATORY: "Signing authority", ACCOUNTS: "Accounts / billing", TDS: "TDS / compliance", FACILITY: "Facility / admin", NOTICE: "Legal notices", ESCALATION: "Escalation contact", OTHER: "Other" }[r] || titleCase(r)))} />
              <Input placeholder="Name" value={c.name} onChange={setC(i, "name")} />
              <Input placeholder="Designation" value={c.designation || ""} onChange={setC(i, "designation")} />
              <Input placeholder="Phone" value={c.phone || ""} onChange={setC(i, "phone")} />
              <Input placeholder="Email" value={c.email || ""} onChange={setC(i, "email")} />
              <Btn aria-label="Remove" onClick={() => setForm((f) => ({ ...f, contacts: f.contacts.filter((_, j) => j !== i) }))}><Trash2 size={14} /></Btn>
            </div>
          ))}
        </div>
        <TextArea label="Notes" value={form.notes} onChange={set("notes")} />
        <DocumentSlots title="Company documents" slots={entityItems} value={docs} onChange={setDocs} onError={setError} />
        <p className="text-[11.5px]" style={FNT}>Signing authority papers (Aadhaar, PAN, photo) are uploaded per person on the office's Documents tab, once the signatory is saved.</p>
        <ErrorLine message={error} />
      </div>
    </Modal>
  );
};

/* Pick an existing tenant, or add one. */
export const TenantPicker = ({ onPick, onClose }) => {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  useEffect(() => { listTenants().then((d) => setRows(d.tenants || [])).catch(() => {}); }, []);
  if (adding) return <TenantDialog onClose={() => setAdding(false)} onSaved={(t) => onPick(t)} />;
  const shown = rows.filter((t) => `${t.legalName} ${t.tradeName} ${t.tenantCode}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal title="Choose tenant" onClose={onClose} footer={<Btn tone="primary" onClick={() => setAdding(true)}><Plus size={14} /> New tenant</Btn>}>
      <Input placeholder="Search tenant" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-2 flex flex-col">
        {shown.map((t) => (
          <button key={t._id} type="button" onClick={() => onPick(t)} className="py-2 text-left text-[13px]" style={{ borderTop: "1px solid var(--g-div)" }}>
            <b>{t.legalName}</b> <span style={MUT}>{[t.tenantCode, titleCase(t.entityType), t.tradeName].filter(Boolean).join(" · ")}</span>
          </button>
        ))}
        {!shown.length ? <div className="py-3 text-[13px]" style={FNT}>No tenant yet</div> : null}
      </div>
    </Modal>
  );
};

/*
 * Record money received or paid (2.5): one transfer can be split across
 * several items, with cash and TDS kept apart. Anything not allocated now
 * stays on the payment as unallocated and can be allocated later.
 */
export const PaymentDialog = ({ officeId, direction, obligations = [], transaction, onClose, onSaved }) => {
  const meta = useEnterpriseMeta();
  const open = useMemo(() => obligations.filter((o) => o.direction === direction && o.balance > 0).sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate)), [obligations, direction]);
  const [form, setForm] = useState({ date: isoDate(new Date()), amount: "", tdsAmount: "", mode: "BANK_TRANSFER", reference: "", bankReference: "", tdsCertificateRef: "", notes: "" });
  const [alloc, setAlloc] = useState({});
  const [files, setFiles] = useState([]);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const available = transaction ? { cash: transaction.unallocatedCash, tds: transaction.unallocatedTds } : { cash: Number(form.amount) || 0, tds: Number(form.tdsAmount) || 0 };
  const used = Object.values(alloc).reduce((a, x) => ({ cash: a.cash + (Number(x.cash) || 0), tds: a.tds + (Number(x.tds) || 0) }), { cash: 0, tds: 0 });
  const autoFill = () => {
    let cash = available.cash; let tds = available.tds; const next = {};
    open.forEach((o) => {
      if (cash <= 0 && tds <= 0) return;
      const t = Math.min(tds, Math.max(0, (o.tdsExpected || 0) - (o.paidTds || 0)), o.balance);
      const c = Math.min(cash, o.balance - t);
      if (c > 0 || t > 0) next[o._id] = { cash: Math.round(c * 100) / 100, tds: Math.round(t * 100) / 100 };
      cash -= c; tds -= t;
    });
    setAlloc(next);
  };
  const save = async () => {
    setError("");
    const allocations = Object.entries(alloc).map(([obligationId, a]) => ({ obligationId, cash: Number(a.cash) || 0, tds: Number(a.tds) || 0 })).filter((a) => a.cash > 0 || a.tds > 0);
    try {
      const out = transaction ? await allocatePayment(transaction._id, { allocations }) : await recordPayment(officeId, { ...form, direction, amount: Number(form.amount) || 0, tdsAmount: Number(form.tdsAmount) || 0, allocations, attachments: files });
      onSaved(out.transaction); onClose();
    } catch (e) { setError(toErrorMessage(e, "Could not save the payment")); }
  };
  const isPay = direction === "PAYABLE";
  return (
    <Modal width={860} title={transaction ? "Allocate the rest of this payment" : isPay ? "Record payment to landlord" : "Record money received from tenant"} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save}>Save</Btn></>}>
      <div className="flex flex-col gap-3">
        {!transaction ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Input label="Date" type="date" value={form.date} onChange={set("date")} />
            <Input label={isPay ? "Cash paid (₹)" : "Cash received (₹)"} type="number" value={form.amount} onChange={set("amount")} />
            <Input label={isPay ? "TDS we deducted (₹)" : "TDS tenant deducted (₹)"} type="number" value={form.tdsAmount} onChange={set("tdsAmount")} />
            <Select label="Mode" value={form.mode} onChange={set("mode")} options={options(meta?.paymentModes || ["BANK_TRANSFER"])} />
            <Input label="Reference" value={form.reference} onChange={set("reference")} />
            <Input label="Bank / UTR ref." value={form.bankReference} onChange={set("bankReference")} />
            <Input label="TDS certificate ref." value={form.tdsCertificateRef} onChange={set("tdsCertificateRef")} />
            <Input label="Notes" value={form.notes} onChange={set("notes")} />
            <PendingFiles files={files} setFiles={setFiles} onError={setError} label={isPay ? "Payment proof / bank advice" : "Receipt / bank advice"} />
          </div>
        ) : <div className="text-[13px]">Unallocated: <b>{money(transaction.unallocatedCash)}</b> cash, <b>{money(transaction.unallocatedTds)}</b> TDS</div>}
        <div className="flex flex-wrap items-center gap-2">
          <Label>Settle these items</Label>
          <Btn className="ml-auto" onClick={autoFill}>Fill oldest first</Btn>
        </div>
        <div className="max-h-[42vh] overflow-y-auto rounded-xl" style={field}>
          {open.length ? open.map((o) => (
            <div key={o._id} className="grid grid-cols-2 items-center gap-2 px-3 py-2 text-[13px] sm:grid-cols-[2fr_1fr_1fr_1fr]" style={{ borderTop: "1px solid var(--g-div)" }}>
              <span><b>{o.label || titleCase(o.chargeType)}</b> <span style={MUT}>due {new Date(o.dueDate).toLocaleDateString("en-IN")} · balance {money(o.balance)}{o.daysOverdue ? ` · ${o.daysOverdue} days late` : ""}</span></span>
              <span className="text-[12px]" style={FNT}>TDS expected {money(o.tdsExpected)}</span>
              <Input type="number" placeholder="Cash" value={alloc[o._id]?.cash ?? ""} onChange={(e) => setAlloc((a) => ({ ...a, [o._id]: { ...a[o._id], cash: e.target.value } }))} />
              <Input type="number" placeholder="TDS" value={alloc[o._id]?.tds ?? ""} onChange={(e) => setAlloc((a) => ({ ...a, [o._id]: { ...a[o._id], tds: e.target.value } }))} />
            </div>
          )) : <div className="px-3 py-3 text-[13px]" style={FNT}>Nothing outstanding on this side</div>}
        </div>
        <div className="text-[12.5px]" style={MUT}>Allocated {money(used.cash)} cash of {money(available.cash)} · {money(used.tds)} TDS of {money(available.tds)}. Anything left stays unallocated on the payment.</div>
        <ErrorLine message={error} />
      </div>
    </Modal>
  );
};

/* Promise, follow-up, dispute or adjustment on one item. */
export const ObligationActionDialog = ({ obligation, action, onClose, onSaved }) => {
  const [form, setForm] = useState({ promisedDate: "", amount: "", note: "", nextFollowUpAt: "", reason: obligation.disputeReason || "", kind: "ADJUSTMENT" });
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const titles = { promise: "Promise to pay", followup: "Follow-up", dispute: obligation.disputed ? "Close dispute" : "Mark disputed", adjust: "Waive or adjust" };
  const save = async () => {
    try {
      if (action === "promise") await addPromise(obligation._id, { promisedDate: form.promisedDate, amount: num(form.amount), note: form.note });
      if (action === "followup") await addFollowUp(obligation._id, { note: form.note, nextFollowUpAt: form.nextFollowUpAt });
      if (action === "dispute") await setDispute(obligation._id, { disputed: !obligation.disputed, reason: form.reason });
      if (action === "adjust") await addAdjustment(obligation._id, { amount: num(form.amount), reason: form.reason, kind: form.kind });
      onSaved(); onClose();
    } catch (e) { setError(toErrorMessage(e, "Could not save")); }
  };
  return (
    <Modal title={`${titles[action]} · ${obligation.label || titleCase(obligation.chargeType)}`} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save}>Save</Btn></>}>
      <div className="flex flex-col gap-3">
        <div className="text-[13px]" style={MUT}>Balance {money(obligation.balance)} · due {new Date(obligation.dueDate).toLocaleDateString("en-IN")}</div>
        {action === "promise" ? <><Input label="Promised date" type="date" value={form.promisedDate} onChange={set("promisedDate")} /><Input label="Promised amount" type="number" value={form.amount} onChange={set("amount")} /><Input label="Note" value={form.note} onChange={set("note")} /><p className="text-[12px]" style={FNT}>A promise is a follow-up, not a payment. The balance stays until money is recorded.</p></> : null}
        {action === "followup" ? <><TextArea label="What happened" value={form.note} onChange={set("note")} /><Input label="Next follow-up" type="date" value={form.nextFollowUpAt} onChange={set("nextFollowUpAt")} /></> : null}
        {action === "dispute" && !obligation.disputed ? <TextArea label="What is disputed" value={form.reason} onChange={set("reason")} /> : null}
        {action === "adjust" ? <><Select label="Kind" value={form.kind} onChange={set("kind")} options={[{ value: "ADJUSTMENT", label: "Adjustment" }, { value: "WAIVER", label: "Waiver" }]} /><Input label="Amount" type="number" value={form.amount} onChange={set("amount")} /><TextArea label="Reason (kept for audit)" value={form.reason} onChange={set("reason")} /></> : null}
        <ErrorLine message={error} />
      </div>
    </Modal>
  );
};

/* A one-off charge, or an actual-cost bill (e.g. landlord's maintenance at actuals). */
export const ChargeDialog = ({ officeId, direction, agreementId, onClose, onSaved }) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState({ chargeType: "MAINTENANCE", label: "", dueDate: "", gross: "", gstPercent: "", tdsExpected: "", billReference: "", notes: "" });
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async () => {
    try { await createObligation(officeId, { ...form, direction, agreementId, gross: num(form.gross), gstPercent: num(form.gstPercent), tdsExpected: num(form.tdsExpected) }); onSaved(); onClose(); }
    catch (e) { setError(toErrorMessage(e, "Could not save")); }
  };
  return (
    <Modal title={direction === "PAYABLE" ? "Add landlord bill / charge" : "Add tenant charge"} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save}>Save</Btn></>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select label="Type" value={form.chargeType} onChange={set("chargeType")} options={options(meta?.chargeTypes || [])} />
        <Input label="Name" value={form.label} onChange={set("label")} placeholder="e.g. CAM Oct 2026 (actuals)" />
        <Input label="Due date" type="date" value={form.dueDate} onChange={set("dueDate")} />
        <Input label="Amount before tax (₹)" type="number" value={form.gross} onChange={set("gross")} />
        <Input label="GST %" hint="(blank = none)" type="number" value={form.gstPercent} onChange={set("gstPercent")} />
        <Input label="TDS expected (₹)" type="number" value={form.tdsExpected} onChange={set("tdsExpected")} />
        <Input label="Bill reference" value={form.billReference} onChange={set("billReference")} />
        <Input label="Notes" value={form.notes} onChange={set("notes")} />
      </div>
      <div className="mt-3"><ErrorLine message={error} /></div>
    </Modal>
  );
};

/*
 * Deposit entry (2.8), fit-out expense (2.9), registration / stamp duty (4.5),
 * electricity bill (5.2) or a TDS / GST record (6.2, 7).
 */
const LEDGER_TITLES = { DEPOSIT: "Deposit entry", EXPENSE: "Fit-out expense", AGREEMENT_EXPENSE: "Registration / agreement expense", ELECTRICITY: "Electricity bill", TAX: "TDS / GST record" };
export const LedgerDialog = ({ officeId, kind, side, agreementId, defaults = {}, onClose, onSaved }) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState({ entryType: side === "OWNER" ? "PAID" : "COLLECTED", date: isoDate(new Date()), amount: "", amountPaid: "", category: "CIVIL", vendor: "", reference: "", reason: "", expectedSettlementDate: "", warrantyUntil: "", notes: "",
    side: side || "OWNER", expenseType: "REGISTRATION", paymentDate: "", billingMonth: isoDate(new Date()).slice(0, 7), dueDate: "", provider: "", portalAmount: "",
    taxType: "TDS", taxStatus: "PENDING", financialYear: currentFinancialYear(), period: "", baseAmount: "", rate: "", ...defaults });
  const [error, setError] = useState("");
  const [files, setFiles] = useState([]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const types = (meta?.depositEntryTypes || []).filter((t) => (side === "OWNER" ? t !== "COLLECTED" : t !== "PAID"));
  const other = ["AGREEMENT_EXPENSE", "ELECTRICITY", "TAX"].includes(kind);
  const save = async () => {
    try {
      const sideNow = kind === "DEPOSIT" ? side : other && kind !== "ELECTRICITY" ? form.side : side;
      await addLedgerEntry(officeId, {
        ...form, kind, side: sideNow, agreementId: kind === "DEPOSIT" ? agreementId : undefined,
        amount: num(form.amount), amountPaid: num(form.amountPaid), portalAmount: num(form.portalAmount), baseAmount: num(form.baseAmount), rate: num(form.rate),
        billingMonth: form.billingMonth ? `${form.billingMonth}-01` : "", attachments: files,
      });
      onSaved(); onClose();
    } catch (e) { setError(toErrorMessage(e, "Could not save")); }
  };
  if (other) {
    return (
      <Modal title={LEDGER_TITLES[kind]} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save}>Save</Btn></>}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {kind !== "ELECTRICITY" ? <Select label={kind === "TAX" ? "Side" : "Agreement"} value={form.side} onChange={set("side")} options={[{ value: "OWNER", label: kind === "TAX" ? "Landlord side (we deduct / pay)" : "Landlord agreement" }, { value: "TENANT", label: kind === "TAX" ? "Tenant side (tenant deducts / we collect)" : "Tenant agreement" }]} /> : null}
          {kind === "AGREEMENT_EXPENSE" ? <Select label="Expense" value={form.expenseType} onChange={set("expenseType")} options={(meta?.agreementExpenseTypes || ["REGISTRATION", "STAMP_DUTY", "LEGAL_FEES", "OTHER"]).map((v) => ({ value: v, label: { REGISTRATION: "Registration charges", STAMP_DUTY: "Stamp duty", LEGAL_FEES: "Legal / drafting fees", OTHER: "Other" }[v] || titleCase(v) }))} /> : null}
          {kind === "ELECTRICITY" ? <><Input label="Billing month" type="month" value={form.billingMonth} onChange={set("billingMonth")} /><Input label="Provider / billed by" value={form.provider} onChange={set("provider")} /></> : null}
          {kind === "TAX" ? <>
            <Select label="Tax" value={form.taxType} onChange={set("taxType")} options={(meta?.taxTypes || ["TDS", "GST"]).map((v) => ({ value: v, label: v }))} />
            <Input label="Financial year" value={form.financialYear} onChange={set("financialYear")} placeholder="2026-27" />
            <Select label="Quarter or month" value={form.period} onChange={set("period")} placeholder="Choose" options={taxPeriodOptions(form.financialYear)} />
            <Input label="Taxable amount (₹)" type="number" value={form.baseAmount} onChange={set("baseAmount")} />
            <Input label="Rate %" type="number" value={form.rate} onChange={set("rate")} hint="(as confirmed by the accountant)" />
            <Select label="Status" value={form.taxStatus} onChange={set("taxStatus")} options={(meta?.taxStatuses || ["PENDING"]).map((v) => ({ value: v, label: titleCase(v) }))} />
          </> : null}
          <Input label={kind === "ELECTRICITY" ? "Bill date" : "Date"} type="date" value={form.date} onChange={set("date")} />
          <Input label={kind === "TAX" ? `${form.taxType} amount (₹)` : kind === "ELECTRICITY" ? "Bill amount (₹)" : "Amount (₹)"} type="number" value={form.amount} onChange={set("amount")} />
          {kind === "ELECTRICITY" ? <><Input label="Due date" type="date" value={form.dueDate} onChange={set("dueDate")} /><Input label="Amount on the electricity board portal (₹)" hint="(IVRS check)" type="number" value={form.portalAmount} onChange={set("portalAmount")} /></> : null}
          {kind !== "TAX" ? <Input label="Paid so far (₹)" hint={kind === "AGREEMENT_EXPENSE" ? "(blank = paid in full)" : undefined} type="number" value={form.amountPaid} onChange={set("amountPaid")} /> : null}
          <Input label={kind === "TAX" ? "Deposit / payment date" : "Payment date"} type="date" value={form.paymentDate} onChange={set("paymentDate")} />
          <Input label={kind === "TAX" ? "Challan / certificate no." : "Reference"} value={form.reference} onChange={set("reference")} />
          <Input label="Notes" value={form.notes} onChange={set("notes")} />
          <PendingFiles files={files} setFiles={setFiles} onError={setError} label={kind === "TAX" ? "Challan / TDS certificate / GST invoice" : kind === "ELECTRICITY" ? "Bill / receipt" : "Receipt / proof"} />
        </div>
        <div className="mt-3"><ErrorLine message={error} /></div>
      </Modal>
    );
  }
  return (
    <Modal title={kind === "DEPOSIT" ? `${side === "OWNER" ? "Landlord" : "Tenant"} deposit entry` : "Fit-out expense"} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save}>Save</Btn></>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {kind === "DEPOSIT" ? <Select label="Entry" value={form.entryType} onChange={set("entryType")} options={types.map((t) => ({ value: t, label: { REQUIRED: "Amount required", PAID: "Paid to landlord", COLLECTED: "Collected from tenant", REFUND: "Refund", DEDUCTION: "Deduction", ADJUSTMENT: "Adjustment" }[t] || titleCase(t) }))} /> : <Select label="Category" value={form.category} onChange={set("category")} options={options(meta?.expenseCategories || [])} />}
        <Input label="Date" type="date" value={form.date} onChange={set("date")} />
        <Input label={kind === "EXPENSE" ? "Bill amount (₹)" : "Amount (₹)"} type="number" value={form.amount} onChange={set("amount")} />
        {kind === "EXPENSE" ? <><Input label="Paid to vendor so far (₹)" type="number" value={form.amountPaid} onChange={set("amountPaid")} /><Input label="Vendor" value={form.vendor} onChange={set("vendor")} /><Input label="Warranty until" type="date" value={form.warrantyUntil} onChange={set("warrantyUntil")} /></> : null}
        {kind === "DEPOSIT" && ["DEDUCTION", "ADJUSTMENT"].includes(form.entryType) ? <Input label="Reason" value={form.reason} onChange={set("reason")} /> : null}
        {kind === "DEPOSIT" ? <Input label="Expected settlement date" type="date" value={form.expectedSettlementDate} onChange={set("expectedSettlementDate")} /> : null}
        <Input label="Reference" value={form.reference} onChange={set("reference")} />
        <Input label="Notes" value={form.notes} onChange={set("notes")} />
        <PendingFiles files={files} setFiles={setFiles} onError={setError} label={kind === "EXPENSE" ? "Vendor invoice / receipt" : "Receipt / proof"} />
      </div>
      <div className="mt-3"><ErrorLine message={error} /></div>
    </Modal>
  );
};

/*
 * Record a notice period (11): start date and length; the expected vacating
 * date is worked out (and can be corrected to what was agreed). On the start
 * date the tenant and office move to Notice Period and an alert goes out.
 */
export const NoticeDialog = ({ agreement, onClose, onSaved }) => {
  const [form, setForm] = useState({ activationDate: isoDate(new Date()), unit: agreement?.noticePeriodMonths ? "months" : "days", length: agreement?.noticePeriodMonths || 30, expectedVacatingDate: "", givenBy: agreement?.side === "OWNER" ? "LANDLORD" : "TENANT", remarks: "" });
  const [file, setFile] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value, ...(["activationDate", "unit", "length"].includes(k) ? { expectedVacatingDate: "" } : {}) }));
  const worked = noticeEndDate(form.activationDate, form.unit === "months" ? { months: Number(form.length) } : { days: Number(form.length) });
  const expected = form.expectedVacatingDate || worked;
  const save = async () => {
    setSaving(true); setError("");
    try {
      const out = await recordNotice(agreement._id, {
        activationDate: form.activationDate, ...(form.unit === "months" ? { durationMonths: Number(form.length) } : { durationDays: Number(form.length) }),
        expectedVacatingDate: form.expectedVacatingDate || undefined, givenBy: form.givenBy, remarks: form.remarks,
        documentUrl: file?.url, documentName: file?.name,
      });
      onSaved(out); onClose();
    } catch (e) { setError(toErrorMessage(e, "Could not record the notice")); }
    finally { setSaving(false); }
  };
  return <Modal title={`Record notice · ${agreement?.agreementCode || ""}`} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" disabled={saving || !form.activationDate || !expected} onClick={save}><BellRing size={14} /> Save notice</Btn></>}>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Input label="Notice activation date" type="date" value={form.activationDate} onChange={set("activationDate")} />
      <Select label="Notice given by" value={form.givenBy} onChange={set("givenBy")} options={[{ value: "TENANT", label: "Tenant" }, { value: "COMPANY", label: "The Office On Rent" }, { value: "LANDLORD", label: "Landlord" }]} />
      <Input label="Notice duration" type="number" min="1" value={form.length} onChange={set("length")} />
      <Select label="In" value={form.unit} onChange={set("unit")} options={[{ value: "months", label: "Months" }, { value: "days", label: "Days" }]} />
      <Input label="Expected vacating date" hint={form.expectedVacatingDate ? "(changed by hand)" : "(worked out)"} type="date" value={expected} onChange={set("expectedVacatingDate")} />
      <div className="flex items-end"><FilePickButton label={file ? `Notice: ${file.name}` : "Attach notice letter"} onError={setError} onUploaded={async (f) => setFile(f)} /></div>
      <TextArea label="Remarks" className="sm:col-span-2" value={form.remarks} onChange={set("remarks")} />
      <p className="text-[12px] sm:col-span-2" style={FNT}>From {form.activationDate ? fmtDate(form.activationDate) : "the start date"} the agreement shows as on notice, the office as Notice Period and as an upcoming vacancy; the assigned employee and management get an alert that day.</p>
      <div className="sm:col-span-2"><ErrorLine message={error} /></div>
    </div>
  </Modal>;
};

/*
 * End the current tenant's occupancy (12.1). The tenant, agreement,
 * documents, payments and deposits are kept as history; only future unbilled
 * rent after the last billable date is dropped.
 */
export const EndOccupancyDialog = ({ office, agreement, tenant, onClose, onSaved }) => {
  const meta = useEnterpriseMeta();
  const expected = isoDate(agreement?.notice?.expectedVacatingDate || agreement?.noticeExpiryDate || new Date());
  const today = isoDate(new Date());
  const [form, setForm] = useState({ vacatingDate: expected < today ? expected : today, billingEndDate: "", reason: "", nextStatus: "READY_VACANT", closeOutNotes: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async () => {
    setSaving(true); setError("");
    try { onSaved(await endOccupancy(office._id, { ...form, billingEndDate: form.billingEndDate || undefined })); onClose(); }
    catch (e) { setError(toErrorMessage(e, "Could not end the occupancy")); }
    finally { setSaving(false); }
  };
  return <Modal title={`End occupancy · ${tenant?.legalName || ""}`} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" disabled={saving || !form.vacatingDate} onClick={save}><LogOut size={14} /> End occupancy</Btn></>}>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Input label="Vacating date" hint="(today or earlier)" type="date" max={today} value={form.vacatingDate} onChange={set("vacatingDate")} />
      <Input label="Last billable date" hint="(blank = vacating date)" type="date" value={form.billingEndDate} onChange={set("billingEndDate")} />
      <Select label="Office status after" value={form.nextStatus} onChange={set("nextStatus")} options={statusOptions((meta?.operationalStatuses || ["READY_VACANT"]).filter((s2) => !["OCCUPIED", "NOTICE_EXIT", "TENANT_ONBOARDING"].includes(s2)))} />
      <Input label="Reason" value={form.reason} onChange={set("reason")} placeholder="Notice served / lease expired / moved out" />
      <TextArea label="Handover / close-out notes" className="sm:col-span-2" value={form.closeOutNotes} onChange={set("closeOutNotes")} />
      <p className="text-[12px] sm:col-span-2" style={FNT}>{tenant?.legalName || "The tenant"}'s record, agreement {agreement?.agreementCode}, documents, payments, deposits and TDS / GST stay in the office's occupancy history. Deposit refunds are recorded on the Deposits tab. You can then add the next tenant.</p>
      <div className="sm:col-span-2"><ErrorLine message={error} /></div>
    </div>
  </Modal>;
};

/*
 * Landlord KYC (3): PAN, Aadhaar and the company documents from the company
 * checklist for the owner's entity type, plus any number of extra company
 * files. Only users allowed to download client documents can open them; each
 * upload, review and download is logged.
 */
const KYC_TONE = { PENDING: "mute", UPLOADED: "info", UNDER_REVIEW: "warn", VERIFIED: "ok", REJECTED: "bad", NOT_APPLICABLE: "mute" };
export const OwnerKycPanel = ({ owner, canManage, canDownload }) => {
  const [kyc, setKyc] = useState(null);
  const [error, setError] = useState("");
  const [label, setLabel] = useState("");
  const [openHistory, setOpenHistory] = useState("");
  const [lease, setLease] = useState({});
  const load = () => getOwnerKyc(owner._id).then(setKyc).catch((e) => setError(toErrorMessage(e, "Could not load KYC")));
  useEffect(() => { load(); }, [owner._id]); // eslint-disable-line react-hooks/exhaustive-deps
  const upload = (row) => async (file) => { await uploadEnterpriseDocument({ scope: "OWNER", ownerId: owner._id, checklistKey: row?.key || "", label: row?.label || label, category: "KYC", url: file.url, name: file.name }); setLabel(""); load(); };
  const review = async (doc, status, row) => {
    const notes = ["REJECTED", "NOT_APPLICABLE"].includes(status) ? window.prompt(status === "REJECTED" ? "Why is it rejected?" : "Why is it not applicable?", "") : "";
    if (notes === null) return;
    try { await reviewEnterpriseDocument(doc?._id, { status, notes, row: row ? { scope: "OWNER", ownerId: owner._id, checklistKey: row.key, label: row.label } : null }); load(); }
    catch (e) { setError(toErrorMessage(e)); }
  };
  if (!kyc) return <div className="text-[13px]" style={FNT}>{error || "Loading KYC…"}</div>;
  // Audit trail of one document: every version and every review, with who and when (3).
  const history = (doc) => (openHistory === String(doc?._id) ? <div className="w-full rounded-xl px-3 py-2 text-[12px]" style={field}>
    {(doc.versions || []).map((v, i) => <div key={`v${i}`}>{fmtDate(v.uploadedAt)} · {v.uploadedByName || "–"} uploaded version {i + 1}{v.name ? ` (${v.name})` : ""}</div>)}
    {(doc.history || []).filter((h) => !/^Version \d+ uploaded$/.test(h.change || "")).map((h, i) => <div key={`h${i}`}>{fmtDate(h.at)} · {h.byName || "–"} · {h.change}</div>)}
    {doc.reviewedByName ? <div>Last reviewed by {doc.reviewedByName} on {fmtDate(doc.reviewedAt)}</div> : null}
  </div> : null);
  const line = (row, doc) => {
    const latest = doc?.versions?.[doc.versions.length - 1];
    const status = doc?.status || "PENDING";
    return <div key={row?.key || doc._id} className="flex flex-wrap items-center gap-2 py-2 text-[13px]" style={{ borderTop: "1px solid var(--g-div)" }}>
      <div className="min-w-[180px] flex-1"><b>{row?.label || doc.label}</b>{row && !row.required ? <span style={FNT}> (optional)</span> : null}{doc?.category && !row ? <span className="text-[12px]" style={FNT}> · {titleCase(doc.category)}</span> : null}{doc?.notes ? <div className="text-[12px]" style={MUT}>{doc.notes}</div> : null}</div>
      <Tag tone={KYC_TONE[status]}>{titleCase(status)}</Tag>
      {latest ? (canDownload && latest.url ? <a href={latest.url} target="_blank" rel="noreferrer" className="text-[12.5px] font-semibold" style={{ color: "var(--g-b)" }}>Open v{doc.versions.length}</a> : <span className="text-[12px]" style={FNT}>v{doc.versions.length} · restricted</span>) : null}
      {doc ? <Btn onClick={() => setOpenHistory((x) => (x === String(doc._id) ? "" : String(doc._id)))}>History</Btn> : null}
      <FilePickButton label={latest ? "New version" : "Upload"} onError={setError} onUploaded={doc && !row ? async (file) => { await uploadEnterpriseDocument({ documentId: doc._id, scope: doc.scope || "OWNER", ownerId: doc.scope === "AGREEMENT" ? undefined : owner._id, officeId: doc.officeId || undefined, url: file.url, name: file.name }); load(); } : upload(row)} />
      {canManage && latest && status !== "VERIFIED" ? <Btn onClick={() => review(doc, "VERIFIED")}>Verify</Btn> : null}
      {canManage && latest && status !== "REJECTED" ? <Btn onClick={() => review(doc, "REJECTED")}>Reject</Btn> : null}
      {canManage && row && !latest && status !== "NOT_APPLICABLE" ? <Btn onClick={() => review(null, "NOT_APPLICABLE", row)}>N/A</Btn> : null}
      {doc ? history(doc) : null}
    </div>;
  };
  const uploadLease = (a) => async (file) => {
    const form = lease[a._id] || {};
    const type = form.type || "LEASE_DEED";
    await uploadEnterpriseDocument({ scope: "AGREEMENT", agreementId: a._id, officeId: a.officeId, label: form.label?.trim() || AGREEMENT_DOC_TYPES.find((t) => t.value === type)?.label || file.name, category: type, url: file.url, name: file.name });
    setLease((x) => ({ ...x, [a._id]: { type } }));
    load();
  };
  return <div>
    <div className="mb-2 flex flex-wrap items-center gap-2 text-[12.5px]" style={MUT}><ShieldCheck size={14} /> {kyc.verified}/{kyc.required} required verified · {titleCase(kyc.entityType)} owner · company documents follow the company checklist for this entity type</div>
    {kyc.rows.map((r) => line(r, r.document))}
    {(kyc.extraDocuments || []).map((d) => line(null, d))}
    <div className="mt-2 flex flex-wrap items-end gap-2" style={{ borderTop: "1px solid var(--g-div)", paddingTop: 8 }}>
      <Input label="Other company document" placeholder="e.g. Board resolution, MOA, GST certificate" value={label} onChange={(e) => setLabel(e.target.value)} />
      <FilePickButton label="Upload" disabled={!label.trim()} onError={setError} onUploaded={upload(null)} />
    </div>
    <div className="mt-4 text-[13px] font-semibold">Lease agreements · {(kyc.leaseAgreements || []).length}</div>
    <p className="text-[11.5px]" style={FNT}>The landlord lease agreement for each office, with any renewed or supplementary agreements.</p>
    {(kyc.leaseAgreements || []).length ? kyc.leaseAgreements.map((a) => <div key={a._id} className="mt-2 rounded-2xl p-3" style={field}>
      <div className="text-[13px]"><b>{a.agreementCode}</b> · {a.officeName || a.officeCode} · {titleCase(a.status)} · {fmtDate(a.commencementDate)} – {fmtDate(a.endDate)}</div>
      {(a.documents || []).map((d) => line(null, d))}
      {!(a.documents || []).length ? <div className="py-1 text-[12.5px]" style={FNT}>No agreement file yet</div> : null}
      <div className="mt-1 flex flex-wrap items-end gap-2">
        <div className="min-w-[170px]"><Select label="Type" value={lease[a._id]?.type || "LEASE_DEED"} onChange={(e) => setLease((x) => ({ ...x, [a._id]: { ...x[a._id], type: e.target.value } }))} options={AGREEMENT_DOC_TYPES} /></div>
        <div className="min-w-[200px] flex-1"><Input label="Name (optional)" placeholder="e.g. Renewal 2027, Supplementary deed" value={lease[a._id]?.label || ""} onChange={(e) => setLease((x) => ({ ...x, [a._id]: { ...x[a._id], label: e.target.value } }))} /></div>
        <FilePickButton label="Browse file" onError={setError} onUploaded={uploadLease(a)} />
      </div>
    </div>) : <div className="text-[12.5px]" style={FNT}>No lease with this landlord yet. Add the owner lease on an office; its files then show here.</div>}
    <p className="mt-2 text-[11.5px]" style={FNT}>Kept in the protected folder: only the Admin or users allowed to download client documents can open these, and every upload, review and download is logged.</p>
    <ErrorLine message={error} />
  </div>;
};

export const OwnerKycDialog = ({ owner, canManage, canDownload, onClose }) => <Modal width={820} title={`KYC · ${owner.name}`} onClose={onClose} footer={<Btn onClick={onClose}>Close</Btn>}>
  <OwnerKycPanel owner={owner} canManage={canManage} canDownload={canDownload} />
</Modal>;

/* Edit a building once (2.2): its name and address change on every unit in it. */
export const BuildingDialog = ({ building, onClose, onSaved }) => {
  const [form, setForm] = useState({ name: building.name || "", address: building.address || "" });
  const [error, setError] = useState("");
  const save = async () => {
    try { await updateEnterpriseBuilding(building._id, form); onSaved(); onClose(); }
    catch (e) { setError(toErrorMessage(e, "Could not save the building")); }
  };
  return <Modal title={`Edit building${building.buildingCode ? ` · ${building.buildingCode}` : ""}`} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save}>Save building</Btn></>}>
    <div className="flex flex-col gap-3">
      <Input label="Building name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
      <Input label="Building address" value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
      <p className="text-[12px]" style={FNT}>Changes {building.units?.length || 0} unit{building.units?.length === 1 ? "" : "s"} in this building: {(building.units || []).map((u) => u.unit || u.officeCode).join(", ")}. Each unit keeps its own unit number and office details.</p>
      <ErrorLine message={error} />
    </div>
  </Modal>;
};

/*
 * Manual IVRS check (5.3): what the electricity board's portal shows for the
 * office's IVRS / consumer number, typed in next to the building's bill so
 * the two can be compared. No public API exists for the board's bills.
 */
export const PortalCheckDialog = ({ bill, office, onClose, onSaved }) => {
  const [form, setForm] = useState({ portalAmount: bill.portalAmount ?? "", portalOutstanding: bill.portalOutstanding ?? "", portalBillingPeriod: bill.portalBillingPeriod || "", portalDueDate: isoDate(bill.portalDueDate), portalConsumerName: bill.portalConsumerName || "" });
  const [shot, setShot] = useState(null);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const e = office.electricity || {};
  const save = async () => {
    try {
      await updateLedgerEntry(bill._id, { ...form, portalAmount: num(form.portalAmount), portalOutstanding: num(form.portalOutstanding), portalDueDate: form.portalDueDate || null });
      if (shot) await addEnterpriseAttachment({ target: "ledger", id: bill._id, url: shot.url, name: shot.name });
      onSaved(); onClose();
    } catch (err) { setError(toErrorMessage(err, "Could not save the portal check")); }
  };
  const diff = form.portalAmount === "" ? null : (Number(bill.amount) || 0) - (Number(form.portalAmount) || 0);
  return <Modal title={`IVRS check · ${bill.billingMonth ? new Date(bill.billingMonth).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }) : "bill"}`} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save}>Save check</Btn></>}>
    <div className="flex flex-col gap-3">
      <div className="rounded-xl p-3 text-[13px]" style={field}>
        1. Open the board's bill page{e.portalUrl ? <> - <a href={e.portalUrl} target="_blank" rel="noreferrer" style={{ color: "var(--g-b)" }}>open it</a></> : " (save its address under Edit office → Electricity)"}.<br />
        2. Enter IVRS / consumer number <b>{e.consumerNumber || "– not saved on the office –"}</b> and fill the captcha.<br />
        3. Type what the portal shows below, and attach a screenshot.
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input label="Last bill amount on portal (₹)" type="number" value={form.portalAmount} onChange={set("portalAmount")} />
        <Input label="Outstanding on portal (₹)" type="number" value={form.portalOutstanding} onChange={set("portalOutstanding")} />
        <Input label="Billing period" placeholder="e.g. Oct 2026" value={form.portalBillingPeriod} onChange={set("portalBillingPeriod")} />
        <Input label="Due date on portal" type="date" value={form.portalDueDate} onChange={set("portalDueDate")} />
        <Input label="Consumer name on portal" className="sm:col-span-2" value={form.portalConsumerName} onChange={set("portalConsumerName")} />
      </div>
      <div className="text-[13px]">Building management billed <b>{money(bill.amount)}</b>{diff === null ? "" : Math.abs(diff) < 0.5 ? " - matches the portal." : <span style={{ color: "var(--g-warn)" }}> - {diff > 0 ? `${money(diff)} more` : `${money(-diff)} less`} than the portal.</span>}</div>
      <div><FilePickButton label={shot ? `Screenshot: ${shot.name}` : "Attach portal screenshot"} onError={setError} onUploaded={async (f) => setShot(f)} /></div>
      <ErrorLine message={error} />
    </div>
  </Modal>;
};

/* Periods for a tax record: the four quarters, then the 12 months of the FY (landlord TDS is deposited monthly). */
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const taxPeriodOptions = (fy) => {
  const quarters = [{ value: "Q1", label: "Q1 (Apr–Jun)" }, { value: "Q2", label: "Q2 (Jul–Sep)" }, { value: "Q3", label: "Q3 (Oct–Dec)" }, { value: "Q4", label: "Q4 (Jan–Mar)" }];
  const start = Number(String(fy || "").slice(0, 4));
  if (!start) return quarters;
  const months = Array.from({ length: 12 }, (_, i) => { const m = (3 + i) % 12; const y = i < 9 ? start : start + 1; return { value: `${y}-${String(m + 1).padStart(2, "0")}`, label: `${MON[m]} ${y} (month)` }; });
  return [...quarters, ...months];
};

/* GST by month on both sides (7.2): taxable, GST, total incl. GST, collected / paid status and records. */
const GST_TONE = { COLLECTED: "ok", PAID: "ok", PART: "warn", PENDING: "bad", NOT_DUE: "mute" };
export const GstMonthTable = ({ rows = [], side = null }) => {
  const shown = side ? rows.filter((r) => r.side === side) : rows;
  return <Table rows={shown} rowKey={(r) => `${r.side}-${r.month}`} empty="No GST on any bill yet" columns={[
    { key: "m", label: "Month", render: (r) => `${MON[Number(r.month.slice(5, 7)) - 1]} ${r.month.slice(0, 4)}` },
    ...(side ? [] : [{ key: "s", label: "Side", render: (r) => (r.side === "TENANT" ? "Collected from tenant" : "Paid to landlord") }]),
    { key: "t", label: "Taxable", right: true, render: (r) => money(r.taxable) },
    { key: "g", label: "GST", right: true, render: (r) => money(r.gst) },
    { key: "tot", label: "Total incl. GST", right: true, render: (r) => <b>{money(r.total)}</b> },
    { key: "st", label: r0(side), render: (r) => <span><Tag tone={GST_TONE[r.status] || "mute"}>{{ COLLECTED: "Collected", PAID: "Paid", PART: "Part", PENDING: "Pending", NOT_DUE: "Not due" }[r.status]}</Tag>{r.status === "PART" ? <div className="text-[11px]" style={FNT}>{money(r.gstSettled)} of {money(r.gst)}</div> : null}</span> },
    { key: "f", label: "Record", render: (r) => <span><Tag tone={CERT_TONE[r.recordStatus] || "mute"}>{r.recordStatus === "NONE" ? "Not recorded" : titleCase(r.recordStatus)}</Tag>{r.files ? <span className="text-[11px]" style={FNT}> · {r.files} file(s)</span> : null}</span> },
  ]} />;
};
const r0 = (side) => (side === "OWNER" ? "GST paid" : side === "TENANT" ? "GST collected" : "Status");

/* TDS by quarter (6.2): gross rent, TDS expected and deducted, net cash, certificate status. */
const CERT_TONE = { VERIFIED: "ok", FILED: "ok", CERTIFICATE_RECEIVED: "info", DEPOSITED: "info", MISMATCH: "bad", PENDING: "warn", NONE: "mute" };
export const TdsQuarterTable = ({ rows = [], side = null }) => {
  const shown = side ? rows.filter((r) => r.side === side) : rows;
  return <Table rows={shown} rowKey={(r) => `${r.side}-${r.financialYear}-${r.quarter}`} empty="No rent with TDS yet" columns={[
    { key: "p", label: "FY · quarter", render: (r) => `${r.financialYear} · ${r.quarter}` },
    ...(side ? [] : [{ key: "s", label: "Side", render: (r) => (r.side === "TENANT" ? "Tenant deducts" : "We deduct (landlord)") }]),
    { key: "g", label: "Gross rent", right: true, render: (r) => money(r.gross) },
    { key: "t", label: "TDS expected", right: true, render: (r) => money(r.tdsExpected) },
    { key: "n", label: "Net receivable", right: true, render: (r) => money(r.netReceivable) },
    { key: "d", label: "TDS deducted", right: true, render: (r) => <span>{money(r.tdsDeducted)}{Math.abs(r.tdsDifference) > 0.5 ? <div className="text-[11px]" style={{ color: "var(--g-warn)" }}>short {money(r.tdsDifference)}</div> : null}</span> },
    { key: "c", label: side === "OWNER" ? "Net paid" : "Net received", right: true, render: (r) => <b>{money(r.netCash)}</b> },
    { key: "f", label: side === "OWNER" ? "Deposit / challan" : "Certificate", render: (r) => <span><Tag tone={CERT_TONE[r.certificateStatus] || "mute"}>{r.certificateStatus === "NONE" ? "Not recorded" : titleCase(r.certificateStatus)}</Tag>{r.certificates ? <span className="text-[11px]" style={FNT}> · {r.certificates} file(s)</span> : null}{r.side === "OWNER" && r.monthsDeposited ? <div className="text-[11px]" style={FNT}>{r.monthsDeposited}/3 months deposited</div> : null}</span> },
  ]} />;
};

/* 9: the approved fit-out budget, in total and by head. Admin / Manager only; who approved it is recorded. */
export const FitOutBudgetDialog = ({ office, onClose, onSaved }) => {
  const meta = useEnterpriseMeta();
  const heads = meta?.expenseCategories || [];
  const start = Object.fromEntries((office.fitOutBudgetLines || []).map((l) => [l.category, l.amount]));
  const [lines, setLines] = useState(start);
  const [total, setTotal] = useState(office.fitOutBudget ?? "");
  const [error, setError] = useState("");
  const sumLines = Object.values(lines).reduce((a, v) => a + (Number(v) || 0), 0);
  const save = async () => {
    setError("");
    try {
      await updateOffice(office._id, {
        fitOutBudget: total === "" ? null : Number(total),
        fitOutBudgetLines: Object.entries(lines).filter(([, v]) => Number(v) > 0).map(([category, amount]) => ({ category, amount: Number(amount) })),
      });
      onSaved(); onClose();
    } catch (e) { setError(toErrorMessage(e, "Could not save the budget")); }
  };
  return <Modal title="Approve fit-out budget" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save}>Approve</Btn></>}>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {heads.map((h) => <Input key={h} label={`${titleCase(h)} (₹)`} type="number" min="0" value={lines[h] ?? ""} onChange={(e) => setLines((x) => ({ ...x, [h]: e.target.value }))} />)}
      <Input label="Approved total (₹)" type="number" min="0" value={total} onChange={(e) => setTotal(e.target.value)} hint={`(blank = sum of heads, ${money(sumLines)})`} />
    </div>
    {total !== "" && sumLines && Math.abs(Number(total) - sumLines) > 0.5 ? <p className="mt-2 text-[12px]" style={{ color: "var(--g-warn)" }}>The heads add up to {money(sumLines)}, not {money(total)}. The total is used for the overall variance.</p> : null}
    <p className="mt-2 text-[12px]" style={FNT}>Your name and today's date are saved as the approval.</p>
    <ErrorLine message={error} />
  </Modal>;
};

/* Renew an agreement (13): a new agreement, linked to this one; it takes over on its start date. */
export const RenewAgreementDialog = ({ agreement, onClose, onSaved }) => {
  const nextDay = agreement.endDate ? addDaysIso(isoDate(agreement.endDate), 1) : "";
  const [form, setForm] = useState({ commencementDate: nextDay, tenureMonths: String(agreement.tenureMonths || 11), lockInMonths: String(agreement.lockInMonths || ""), baseRent: "", status: "DRAFT", taxApprovalRef: agreement.taxApprovalRef || "" });
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async () => {
    setError("");
    try {
      await renewAgreement(agreement._id, { ...form, tenureMonths: Number(form.tenureMonths) || undefined, lockInMonths: form.lockInMonths === "" ? undefined : Number(form.lockInMonths), baseRent: form.baseRent === "" ? undefined : Number(form.baseRent) });
      onSaved(); onClose();
    } catch (e) { setError(toErrorMessage(e, "Could not renew")); }
  };
  return <Modal title={`Renew ${agreement.agreementCode}`} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save}>Create renewal</Btn></>}>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Input label="Renewal starts" type="date" value={form.commencementDate} onChange={set("commencementDate")} hint={agreement.endDate ? `(day after ${fmtDate(agreement.endDate)})` : undefined} />
      <Input label="Tenure (months)" type="number" min="1" value={form.tenureMonths} onChange={set("tenureMonths")} />
      <Input label="Lock-in (months)" type="number" min="0" value={form.lockInMonths} onChange={set("lockInMonths")} />
      <Input label="Rent / month (₹)" type="number" min="0" value={form.baseRent} onChange={set("baseRent")} hint="(blank = rent at the end of the current agreement)" />
      <Select label="Status" value={form.status} onChange={set("status")} options={[{ value: "DRAFT", label: "Draft (being agreed)" }, { value: "ACTIVE", label: "Active (signed)" }]} />
      {(agreement.gstPercent > 0 || agreement.tdsPercent > 0) ? <Input label="Accountant approval ref." value={form.taxApprovalRef} onChange={set("taxApprovalRef")} /> : null}
    </div>
    <p className="mt-2 text-[12px]" style={FNT}>The parties, maintenance, deposit, notice, GST/TDS and escalation rule are carried over; edit the renewal afterwards for anything else. The deposit stays with the renewal. The current agreement stays in force until the renewal's start date, then is marked Renewed. Nothing is overwritten.</p>
    <ErrorLine message={error} />
  </Modal>;
};

/* The Office On Rent's own details as lessee / operator (13). */
export const OperatorDialog = ({ operator, onClose, onSaved }) => {
  const [form, setForm] = useState({ legalName: operator?.legalName || "", pan: operator?.pan || "", gstin: operator?.gstin || "", tan: operator?.tan || "", address: operator?.address || "" });
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async () => { setError(""); try { await updateOperator(form); onSaved(); onClose(); } catch (e) { setError(toErrorMessage(e, "Could not save")); } };
  return <Modal title="Operator details (lessee / licensor)" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save}>Save</Btn></>}>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Input label="Legal name" value={form.legalName} onChange={set("legalName")} />
      <Input label="PAN" value={form.pan} onChange={set("pan")} />
      <Input label="GSTIN" value={form.gstin} onChange={set("gstin")} />
      <Input label="TAN" value={form.tan} onChange={set("tan")} />
      <div className="sm:col-span-2"><TextArea label="Registered address" value={form.address} onChange={set("address")} /></div>
    </div>
    <p className="mt-2 text-[12px]" style={FNT}>Copied onto each new agreement when it is made, so older agreements keep the details they were signed with.</p>
    <ErrorLine message={error} />
  </Modal>;
};

