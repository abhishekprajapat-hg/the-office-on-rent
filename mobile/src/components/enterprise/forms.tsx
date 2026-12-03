import React, { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { errorMessage } from "../../api/client";
import {
  createAgreement, createEnterpriseOwner, createOffice, createTenant, getOwnerKyc, listEnterpriseBuildings, listEnterpriseOwners, listTenants,
  reviewEnterpriseDocument, updateAgreement, updateEnterpriseOwner, updateOffice, updateTenant, uploadEnterpriseDocument, type Json,
} from "../../api/enterprise";
import { listUsers } from "../../api/users";
import {
  AGREEMENT_DOC_TYPES, endAfterMonths, fmtDate, hasPicked, isoDate, money, num, officeCostPayload, options, OWNER_SLOTS, pickedFiles,
  statusLabel, statusOptions, tenureLabel, titleCase, TENANT_CONTACT_ROLE, DOC_TONE, type Picked,
} from "../../lib/enterprise";
import { useTheme } from "../../theme/ThemeProvider";
import { radius } from "../../theme/tokens";
import { Button, Icon, InlineError, Text, type IconName } from "../../ui";
import {
  Btn, BtnRow, CheckIn, DateIn, FileLink, FilePick, FormModal, Group, Note, Pair, Row, SelectIn, Tag, TextIn, YearsMonths,
  useEnterpriseMeta, useEntityItems, usePrompt,
} from "./kit";

/*
 * Forms for Enterprise Offices, field for field the web's enterpriseForms.jsx:
 * the office wizard, office edit, Enterprise Owner, agreement, tenant, tenant
 * picker and landlord KYC.
 */

/* ---------- documents picked in a form (enterpriseDocUpload.js) ---------- */
const each = async (items: Json[], send: (f: Json) => Promise<unknown>) => {
  const failed: string[] = [];
  for (const item of items) {
    try {
      await send(item);
    } catch {
      failed.push(item.name || item.label);
    }
  }
  return failed;
};
export const attachOwnerDocs = (ownerId: string, picked: Picked) =>
  each(pickedFiles(picked), (f) => uploadEnterpriseDocument({ scope: "OWNER", ownerId, checklistKey: f.key || "", label: f.label || f.name, category: "KYC", url: f.url, name: f.name }));
export const attachTenantDocs = (tenantId: string, picked: Picked) =>
  each(pickedFiles(picked), (f) => uploadEnterpriseDocument({ scope: "ENTITY", tenantId, checklistKey: f.key || "", label: f.label || f.name, url: f.url, name: f.name }));
export const attachAgreementDocs = (officeId: string, agreementId: string, picked: Picked) =>
  each(pickedFiles(picked), (f) => uploadEnterpriseDocument({ scope: "AGREEMENT", officeId, agreementId, label: f.label || f.name, category: f.category || "LEASE_DEED", url: f.url, name: f.name }));

/* Named slots (PAN, Aadhaar, COI…) take one file each; "Add another document" takes any number more. */
export const DocumentSlots = ({ title = "Documents", slots = [], value = {}, onChange, extraLabel = "Add another document", types = null, onError }: {
  title?: string;
  slots?: { key: string; label: string; required?: boolean; hint?: string }[];
  value?: Picked;
  onChange: (v: Picked) => void;
  extraLabel?: string;
  types?: { key: string; label: string }[] | null;
  onError?: (m: string) => void;
}) => {
  const { colors } = useTheme();
  const [label, setLabel] = useState("");
  const [type, setType] = useState(types?.[0]?.key || "");
  const setSlot = (key: string, file: Json | null) => onChange({ ...value, slots: { ...(value.slots || {}), [key]: file as never } });
  const extra = value.extra || [];
  const chip = (name: string, onRemove: () => void) => (
    <View style={[styles.chip, { backgroundColor: colors.primarySoft }]}>
      <Text variant="tiny" color={colors.primary} numberOfLines={1} style={styles.chipText}>
        {name}
      </Text>
      <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={`Remove ${name}`} hitSlop={8}>
        <Icon name="close" size={13} color={colors.primary} />
      </Pressable>
    </View>
  );
  return (
    <Group title={title} icon="document-text-outline">
      {slots.map((s) => {
        const f = value.slots?.[s.key];
        return (
          <View key={s.key} style={styles.slot}>
            <Text variant="small">
              {s.label}
              {s.required === false ? " (optional)" : ""}
              {s.hint ? ` · ${s.hint}` : ""}
            </Text>
            <View style={styles.inline}>
              {f ? chip(f.name, () => setSlot(s.key, null)) : null}
              <FilePick label={f ? "Replace" : "Browse file"} onError={onError} onUploaded={(file) => setSlot(s.key, { ...file, label: s.label })} />
            </View>
          </View>
        );
      })}
      {extra.map((f, i) => (
        <View key={`${f.url}-${i}`} style={styles.slot}>
          <Text variant="small">
            {f.label}
            {f.category && types ? ` · ${types.find((t) => t.key === f.category)?.label}` : ""}
          </Text>
          {chip(f.name, () => onChange({ ...value, extra: extra.filter((_, j) => j !== i) }))}
        </View>
      ))}
      {types ? <SelectIn label="Type" value={type} onChange={setType} options={types} /> : null}
      <TextIn label={extraLabel} value={label} onChange={setLabel} placeholder="Name it, e.g. MOA, Board resolution" />
      <FilePick
        label="Browse file"
        onError={onError}
        onUploaded={(file) => {
          onChange({ ...value, extra: [...extra, { ...file, label: label.trim() || types?.find((t) => t.key === type)?.label || file.name, category: type || undefined }] });
          setLabel("");
        }}
      />
      <Note>PDF or image. Kept in the protected folder; only the Admin or users allowed to download client documents can open them. Linked when you save.</Note>
    </Group>
  );
};

/* Electricity connection, electricity while vacant and other running costs (5.1, 5.2, 8.1). */
export const OfficeCostFields = ({ form, setForm }: { form: Json; setForm: (f: (x: Json) => Json) => void }) => {
  const meta = useEnterpriseMeta();
  const e = form.electricity || {};
  const setE = (key: string) => (v: unknown) => setForm((f) => ({ ...f, electricity: { ...(f.electricity || {}), [key]: v } }));
  return (
    <View style={styles.gap}>
      <SelectIn
        label="Electricity connection available?"
        value={form.electricityConnection || ""}
        onChange={(v) => setForm((f) => ({ ...f, electricityConnection: v }))}
        placeholder="Not recorded"
        options={[{ key: "YES", label: "Yes - already connected" }, { key: "NO", label: "No - we paid for a connection" }]}
      />
      {form.electricityConnection === "NO" ? (
        <TextIn label="Electricity connection expenses (₹)" keyboard="number" value={form.electricityConnectionCost ?? ""} onChange={(v) => setForm((f) => ({ ...f, electricityConnectionCost: v }))} hint="Counted in the office's setup investment" />
      ) : null}
      <SelectIn label="We pay electricity while the office is vacant?" value={e.applicable ? "YES" : "NO"} onChange={(v) => setE("applicable")(v === "YES")} options={[{ key: "NO", label: "No" }, { key: "YES", label: "Yes" }]} />
      {e.applicable ? (
        <>
          <SelectIn label="Billing type" value={e.billingType || ""} onChange={setE("billingType")} placeholder="Choose" options={(meta?.electricityBillingTypes || ["FIXED", "METER"]).map((v: string) => ({ key: v, label: v === "FIXED" ? "Fixed amount" : "Meter-based" }))} />
          <TextIn label="Monthly amount (₹, estimate)" keyboard="number" value={e.monthlyAmount ?? ""} onChange={setE("monthlyAmount")} />
          <TextIn label="Provider / billed by" value={e.provider || ""} onChange={setE("provider")} placeholder="Building management / MP West Discom" />
          <TextIn label="IVRS / consumer number" value={e.consumerNumber || ""} onChange={setE("consumerNumber")} />
        </>
      ) : null}
      <TextIn label="Other recurring expenses (₹ / month)" keyboard="number" value={form.otherMonthlyExpense ?? ""} onChange={(v) => setForm((f) => ({ ...f, otherMonthlyExpense: v }))} />
      <TextIn label="What are they?" value={form.otherMonthlyExpenseNote || ""} onChange={(v) => setForm((f) => ({ ...f, otherMonthlyExpenseNote: v }))} placeholder="Housekeeping, internet, security…" />
    </View>
  );
};

/* The employee responsible for the office (operations, renewals, collections). */
export const StaffSelect = ({ value, onChange, label = "Assigned employee" }: { value?: string; onChange: (v: string) => void; label?: string }) => {
  const [users, setUsers] = useState<Json[]>([]);
  useEffect(() => {
    listUsers({ limit: 500 })
      .then((list) => setUsers((list as Json[]).filter((u) => u.isActive !== false && u.role !== "CHANNEL_PARTNER")))
      .catch(() => {});
  }, []);
  return <SelectIn label={label} value={value || ""} onChange={onChange} placeholder="Not assigned" options={users.map((u) => ({ key: String(u._id || u.id), label: `${u.name} (${titleCase(u.role)})` }))} />;
};

/* Files picked in a form before the record is saved. */
export const PendingFiles = ({ files, setFiles, onError, label = "Receipt / proof" }: { files: Json[]; setFiles: (f: (x: Json[]) => Json[]) => void; onError?: (m: string) => void; label?: string }) => {
  const { colors } = useTheme();
  return (
    <View style={styles.gap6}>
      <Text variant="smallStrong" color="muted">
        {label}
      </Text>
      <View style={styles.inline}>
        {files.map((f, i) => (
          <View key={i} style={[styles.chip, { backgroundColor: colors.primarySoft }]}>
            <Text variant="tiny" color={colors.primary} numberOfLines={1} style={styles.chipText}>
              {f.name}
            </Text>
            <Pressable onPress={() => setFiles((xs) => xs.filter((_, j) => j !== i))} accessibilityLabel={`Remove ${f.name}`} hitSlop={8}>
              <Icon name="close" size={13} color={colors.primary} />
            </Pressable>
          </View>
        ))}
        <FilePick label={files.length ? "Add another" : "Attach file"} onError={onError} onUploaded={(f) => setFiles((xs) => [...xs, f])} />
      </View>
      <Note>Kept in the protected folder; only the Admin or users allowed to download client documents can open it.</Note>
    </View>
  );
};

/* ---------- owner contacts: kept on the Enterprise Owner only, never CRM contacts ---------- */
const OWNER_ROLE_FALLBACK = ["PRIMARY", "PA", "PROPERTY_MANAGER", "ACCOUNTS", "LEGAL", "NOTICE", "OTHER"];
export const OwnerContactsEditor = ({ contacts, onChange }: { contacts: Json[]; onChange: (c: Json[]) => void }) => {
  const meta = useEnterpriseMeta();
  const roles: string[] = meta?.ownerContactRoles || OWNER_ROLE_FALLBACK;
  const upd = (i: number, k: string, v: string) => onChange(contacts.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  return (
    <View style={styles.gap}>
      {contacts.map((c, i) => (
        <Group key={c._id || i} title={c.name || `Contact ${i + 1}`} action={<Btn label="Remove" icon="trash-outline" onPress={() => onChange(contacts.filter((_, j) => j !== i))} />}>
          <SelectIn label="Role" value={c.role || "PRIMARY"} onChange={(v) => upd(i, "role", v)} options={roles.map((r) => ({ key: r, label: titleCase(r) }))} />
          <TextIn label="Name" value={c.name} onChange={(v) => upd(i, "name", v)} />
          <TextIn label="Designation" value={c.designation} onChange={(v) => upd(i, "designation", v)} />
          <Pair>
            <TextIn label="Phone" keyboard="phone" value={c.phone} onChange={(v) => upd(i, "phone", v)} />
            <TextIn label="Email" keyboard="email" value={c.email} onChange={(v) => upd(i, "email", v)} />
          </Pair>
        </Group>
      ))}
      <BtnRow>
        <Btn label="Add contact" icon="add" onPress={() => onChange([...contacts, { role: contacts.length ? "PA" : "PRIMARY", name: "", designation: "", phone: "", email: "" }])} />
      </BtnRow>
      <Note>The landlord's PA, property manager, accountant, legal or notice contact. Kept only on this Enterprise Owner, not in the CRM.</Note>
    </View>
  );
};

export const OwnerContactChips = ({ owner }: { owner?: Json | null }) => {
  const { colors } = useTheme();
  const list = (owner?.contacts || []).filter((c: Json) => c.active !== false);
  if (!list.length) return <Note>No contacts saved for this owner yet. Add them on the Owners page.</Note>;
  return (
    <View style={styles.inline}>
      {list.map((c: Json, i: number) => (
        <View key={c._id || i} style={[styles.chip, { backgroundColor: colors.primarySoft }]}>
          <Text variant="tiny" color={colors.primary}>
            {c.name} · {titleCase(c.role || "OTHER")}
            {c.phone ? ` · ${c.phone}` : ""}
          </Text>
        </View>
      ))}
    </View>
  );
};

const OwnerWizardKyc = ({ entityType, value, onChange, onError }: { entityType: string; value: Picked; onChange: (v: Picked) => void; onError: (m: string) => void }) => {
  const items = useEntityItems(entityType);
  return <DocumentSlots title="Landlord KYC" slots={[...OWNER_SLOTS, ...items]} value={value} onChange={onChange} extraLabel="Other company document" onError={onError} />;
};
const TenantWizardDocs = ({ entityType, value, onChange, onError }: { entityType: string; value: Picked; onChange: (v: Picked) => void; onError: (m: string) => void }) => {
  const items = useEntityItems(entityType);
  return <DocumentSlots title="Tenant company documents" slots={items} value={value} onChange={onChange} onError={onError} />;
};

/* ---------- step-by-step form (the web's FormWizard) ---------- */
type Step = { key: string; label: string; hint?: string };
const Wizard = ({ title, steps, step, onStep, onClose, onBack, onNext, primaryLabel, busy, error, children }: {
  title: string;
  steps: Step[];
  step: number;
  onStep: (i: number) => void;
  onClose: () => void;
  onBack: () => void;
  onNext: () => void;
  primaryLabel: string;
  busy?: boolean;
  error?: string | null;
  children: React.ReactNode;
}) => {
  const { colors } = useTheme();
  return (
    <FormModal
      title={title}
      onClose={onClose}
      error={error}
      footer={
        <>
          {step > 0 ? <Button label="Back" variant="secondary" onPress={onBack} style={styles.flex} /> : null}
          <Button label={busy ? "Saving…" : primaryLabel} loading={busy} onPress={onNext} style={styles.flex2} />
        </>
      }
    >
      <View style={styles.steps}>
        {steps.map((s, i) => {
          const done = i < step;
          const active = i === step;
          return (
            <Pressable key={s.key} disabled={!done} onPress={() => onStep(i)} style={styles.step} accessibilityRole="button" accessibilityState={{ selected: active, disabled: !done }}>
              <View style={[styles.stepDot, { backgroundColor: active || done ? colors.primary : colors.track }]}>
                {done ? <Icon name="checkmark" size={12} color={colors.onPrimary} /> : <Text variant="tiny" color={active ? colors.onPrimary : colors.textMuted}>{String(i + 1)}</Text>}
              </View>
              <Text variant="tiny" color={active ? colors.primary : colors.textMuted} numberOfLines={1}>
                {s.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {steps[step]?.hint ? (
        <Text variant="small" color="muted">
          {steps[step].hint}
        </Text>
      ) : null}
      {children}
    </FormModal>
  );
};

const ReviewGroup = ({ title, rows, onEdit }: { title: string; rows: [string, unknown][]; onEdit: () => void }) => (
  <Group title={title} action={<Btn label="Edit" icon="create-outline" onPress={onEdit} />}>
    {rows.filter(([, v]) => v !== "" && v !== null && v !== undefined).map(([k, v]) => (
      <Row key={k} label={k}>
        {String(v)}
      </Row>
    ))}
  </Group>
);

const Choice = ({ value, onChange, options: list }: { value: string; onChange: (v: string) => void; options: { key: string; label: string; sub: string; icon: IconName }[] }) => {
  const { colors } = useTheme();
  return (
    <View style={styles.pairRow}>
      {list.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={[styles.choice, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.surface }]}
          >
            <Icon name={o.icon} size={18} color={on ? colors.primary : colors.textMuted} />
            <Text variant="smallStrong" color={on ? colors.primary : colors.text}>
              {o.label}
            </Text>
            <Text variant="tiny" color="muted">
              {o.sub}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

/* ---------- add office: office, owner, tenant, review ---------- */
const OFFICE_STEPS: Step[] = [
  { key: "office", label: "Office", hint: "Building & unit" },
  { key: "owner", label: "Owner", hint: "Landlord & lease" },
  { key: "tenant", label: "Tenant", hint: "If already rented" },
  { key: "review", label: "Review", hint: "Check & save" },
];

export const OfficeWizard = ({ onClose, onSaved }: { onClose: () => void; onSaved: (office: Json) => void }) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState<Json>({ name: "", address: "", floor: "", unit: "", area: "", areaBasis: "", fitOutBudget: "", operationalStatus: "", assignedTo: "", notes: "", electricityConnection: "", electricityConnectionCost: "", electricity: { applicable: false }, otherMonthlyExpense: "", otherMonthlyExpenseNote: "" });
  const [buildings, setBuildings] = useState<Json[]>([]);
  const [step, setStep] = useState(0);
  const [owners, setOwners] = useState<Json[]>([]);
  const [ownerMode, setOwnerMode] = useState("new");
  const [ownerId, setOwnerId] = useState("");
  const [owner, setOwner] = useState<Json>({ name: "", entityName: "", phone: "", email: "", address: "", pan: "", contacts: [] });
  const [ownerLease, setOwnerLease] = useState<Json>({ agreementType: "Lease deed", baseRent: "", commencementDate: "", endDate: "", rentDueDay: "", tenureMonths: "", lockInMonths: "" });
  const [hasTenant, setHasTenant] = useState(false);
  const [ownerDocs, setOwnerDocs] = useState<Picked>({});
  const [ownerLeaseDocs, setOwnerLeaseDocs] = useState<Picked>({});
  const [tenantDocs, setTenantDocs] = useState<Picked>({});
  const [tenantLeaseDocs, setTenantLeaseDocs] = useState<Picked>({});
  const [tenant, setTenant] = useState<Json>({ legalName: "", tradeName: "", entityType: "COMPANY", phone: "", email: "", contactName: "" });
  const [tenantLease, setTenantLease] = useState<Json>({ agreementType: "Lease", baseRent: "", commencementDate: "", endDate: "", rentDueDay: "", tenureMonths: "", lockInMonths: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    listEnterpriseOwners().then((d) => setOwners(d.owners || [])).catch(() => {});
    listEnterpriseBuildings().then((d) => setBuildings(d.buildings || [])).catch(() => {});
  }, []);
  const set = (k: string) => (v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  // Picking a building already on file fills its address, so its units stay grouped (2.2).
  const setBuilding = (name: string) => {
    const known = buildings.find((b) => b.name.toLowerCase() === name.trim().toLowerCase());
    setForm((f) => ({ ...f, name, address: known && !f.address ? known.address : f.address }));
  };
  const knownBuilding = buildings.find((b) => b.name.toLowerCase() === String(form.name).trim().toLowerCase());
  const leaseTerms = (l: Json) => ({ ...l, tenureMonths: num(l.tenureMonths), lockInMonths: num(l.lockInMonths), endDate: l.endDate || endAfterMonths(l.commencementDate, l.tenureMonths) || "" });
  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const out = await createOffice({ ...form, ...officeCostPayload(form), assignedTo: form.assignedTo || null, area: num(form.area), fitOutBudget: num(form.fitOutBudget) });
      const selectedOwner = ownerMode === "existing" ? owners.find((o) => String(o._id) === ownerId) : (await createEnterpriseOwner(owner)).owner;
      const failed: string[] = [];
      if (hasPicked(ownerDocs)) failed.push(...(await attachOwnerDocs(selectedOwner!._id, ownerDocs)));
      const ownerOut = await createAgreement(out.office._id, { ...leaseTerms(ownerLease), side: "OWNER", status: ownerLease.commencementDate ? "ACTIVE" : "DRAFT", enterpriseOwnerId: selectedOwner!._id, baseRent: num(ownerLease.baseRent) ?? 0, rentDueDay: num(ownerLease.rentDueDay) });
      if (hasPicked(ownerLeaseDocs)) failed.push(...(await attachAgreementDocs(out.office._id, ownerOut.agreement._id, ownerLeaseDocs)));
      if (hasTenant) {
        const tenantOut = await createTenant({ legalName: tenant.legalName, tradeName: tenant.tradeName, entityType: tenant.entityType, contacts: [{ role: "PRIMARY", name: tenant.contactName || tenant.legalName, phone: tenant.phone, email: tenant.email }] });
        const tenantAgreementOut = await createAgreement(out.office._id, { ...leaseTerms(tenantLease), side: "TENANT", tenantId: tenantOut.tenant._id, status: tenantLease.commencementDate ? "ACTIVE" : "DRAFT", baseRent: num(tenantLease.baseRent) ?? 0, rentDueDay: num(tenantLease.rentDueDay) });
        if (hasPicked(tenantDocs)) failed.push(...(await attachTenantDocs(tenantOut.tenant._id, tenantDocs)));
        if (hasPicked(tenantLeaseDocs)) failed.push(...(await attachAgreementDocs(out.office._id, tenantAgreementOut.agreement._id, tenantLeaseDocs)));
      }
      if (failed.length) Alert.alert("Some files weren't attached", `The office was saved, but these files could not be attached: ${failed.join(", ")}. Add them on the office's Documents tab.`);
      onSaved(out.office);
      onClose();
    } catch (e) {
      setError(errorMessage(e, "Could not finish office setup. Any records already saved are available in Enterprise Offices for you to continue."));
    } finally {
      setSaving(false);
    }
  };
  const go = (i: number) => {
    setError("");
    setStep(i);
  };
  const next = () => {
    setError("");
    if (step === 0 && (!String(form.name).trim() || !String(form.address).trim())) return setError("Enter the building name and building address to continue.");
    if (step === 1 && (ownerMode === "existing" ? !ownerId : !String(owner.name).trim())) return setError("Choose an Enterprise Owner or enter the owner's name.");
    if (step === 2 && hasTenant && !String(tenant.legalName).trim()) return setError("Enter the tenant's legal name to continue.");
    if (step < OFFICE_STEPS.length - 1) go(step + 1);
    else save();
  };
  const oSet = (k: string) => (v: unknown) => setOwner((x) => ({ ...x, [k]: v }));
  const olSet = (k: string) => (v: unknown) => setOwnerLease((x) => ({ ...x, [k]: v }));
  const tSet = (k: string) => (v: unknown) => setTenant((x) => ({ ...x, [k]: v }));
  const tlSet = (k: string) => (v: unknown) => setTenantLease((x) => ({ ...x, [k]: v }));
  const pickedOwner = owners.find((o) => String(o._id) === ownerId);
  return (
    <Wizard
      title="Add Enterprise office"
      steps={OFFICE_STEPS}
      step={step}
      onStep={go}
      onClose={onClose}
      onBack={() => go(step - 1)}
      onNext={next}
      primaryLabel={step === 3 ? "Save office" : `Next: ${OFFICE_STEPS[step + 1].label}`}
      busy={saving}
      error={error}
    >
      {step === 0 ? (
        <>
          <TextIn label="Building name" required value={form.name} onChange={setBuilding} placeholder="e.g. Aditya Gateway" hint={knownBuilding ? `Existing building · ${knownBuilding.units.length} unit${knownBuilding.units.length === 1 ? "" : "s"}: ${knownBuilding.units.map((u: Json) => u.unit || u.officeCode).join(", ")}` : "Several office units can share one building"} />
          {buildings.length && !knownBuilding ? <SelectIn label="Or pick a building on file" value="" onChange={setBuilding} placeholder="Type a new one above" options={buildings.map((b) => ({ key: b.name, label: `${b.name} · ${b.address}` }))} /> : null}
          <TextIn label="Building address" required value={form.address} onChange={set("address")} placeholder="e.g. MR-10, Indore" />
          <Pair>
            <TextIn label="Unit / suite" value={form.unit} onChange={set("unit")} placeholder="e.g. 607A" />
            <TextIn label="Floor" value={form.floor} onChange={set("floor")} placeholder="e.g. 6" />
          </Pair>
          <Pair>
            <TextIn label="Area" keyboard="number" value={form.area} onChange={set("area")} placeholder="e.g. 2,000" />
            <TextIn label="Area basis" value={form.areaBasis} onChange={set("areaBasis")} placeholder="Carpet / built-up" />
          </Pair>
          <TextIn label="Fit-out budget (₹)" keyboard="number" value={form.fitOutBudget} onChange={set("fitOutBudget")} />
          <SelectIn label="Status" value={form.operationalStatus} onChange={set("operationalStatus")} placeholder="Negotiation" options={statusOptions(meta?.operationalStatuses || [])} />
          <StaffSelect value={form.assignedTo} onChange={set("assignedTo")} />
          <TextIn label="Notes" multiline value={form.notes} onChange={set("notes")} />
          <Group title="Electricity and running costs" icon="flash-outline">
            <OfficeCostFields form={form} setForm={setForm} />
          </Group>
        </>
      ) : null}
      {step === 1 ? (
        <>
          <Choice value={ownerMode} onChange={(v) => { setOwnerMode(v); setError(""); }} options={[{ key: "new", label: "Add new owner", sub: "Create an Enterprise Owner", icon: "person-add-outline" }, { key: "existing", label: "Existing owner", sub: "Choose from Enterprise Owners", icon: "people-outline" }]} />
          {ownerMode === "existing" ? (
            <SelectIn label="Choose Enterprise Owner" required value={ownerId} onChange={setOwnerId} placeholder="Select an owner" options={owners.map((o) => ({ key: String(o._id), label: `${o.name}${o.ownerCode ? ` · ${o.ownerCode}` : ""}` }))} />
          ) : (
            <>
              <TextIn label="Owner name" required value={owner.name} onChange={oSet("name")} />
              <TextIn label="Company / entity" value={owner.entityName} onChange={oSet("entityName")} />
              <SelectIn label="Owner entity type" value={owner.entityType || "INDIVIDUAL"} onChange={oSet("entityType")} options={options(meta?.entityTypes || ["INDIVIDUAL", "COMPANY"])} />
              <Pair>
                <TextIn label="Phone" keyboard="phone" value={owner.phone} onChange={oSet("phone")} />
                <TextIn label="Email" keyboard="email" value={owner.email} onChange={oSet("email")} />
              </Pair>
              <TextIn label="Owner address" value={owner.address} onChange={oSet("address")} />
              <TextIn label="PAN" value={owner.pan} onChange={oSet("pan")} />
            </>
          )}
          {ownerMode === "new" ? (
            <Group title="Owner contacts (optional)" icon="people-outline">
              <OwnerContactsEditor contacts={owner.contacts} onChange={(contacts) => setOwner((x) => ({ ...x, contacts }))} />
            </Group>
          ) : ownerId ? (
            <Group title="Owner contacts" icon="people-outline">
              <OwnerContactChips owner={pickedOwner} />
            </Group>
          ) : null}
          <Group title="Owner lease details" icon="document-text-outline">
            <TextIn label="Agreement type" value={ownerLease.agreementType} onChange={olSet("agreementType")} />
            <TextIn label="Monthly rent paid to owner (₹)" keyboard="number" value={ownerLease.baseRent} onChange={olSet("baseRent")} />
            <DateIn label="Lease commencement" value={ownerLease.commencementDate} onChange={olSet("commencementDate")} />
            <DateIn label="Lease end" value={ownerLease.endDate || endAfterMonths(ownerLease.commencementDate, ownerLease.tenureMonths)} onChange={olSet("endDate")} hint={ownerLease.tenureMonths && !ownerLease.endDate ? "Worked out from the tenure; change it if the deed says otherwise" : undefined} />
            <TextIn label="Rent due day (1–31)" keyboard="number" value={ownerLease.rentDueDay} onChange={olSet("rentDueDay")} />
            <YearsMonths label="Agreement tenure" total={ownerLease.tenureMonths} onChange={(v) => setOwnerLease((x) => ({ ...x, tenureMonths: v, endDate: "" }))} />
            <YearsMonths label="Lock-in period" total={ownerLease.lockInMonths} onChange={(v) => setOwnerLease((x) => ({ ...x, lockInMonths: v }))} hint="Landlord lock-in" />
          </Group>
          <OwnerWizardKyc entityType={ownerMode === "new" ? owner.entityType || "INDIVIDUAL" : pickedOwner?.entityType || "INDIVIDUAL"} value={ownerDocs} onChange={setOwnerDocs} onError={setError} />
          <DocumentSlots title="Landlord lease agreement" slots={[{ key: "leaseDeed", label: "Executed lease agreement" }]} types={AGREEMENT_DOC_TYPES} value={ownerLeaseDocs} onChange={setOwnerLeaseDocs} extraLabel="Renewal / supplementary agreement" onError={setError} />
        </>
      ) : null}
      {step === 2 ? (
        <>
          <Text variant="smallStrong" color="muted">
            Is this office rented to a tenant?
          </Text>
          <Choice value={hasTenant ? "yes" : "no"} onChange={(v) => setHasTenant(v === "yes")} options={[{ key: "no", label: "No tenant yet", sub: "List this office as vacant", icon: "key-outline" }, { key: "yes", label: "Tenant available", sub: "Add tenant and rent details", icon: "people-outline" }]} />
          {hasTenant ? (
            <>
              <TextIn label="Tenant legal name" required value={tenant.legalName} onChange={tSet("legalName")} />
              <TextIn label="Trade / brand name" value={tenant.tradeName} onChange={tSet("tradeName")} />
              <SelectIn label="Entity type" value={tenant.entityType} onChange={tSet("entityType")} options={options(meta?.entityTypes || ["COMPANY"])} />
              <TextIn label="Primary contact name" value={tenant.contactName} onChange={tSet("contactName")} />
              <Pair>
                <TextIn label="Phone" keyboard="phone" value={tenant.phone} onChange={tSet("phone")} />
                <TextIn label="Email" keyboard="email" value={tenant.email} onChange={tSet("email")} />
              </Pair>
              <Group title="Tenant agreement" icon="document-text-outline">
                <TextIn label="Agreement type" value={tenantLease.agreementType} onChange={tlSet("agreementType")} />
                <TextIn label="Monthly rent collected (₹)" keyboard="number" value={tenantLease.baseRent} onChange={tlSet("baseRent")} />
                <DateIn label="Lease commencement" value={tenantLease.commencementDate} onChange={tlSet("commencementDate")} />
                <DateIn label="Lease end" value={tenantLease.endDate || endAfterMonths(tenantLease.commencementDate, tenantLease.tenureMonths)} onChange={tlSet("endDate")} />
                <TextIn label="Rent due day (1–31)" keyboard="number" value={tenantLease.rentDueDay} onChange={tlSet("rentDueDay")} />
                <YearsMonths label="Agreement tenure" total={tenantLease.tenureMonths} onChange={(v) => setTenantLease((x) => ({ ...x, tenureMonths: v, endDate: "" }))} />
                <YearsMonths label="Lock-in period" total={tenantLease.lockInMonths} onChange={(v) => setTenantLease((x) => ({ ...x, lockInMonths: v }))} hint="Tenant lock-in" />
              </Group>
              <TenantWizardDocs entityType={tenant.entityType} value={tenantDocs} onChange={setTenantDocs} onError={setError} />
              <DocumentSlots title="Tenant rental agreement" slots={[{ key: "rentalAgreement", label: "Executed rental agreement" }]} types={AGREEMENT_DOC_TYPES} value={tenantLeaseDocs} onChange={setTenantLeaseDocs} extraLabel="Renewal / addendum" onError={setError} />
            </>
          ) : (
            <Note>You can add a tenant agreement when this office is rented.</Note>
          )}
        </>
      ) : null}
      {step === 3 ? (
        <>
          <ReviewGroup title="Office details" onEdit={() => go(0)} rows={[["Building", form.name], ["Building address", form.address], ["Unit / floor", [form.unit, form.floor && `floor ${form.floor}`].filter(Boolean).join(" · ")], ["Area", form.area ? `${form.area} ${form.areaBasis}` : ""], ["Electricity connection", form.electricityConnection === "NO" ? `No · ${money(form.electricityConnectionCost)}` : form.electricityConnection === "YES" ? "Yes" : ""]]} />
          <ReviewGroup title="Owner and master lease" onEdit={() => go(1)} rows={[["Enterprise Owner", ownerMode === "existing" ? pickedOwner?.name : owner.name], ["Monthly owner rent", ownerLease.baseRent ? money(ownerLease.baseRent) : ""], ["Lease term", [ownerLease.commencementDate, ownerLease.endDate || endAfterMonths(ownerLease.commencementDate, ownerLease.tenureMonths)].filter(Boolean).join(" – ")], ["Tenure / lock-in", [tenureLabel(ownerLease.tenureMonths), ownerLease.lockInMonths ? `lock-in ${tenureLabel(ownerLease.lockInMonths)}` : ""].filter(Boolean).join(" · ")]]} />
          <ReviewGroup title="Tenant and agreement" onEdit={() => go(2)} rows={hasTenant ? [["Tenant", tenant.legalName], ["Monthly tenant rent", tenantLease.baseRent ? money(tenantLease.baseRent) : ""], ["Agreement term", [tenantLease.commencementDate, tenantLease.endDate].filter(Boolean).join(" – ")]] : [["Tenant", "No tenant yet · vacant"]]} />
        </>
      ) : null}
    </Wizard>
  );
};

/* ---------- edit office: office, fit-out & costs, review ---------- */
const EDIT_STEPS: Step[] = [{ key: "office", label: "Office", hint: "Building & unit" }, { key: "fitout", label: "Fit-out & costs", hint: "Budget, electricity" }, { key: "review", label: "Review", hint: "Check & save" }];
export const OfficeEdit = ({ office, onClose, onSaved }: { office: Json; onClose: () => void; onSaved: () => void }) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState<Json>({
    electricityConnection: office.electricityConnection || "", electricityConnectionCost: office.electricityConnectionCost ?? "", electricity: { ...(office.electricity || {}) },
    otherMonthlyExpense: office.otherMonthlyExpense ?? "", otherMonthlyExpenseNote: office.otherMonthlyExpenseNote || "", statusDate: "", name: office.name, operationalStatus: office.operationalStatus,
    fitOutStatus: office.fitOutStatus, floor: office.floor, unit: office.unit, area: office.area ?? "", areaBasis: office.areaBasis, fitOutBudget: office.fitOutBudget ?? "",
    fitOutStartDate: isoDate(office.fitOutStartDate), fitOutExpectedEndDate: isoDate(office.fitOutExpectedEndDate), fitOutActualEndDate: isoDate(office.fitOutActualEndDate),
    ownerConsentRef: office.ownerConsentRef, address: office.address, notes: office.notes, assignedTo: office.assignedTo ? String(office.assignedTo._id || office.assignedTo) : "",
  });
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k: string) => (v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    setError("");
    setSaving(true);
    try {
      await updateOffice(office._id, { ...form, ...officeCostPayload(form), statusDate: form.statusDate || undefined, area: form.area === "" ? null : Number(form.area), fitOutBudget: form.fitOutBudget === "" ? null : Number(form.fitOutBudget) });
      onSaved();
    } catch (e) {
      setError(errorMessage(e, "Could not save"));
    } finally {
      setSaving(false);
    }
  };
  const go = (i: number) => {
    setError("");
    setStep(i);
  };
  const next = () => {
    setError("");
    if (step === 0 && (!String(form.name || "").trim() || !String(form.address || "").trim())) return setError("Enter the building name and building address to continue.");
    if (step < EDIT_STEPS.length - 1) go(step + 1);
    else save();
  };
  return (
    <Wizard title="Edit office" steps={EDIT_STEPS} step={step} onStep={go} onClose={onClose} onBack={() => go(step - 1)} onNext={next} primaryLabel={step === 2 ? "Save changes" : `Next: ${EDIT_STEPS[step + 1].label}`} busy={saving} error={error}>
      {step === 0 ? (
        <>
          <TextIn label="Building name" required value={form.name} onChange={set("name")} />
          <TextIn label="Building address" required value={form.address} onChange={set("address")} />
          <SelectIn label="Status" value={form.operationalStatus} onChange={set("operationalStatus")} options={statusOptions(meta?.operationalStatuses || [])} />
          {form.operationalStatus !== office.operationalStatus ? <DateIn label="Status changed on" value={form.statusDate} onChange={set("statusDate")} hint="Blank = today. Holding cost uses this date." /> : null}
          <StaffSelect value={form.assignedTo} onChange={set("assignedTo")} />
          <Pair>
            <TextIn label="Floor" value={form.floor} onChange={set("floor")} />
            <TextIn label="Unit / suite" value={form.unit} onChange={set("unit")} placeholder="e.g. 607A" />
          </Pair>
          <Pair>
            <TextIn label="Area" keyboard="number" value={form.area} onChange={set("area")} />
            <TextIn label="Area basis" value={form.areaBasis} onChange={set("areaBasis")} />
          </Pair>
        </>
      ) : null}
      {step === 1 ? (
        <>
          <Group title="Fit-out details" icon="hammer-outline">
            <SelectIn label="Fit-out status" value={form.fitOutStatus} onChange={set("fitOutStatus")} options={options(meta?.fitOutStatuses || [])} />
            <TextIn label="Fit-out budget (₹)" keyboard="number" value={form.fitOutBudget} onChange={set("fitOutBudget")} />
            <DateIn label="Fit-out start" value={form.fitOutStartDate} onChange={set("fitOutStartDate")} />
            <DateIn label="Expected completion" value={form.fitOutExpectedEndDate} onChange={set("fitOutExpectedEndDate")} />
            <DateIn label="Actual completion" value={form.fitOutActualEndDate} onChange={set("fitOutActualEndDate")} />
            <TextIn label="Owner consent / approval ref." value={form.ownerConsentRef} onChange={set("ownerConsentRef")} />
            <TextIn label="Notes" multiline value={form.notes} onChange={set("notes")} />
          </Group>
          <Group title="Electricity and running costs" icon="flash-outline">
            <OfficeCostFields form={form} setForm={setForm} />
          </Group>
        </>
      ) : null}
      {step === 2 ? (
        <>
          <ReviewGroup title="Office details" onEdit={() => go(0)} rows={[["Building", form.name], ["Building address", form.address], ["Status", statusLabel(form.operationalStatus)], ["Unit / floor", [form.unit, form.floor && `floor ${form.floor}`].filter(Boolean).join(" · ")], ["Area", form.area ? `${form.area} ${form.areaBasis || ""}` : ""], ["Electricity connection", form.electricityConnection === "NO" ? `No · ${money(form.electricityConnectionCost)}` : form.electricityConnection === "YES" ? "Yes" : ""], ["Other recurring", form.otherMonthlyExpense ? `${money(form.otherMonthlyExpense)} / month` : ""]]} />
          <ReviewGroup title="Fit-out" onEdit={() => go(1)} rows={[["Status", titleCase(form.fitOutStatus)], ["Budget", form.fitOutBudget === "" ? "" : money(form.fitOutBudget)], ["Start", form.fitOutStartDate], ["Expected completion", form.fitOutExpectedEndDate], ["Actual completion", form.fitOutActualEndDate], ["Owner consent", form.ownerConsentRef]]} />
        </>
      ) : null}
    </Wizard>
  );
};

/* ---------- Enterprise Owner ---------- */
export const EnterpriseOwnerForm = ({ owner, onClose, onSaved }: { owner?: Json | null; onClose: () => void; onSaved: (o: Json) => void }) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState<Json>({ name: "", entityName: "", entityType: "INDIVIDUAL", phone: "", email: "", address: "", pan: "", gstin: "", notes: "", contacts: [], ...(owner || {}) });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [docs, setDocs] = useState<Picked>({});
  const companyItems = useEntityItems(form.entityType || "INDIVIDUAL");
  const set = (k: string) => (v: unknown) => setForm((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setSaving(true);
    try {
      const body = { ...form };
      ["_id", "companyId", "ownerCode", "createdBy", "createdAt", "updatedAt", "__v"].forEach((key) => delete body[key]);
      const out = owner?._id ? await updateEnterpriseOwner(owner._id, body) : await createEnterpriseOwner(body);
      const failed = hasPicked(docs) ? await attachOwnerDocs(out.owner._id, docs) : [];
      if (failed.length) {
        setError(`Owner saved, but these files could not be attached: ${failed.join(", ")}. Add them from the owner's KYC.`);
        return;
      }
      onSaved(out.owner);
      onClose();
    } catch (e) {
      setError(errorMessage(e, "Could not save the Enterprise Owner"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <FormModal title={owner?._id ? "Edit Enterprise Owner" : "Add Enterprise Owner"} onClose={onClose} onSave={save} saveLabel="Save owner" saving={saving} error={error}>
      <TextIn label="Owner name" value={form.name} onChange={set("name")} />
      <TextIn label="Company / entity" value={form.entityName} onChange={set("entityName")} />
      <SelectIn label="Owner entity type (decides the company KYC documents)" value={form.entityType || "INDIVIDUAL"} onChange={set("entityType")} options={options(meta?.entityTypes || ["INDIVIDUAL", "COMPANY"])} />
      <Pair>
        <TextIn label="Phone" keyboard="phone" value={form.phone} onChange={set("phone")} />
        <TextIn label="Email" keyboard="email" value={form.email} onChange={set("email")} />
      </Pair>
      <TextIn label="Address" value={form.address} onChange={set("address")} />
      <Pair>
        <TextIn label="PAN" value={form.pan} onChange={set("pan")} />
        <TextIn label="GSTIN" value={form.gstin} onChange={set("gstin")} />
      </Pair>
      <TextIn label="Notes" multiline value={form.notes} onChange={set("notes")} />
      <Group title="Other contacts" icon="people-outline">
        <OwnerContactsEditor contacts={form.contacts || []} onChange={(contacts) => setForm((x) => ({ ...x, contacts }))} />
      </Group>
      <DocumentSlots title="KYC documents" slots={[...OWNER_SLOTS, ...companyItems]} value={docs} onChange={setDocs} extraLabel="Other company document" onError={setError} />
    </FormModal>
  );
};

/* ---------- agreement (owner master lease or tenant agreement) ---------- */
const EMPTY_AGREEMENT: Json = {
  agreementType: "", status: "ACTIVE", signingDate: "", possessionDate: "", commencementDate: "", rentCommencementDate: "", endDate: "", billingEndDate: "", noticeDeadlineDate: "", renewalDecisionDate: "",
  lockInMonths: "", lockInEndDate: "", noticePeriodMonths: "", baseRent: "", rentDueDay: "", gstPercent: "", tdsPercent: "", depositRequired: "", tenureMonths: "", gstApplicable: "",
  escalationRule: { percent: "", everyMonths: "", firstEffectiveDate: "" },
  depositExpectedSettlementDate: "", depositConditions: "", renewalTerms: "", terminationTerms: "", notes: "", escalations: [], otherCharges: [], rentFreePeriods: [],
  proration: "DAILY", escalationTiming: "EFFECTIVE_DATE", recoverableChargeTypes: [], taxConfirmed: false, taxApprovalRef: "",
  maintenance: { method: "INCLUDED", amount: "", rate: "", area: "", note: "", passThroughAllowed: false },
  noticeReceivedDate: "", noticeExpiryDate: "", vacatingDate: "", closeOutNotes: "",
};
const DATE_KEYS = ["signingDate", "possessionDate", "commencementDate", "rentCommencementDate", "endDate", "billingEndDate", "noticeDeadlineDate", "renewalDecisionDate", "lockInEndDate", "depositExpectedSettlementDate", "noticeReceivedDate", "noticeExpiryDate", "vacatingDate"];
const fromAgreement = (a?: Json | null): Json => {
  if (!a) return EMPTY_AGREEMENT;
  const out: Json = { ...EMPTY_AGREEMENT, ...a };
  DATE_KEYS.forEach((k) => {
    out[k] = isoDate(a[k]);
  });
  ["lockInMonths", "noticePeriodMonths", "baseRent", "rentDueDay", "gstPercent", "tdsPercent", "depositRequired", "tenureMonths"].forEach((k) => {
    out[k] = a[k] ?? "";
  });
  out.gstApplicable = a.gstApplicable === true ? "YES" : a.gstApplicable === false ? "NO" : "";
  out.escalationRule = { percent: a.escalationRule?.percent ?? "", everyMonths: a.escalationRule?.everyMonths ?? "", firstEffectiveDate: isoDate(a.escalationRule?.firstEffectiveDate) };
  out.maintenance = { ...EMPTY_AGREEMENT.maintenance, ...(a.maintenance || {}), amount: a.maintenance?.amount ?? "", rate: a.maintenance?.rate ?? "", area: a.maintenance?.area ?? "" };
  out.escalations = (a.escalations || []).map((e: Json) => ({ ...e, effectiveDate: isoDate(e.effectiveDate) }));
  out.otherCharges = (a.otherCharges || []).map((c: Json) => ({ ...c, dueDate: isoDate(c.dueDate) }));
  out.rentFreePeriods = (a.rentFreePeriods || []).map((r: Json) => ({ ...r, startDate: isoDate(r.startDate), endDate: isoDate(r.endDate) }));
  return out;
};

export const AgreementForm = ({ side, officeId, agreement, tenantId, officeArea = null, onClose, onSaved }: {
  side: "OWNER" | "TENANT";
  officeId: string;
  agreement?: Json | null;
  tenantId?: string;
  officeArea?: number | null;
  onClose: () => void;
  onSaved: (out: Json) => void;
}) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState<Json>(() => fromAgreement(agreement));
  const [landlord, setLandlord] = useState<Json | null>(agreement?.enterpriseOwner || agreement?.landlord || null);
  const [enterpriseOwners, setEnterpriseOwners] = useState<Json[]>([]);
  useEffect(() => {
    if (side === "OWNER") listEnterpriseOwners().then((d) => setEnterpriseOwners(d.owners || [])).catch(() => {});
  }, [side]);
  // Older leases may still carry Database contacts; they can only be unlinked.
  const [others, setOthers] = useState<Json[]>(agreement?.otherContacts || []);
  const [amendmentNote, setAmendmentNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [docs, setDocs] = useState<Picked>({});
  const set = (k: string) => (v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const setM = (k: string) => (v: unknown) => setForm((f) => ({ ...f, maintenance: { ...f.maintenance, [k]: v } }));
  const setRule = (k: string) => (v: unknown) => setForm((f) => ({ ...f, escalationRule: { ...f.escalationRule, [k]: v } }));
  const editing = Boolean(agreement?._id);

  const save = async () => {
    setError("");
    setSaving(true);
    const body: Json = {
      ...form,
      lockInMonths: num(form.lockInMonths), noticePeriodMonths: num(form.noticePeriodMonths), baseRent: num(form.baseRent) ?? 0, rentDueDay: num(form.rentDueDay),
      gstPercent: form.gstApplicable === "NO" ? null : num(form.gstPercent), tdsPercent: num(form.tdsPercent), depositRequired: num(form.depositRequired), tenureMonths: num(form.tenureMonths),
      gstApplicable: form.gstApplicable === "YES" ? true : form.gstApplicable === "NO" ? false : null,
      escalationRule: { percent: num(form.escalationRule.percent), everyMonths: num(form.escalationRule.everyMonths), firstEffectiveDate: form.escalationRule.firstEffectiveDate || null },
      rentFreePeriods: (form.rentFreePeriods || []).map((r: Json) => ({ ...r })),
      maintenance: { ...form.maintenance, amount: num(form.maintenance.amount), rate: num(form.maintenance.rate), area: num(form.maintenance.area) },
      // Rows made by the repeating rule are rebuilt on the server from the rule.
      escalations: form.escalations.filter((e: Json) => !e.auto).map((e: Json) => ({ ...e, value: num(e.value) })),
      otherCharges: form.otherCharges.map((c: Json) => ({ ...c, amount: num(c.amount) })),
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
      const out = editing ? await updateAgreement(agreement!._id, body) : await createAgreement(officeId, { ...body, side });
      const failed = hasPicked(docs) ? await attachAgreementDocs(officeId || out.agreement.officeId, out.agreement._id, docs) : [];
      if (failed.length) {
        setError(`Agreement saved, but these files could not be attached: ${failed.join(", ")}. Add them on the Documents tab.`);
        return;
      }
      onSaved(out);
      onClose();
    } catch (e) {
      setError(errorMessage(e, "Could not save the agreement"));
    } finally {
      setSaving(false);
    }
  };

  // Tenure and lock-in fill their end dates from commencement (4.3); a typed date still wins.
  const start = form.commencementDate || form.rentCommencementDate;
  const setTenure = (v: unknown) => setForm((f) => ({ ...f, tenureMonths: v, endDate: endAfterMonths(f.commencementDate || f.rentCommencementDate, v) || f.endDate }));
  const setLockIn = (v: unknown) => setForm((f) => ({ ...f, lockInMonths: v, lockInEndDate: endAfterMonths(f.commencementDate || f.rentCommencementDate, v) || f.lockInEndDate }));
  const setStart = (k: string) => (value: string) =>
    setForm((f) => ({
      ...f,
      [k]: value,
      endDate: f.tenureMonths ? endAfterMonths(k === "commencementDate" ? value : f.commencementDate || value, f.tenureMonths) : f.endDate,
      lockInEndDate: f.lockInMonths ? endAfterMonths(k === "commencementDate" ? value : f.commencementDate || value, f.lockInMonths) : f.lockInEndDate,
    }));
  const perSqftTotal = (Number(form.maintenance.rate) || 0) * (Number(form.maintenance.area) || Number(officeArea) || 0);
  const dates: [string, string, string?][] = [
    ["signingDate", "Signing / execution"], ["possessionDate", "Possession / handover"], ["commencementDate", "Commencement / licence start"],
    ["rentCommencementDate", "Rent commencement"], ["endDate", "Agreement end / expiry", form.tenureMonths && start ? "From tenure; editable" : undefined], ["billingEndDate", "Last billable date", "If different from expiry"],
    ["lockInEndDate", "Lock-in expiry", form.lockInMonths && start ? "From lock-in; editable" : undefined], ["noticeDeadlineDate", "Notice decision deadline"], ["renewalDecisionDate", "Renewal decision date"],
  ];
  const everyOptions = [
    { key: "12", label: "1 year" }, { key: "24", label: "2 years" }, { key: "36", label: "3 years" },
    ...(form.escalationRule.everyMonths && ![12, 24, 36].includes(Number(form.escalationRule.everyMonths)) && form.escalationRule.everyMonths !== "custom" ? [{ key: String(form.escalationRule.everyMonths), label: tenureLabel(form.escalationRule.everyMonths) }] : []),
    { key: "custom", label: "Custom (months)…" },
  ];
  const updList = (key: string, i: number, k: string) => (v: unknown) => setForm((f) => ({ ...f, [key]: f[key].map((x: Json, j: number) => (j === i ? { ...x, [k]: v } : x)) }));
  const removeFrom = (key: string, i: number) => setForm((f) => ({ ...f, [key]: f[key].filter((_: Json, j: number) => j !== i) }));
  return (
    <FormModal title={`${editing ? "Edit" : "Add"} ${side === "OWNER" ? "owner master lease" : "tenant agreement"}`} onClose={onClose} onSave={save} saving={saving} error={error}>
      {side === "OWNER" ? (
        <>
          <SelectIn label="Enterprise Owner" value={landlord?._id || ""} onChange={(v) => setLandlord(enterpriseOwners.find((o) => String(o._id) === v) || null)} placeholder="Choose an Enterprise Owner" options={enterpriseOwners.map((o) => ({ key: String(o._id), label: `${o.name}${o.ownerCode ? ` · ${o.ownerCode}` : ""}` }))} />
          <Group title="Owner contacts for this lease" icon="people-outline">
            {landlord ? <OwnerContactChips owner={enterpriseOwners.find((o) => String(o._id) === String(landlord._id)) || landlord} /> : <Note>Choose the Enterprise Owner to see their contacts.</Note>}
            {others.length ? (
              <>
                <Note>Older contacts linked from the Database:</Note>
                <BtnRow>
                  {others.map((c) => (
                    <Btn key={c._id} label={`Unlink ${c.name}`} icon="close" onPress={() => setOthers((xs) => xs.filter((x) => x._id !== c._id))} />
                  ))}
                </BtnRow>
              </>
            ) : null}
          </Group>
        </>
      ) : null}
      <TextIn label="Agreement type" value={form.agreementType} onChange={set("agreementType")} placeholder="Lease deed / leave and licence" />
      <SelectIn label="Status" value={form.status} onChange={set("status")} options={options(meta?.agreementStatuses || ["DRAFT", "ACTIVE"])} />
      <TextIn label="Rent per month (₹)" keyboard="number" value={form.baseRent} onChange={set("baseRent")} />
      {dates.map(([k, l, h]) => (
        <DateIn key={k} label={l} hint={h} value={form[k]} onChange={["commencementDate", "rentCommencementDate"].includes(k) ? setStart(k) : set(k)} />
      ))}
      <YearsMonths label="Agreement tenure" total={form.tenureMonths} onChange={setTenure} />
      <YearsMonths label="Lock-in period" total={form.lockInMonths} onChange={setLockIn} />
      <Pair>
        <TextIn label="Notice period (months)" keyboard="number" value={form.noticePeriodMonths} onChange={set("noticePeriodMonths")} />
        <TextIn label="Rent due day" hint="1-31; short months use month end" keyboard="number" value={form.rentDueDay} onChange={set("rentDueDay")} />
      </Pair>
      <SelectIn label="Partial month billing" value={form.proration} onChange={set("proration")} options={[{ key: "DAILY", label: "Prorate by day" }, { key: "FULL_PERIOD", label: "Charge full period" }]} />
      <SelectIn label="Escalation timing" value={form.escalationTiming} onChange={set("escalationTiming")} options={[{ key: "EFFECTIVE_DATE", label: "Apply on effective date" }, { key: "PERIOD_START", label: "Apply from next period" }]} />
      <SelectIn label="GST applicable?" value={form.gstApplicable} onChange={set("gstApplicable")} placeholder="Not decided" options={[{ key: "YES", label: "Yes" }, { key: "NO", label: "No" }]} />
      {form.gstApplicable !== "NO" ? <TextIn label="GST %" hint="As the accountant confirms" keyboard="number" value={form.gstPercent} onChange={set("gstPercent")} /> : null}
      <TextIn label="TDS % expected" hint="Blank = none" keyboard="number" value={form.tdsPercent} onChange={set("tdsPercent")} />
      <TextIn label="Security deposit (₹)" keyboard="number" value={form.depositRequired} onChange={set("depositRequired")} />
      <DateIn label="Deposit settlement due" value={form.depositExpectedSettlementDate} onChange={set("depositExpectedSettlementDate")} />
      <Note>Tax and TDS rates are not assumed. Enter them only as the executed agreement and the accountant say.</Note>
      {form.gstPercent || form.tdsPercent ? (
        <>
          <CheckIn label="Accountant confirmed this tax treatment" value={form.taxConfirmed} onChange={set("taxConfirmed")} />
          <TextIn label="Accountant / approval reference" value={form.taxApprovalRef} onChange={set("taxApprovalRef")} />
        </>
      ) : null}
      <TextIn label="Deposit settlement conditions" multiline value={form.depositConditions} onChange={set("depositConditions")} />

      <Group title="Rent-free periods (if the agreement provides them)" action={<Btn label="Add" icon="add" onPress={() => setForm((f) => ({ ...f, rentFreePeriods: [...(f.rentFreePeriods || []), { startDate: "", endDate: "", note: "" }] }))} />}>
        {(form.rentFreePeriods || []).map((p: Json, i: number) => (
          <View key={i} style={styles.gap}>
            <Pair>
              <DateIn label="From" value={p.startDate} onChange={updList("rentFreePeriods", i, "startDate")} />
              <DateIn label="Through" value={p.endDate} onChange={updList("rentFreePeriods", i, "endDate")} />
            </Pair>
            <TextIn label="Contract note" value={p.note} onChange={updList("rentFreePeriods", i, "note")} />
            <BtnRow>
              <Btn label="Remove" icon="trash-outline" onPress={() => removeFrom("rentFreePeriods", i)} />
            </BtnRow>
          </View>
        ))}
      </Group>

      <Group title="Escalation" icon="trending-up-outline">
        <TextIn label="Repeating escalation %" keyboard="number" value={form.escalationRule.percent} onChange={setRule("percent")} placeholder="e.g. 5" />
        <SelectIn label="Every" value={String(form.escalationRule.everyMonths || "")} onChange={setRule("everyMonths")} placeholder="Choose" options={everyOptions} />
        {form.escalationRule.everyMonths === "custom" ? <TextIn label="Every how many months?" keyboard="number" value="" onChange={setRule("everyMonths")} /> : null}
        <DateIn label="First effective date" value={form.escalationRule.firstEffectiveDate} onChange={setRule("firstEffectiveDate")} />
        <Note>The rent is raised by this % on the rent in force at each date until the agreement ends; the revised rent is worked out and the history kept. Add one-off changes below.</Note>
        <View style={styles.headRow}>
          <Text variant="smallStrong" style={styles.flex}>
            Escalations (as in this contract)
          </Text>
          <Btn label="Add" icon="add" onPress={() => setForm((f) => ({ ...f, escalations: [...f.escalations, { effectiveDate: "", method: "PERCENT", value: "", note: "" }] }))} />
        </View>
        {form.escalations.length ? (
          form.escalations.map((e: Json, i: number) =>
            e.auto ? (
              <Text key={i} variant="small" color="muted">
                {fmtDate(e.effectiveDate)} · +{e.value}% · from the repeating rule
              </Text>
            ) : (
              <View key={i} style={styles.gap}>
                <DateIn label="Effective date" value={e.effectiveDate} onChange={updList("escalations", i, "effectiveDate")} />
                <Pair>
                  <SelectIn label="Method" value={e.method} onChange={updList("escalations", i, "method")} options={[{ key: "PERCENT", label: "% increase" }, { key: "AMOUNT", label: "₹ increase" }, { key: "NEW_RENT", label: "New rent" }]} />
                  <SelectIn label="On" value={e.base || "CURRENT_RENT"} onChange={updList("escalations", i, "base")} options={[{ key: "CURRENT_RENT", label: "Current rent" }, { key: "BASE_RENT", label: "Original base rent" }]} />
                </Pair>
                <Pair>
                  <TextIn label="Value" keyboard="number" value={e.value} onChange={updList("escalations", i, "value")} />
                  <TextIn label="Note" value={e.note} onChange={updList("escalations", i, "note")} />
                </Pair>
                <BtnRow>
                  <Btn label="Remove" icon="trash-outline" onPress={() => removeFrom("escalations", i)} />
                </BtnRow>
              </View>
            ),
          )
        ) : (
          <Note>No escalation</Note>
        )}
      </Group>

      <Group title="Maintenance" icon="construct-outline">
        <SelectIn label="Method" value={form.maintenance.method} onChange={setM("method")} options={[{ key: "INCLUDED", label: "Included in rent" }, { key: "FIXED", label: "Fixed amount per month" }, { key: "PER_SQFT", label: "Per sq ft per month" }, { key: "ACTUAL", label: "Actual cost / reimbursement" }, { key: "OTHER", label: "Other (see note)" }]} />
        {form.maintenance.method === "FIXED" ? <TextIn label="₹ per month" keyboard="number" value={form.maintenance.amount} onChange={setM("amount")} /> : null}
        {form.maintenance.method === "PER_SQFT" ? (
          <>
            <Pair>
              <TextIn label="₹ per sq ft" keyboard="number" value={form.maintenance.rate} onChange={setM("rate")} />
              <TextIn label={officeArea ? `Area (office: ${officeArea})` : "Area in sq ft"} keyboard="number" value={form.maintenance.area} onChange={setM("area")} />
            </Pair>
            <Text variant="small" color="muted">
              Total maintenance: {money(perSqftTotal)} per month ({form.maintenance.rate || 0} × {form.maintenance.area || officeArea || 0} sq ft)
            </Text>
          </>
        ) : null}
        <TextIn label="Note" value={form.maintenance.note} onChange={setM("note")} />
        {side === "TENANT" ? (
          <>
            <CheckIn label="This agreement allows passing landlord maintenance cost increases on to the tenant" value={form.maintenance.passThroughAllowed} onChange={setM("passThroughAllowed")} />
            {["PARKING", "UTILITIES", "REPAIRS", "OTHER"].map((type) => (
              <CheckIn
                key={type}
                label={`Recover ${titleCase(type).toLowerCase()}`}
                value={(form.recoverableChargeTypes || []).includes(type)}
                onChange={(checked) => setForm((f) => ({ ...f, recoverableChargeTypes: checked ? [...new Set([...(f.recoverableChargeTypes || []), type])] : (f.recoverableChargeTypes || []).filter((x: string) => x !== type) }))}
              />
            ))}
          </>
        ) : null}
        <Note>A landlord's maintenance increase is never passed to the tenant automatically.</Note>
      </Group>

      <Group title="Other charges" action={<Btn label="Add" icon="add" onPress={() => setForm((f) => ({ ...f, otherCharges: [...f.otherCharges, { chargeType: "PARKING", label: "", amount: "", frequency: "MONTHLY", dueDate: "" }] }))} />}>
        {form.otherCharges.map((c: Json, i: number) => (
          <View key={i} style={styles.gap}>
            <Pair>
              <SelectIn label="Type" value={c.chargeType} onChange={updList("otherCharges", i, "chargeType")} options={options(meta?.chargeTypes?.filter((t: string) => t !== "RENT" && t !== "MAINTENANCE") || ["PARKING", "UTILITIES", "OTHER"])} />
              <TextIn label="Name" value={c.label} onChange={updList("otherCharges", i, "label")} />
            </Pair>
            <Pair>
              <TextIn label="₹" keyboard="number" value={c.amount} onChange={updList("otherCharges", i, "amount")} />
              <SelectIn label="Frequency" value={c.frequency} onChange={updList("otherCharges", i, "frequency")} options={options(meta?.chargeFrequencies || ["MONTHLY", "ONE_TIME"])} />
            </Pair>
            <DateIn label="Due date" value={c.dueDate} onChange={updList("otherCharges", i, "dueDate")} />
            <BtnRow>
              <Btn label="Remove" icon="trash-outline" onPress={() => removeFrom("otherCharges", i)} />
            </BtnRow>
          </View>
        ))}
      </Group>

      <TextIn label="Renewal terms" multiline value={form.renewalTerms} onChange={set("renewalTerms")} />
      <TextIn label="Termination terms" multiline value={form.terminationTerms} onChange={set("terminationTerms")} />
      {editing ? (
        <>
          <DateIn label="Notice received" value={form.noticeReceivedDate} onChange={set("noticeReceivedDate")} />
          <DateIn label="Notice period ends" value={form.noticeExpiryDate} onChange={set("noticeExpiryDate")} />
          <DateIn label="Vacating date" value={form.vacatingDate} onChange={set("vacatingDate")} />
          <TextIn label="Handover / close-out notes" multiline value={form.closeOutNotes} onChange={set("closeOutNotes")} />
          <TextIn label="What changed (amendment note)" value={amendmentNote} onChange={setAmendmentNote} />
        </>
      ) : null}
      <DocumentSlots title="Agreement documents" types={AGREEMENT_DOC_TYPES} value={docs} onChange={setDocs} extraLabel="Document name" onError={setError} />
      {editing ? <Note>Saving rebuilds only future, untouched rows of the schedule. Paid, part-paid, promised, disputed and past rows stay exactly as they are.</Note> : null}
    </FormModal>
  );
};

/* ---------- tenant entity with its contacts ---------- */
export const TenantForm = ({ tenant, onClose, onSaved }: { tenant?: Json | null; onClose: () => void; onSaved: (t: Json) => void }) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState<Json>(() => ({ legalName: "", tradeName: "", entityType: "COMPANY", businessAddress: "", registeredAddress: "", pan: "", gstin: "", cin: "", llpin: "", tan: "", notes: "", contacts: [{ role: "PRIMARY", name: "", designation: "", phone: "", email: "" }], ...(tenant || {}) }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dupConfirm, setDupConfirm] = useState(false);
  const [docs, setDocs] = useState<Picked>({});
  const entityItems = useEntityItems(form.entityType);
  const set = (k: string) => (v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const setC = (i: number, k: string) => (v: string) => setForm((f) => ({ ...f, contacts: f.contacts.map((c: Json, j: number) => (j === i ? { ...c, [k]: v } : c)) }));
  const save = async () => {
    setSaving(true);
    try {
      const body: Json = { ...form, contacts: form.contacts.filter((c: Json) => String(c.name || "").trim()), confirmDuplicate: dupConfirm };
      ["_id", "companyId", "tenantCode", "createdBy", "createdAt", "updatedAt", "__v"].forEach((k) => delete body[k]);
      const out = tenant?._id ? await updateTenant(tenant._id, body) : await createTenant(body);
      const failed = hasPicked(docs) ? await attachTenantDocs(out.tenant._id, docs) : [];
      if (failed.length) {
        setError(`Tenant saved, but these files could not be attached: ${failed.join(", ")}. Add them on the office's Documents tab.`);
        return;
      }
      onSaved(out.tenant);
      onClose();
    } catch (e) {
      if ((e as { response?: { status?: number } })?.response?.status === 409) setDupConfirm(true);
      setError(errorMessage(e, "Could not save the tenant"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <FormModal title={tenant?._id ? `Edit ${tenant.legalName}` : "Add tenant"} onClose={onClose} onSave={save} saving={saving} saveLabel={dupConfirm ? "It's a different entity – save" : "Save tenant"} error={error}>
      <TextIn label="Legal name (as on the agreement)" value={form.legalName} onChange={set("legalName")} />
      <SelectIn label="Entity type" value={form.entityType} onChange={set("entityType")} options={options(meta?.entityTypes || ["COMPANY"])} />
      <TextIn label="Trade / brand name" value={form.tradeName} onChange={set("tradeName")} />
      <Pair>
        <TextIn label="PAN" value={form.pan} onChange={set("pan")} />
        <TextIn label="GSTIN" value={form.gstin} onChange={set("gstin")} />
      </Pair>
      <Pair>
        {form.entityType === "COMPANY" ? <TextIn label="CIN" value={form.cin} onChange={set("cin")} /> : null}
        {form.entityType === "LLP" ? <TextIn label="LLPIN" value={form.llpin} onChange={set("llpin")} /> : null}
        <TextIn label="TAN" value={form.tan} onChange={set("tan")} />
      </Pair>
      <TextIn label="Business address" value={form.businessAddress} onChange={set("businessAddress")} />
      <TextIn label="Registered address" value={form.registeredAddress} onChange={set("registeredAddress")} />
      <Group title="Contacts (add each signing authority separately)" icon="people-outline" action={<Btn label="Add" icon="add" onPress={() => setForm((f) => ({ ...f, contacts: [...f.contacts, { role: "SIGNATORY", name: "", designation: "", phone: "", email: "" }] }))} />}>
        {form.contacts.map((c: Json, i: number) => (
          <View key={c._id || i} style={styles.gap}>
            <SelectIn label="Role" value={c.role} onChange={setC(i, "role")} options={options(meta?.tenantContactRoles || ["PRIMARY", "SIGNATORY"], (r) => TENANT_CONTACT_ROLE[r] || titleCase(r))} />
            <TextIn label="Name" value={c.name} onChange={setC(i, "name")} />
            <TextIn label="Designation" value={c.designation} onChange={setC(i, "designation")} />
            <Pair>
              <TextIn label="Phone" keyboard="phone" value={c.phone} onChange={setC(i, "phone")} />
              <TextIn label="Email" keyboard="email" value={c.email} onChange={setC(i, "email")} />
            </Pair>
            <BtnRow>
              <Btn label="Remove" icon="trash-outline" onPress={() => setForm((f) => ({ ...f, contacts: f.contacts.filter((_: Json, j: number) => j !== i) }))} />
            </BtnRow>
          </View>
        ))}
      </Group>
      <TextIn label="Notes" multiline value={form.notes} onChange={set("notes")} />
      <DocumentSlots title="Company documents" slots={entityItems} value={docs} onChange={setDocs} onError={setError} />
      <Note>Signing authority papers (Aadhaar, PAN, photo) are uploaded per person on the office's Documents tab, once the signatory is saved.</Note>
    </FormModal>
  );
};

/* Pick an existing tenant, or add one. */
export const TenantPicker = ({ onPick, onClose }: { onPick: (t: Json) => void; onClose: () => void }) => {
  const { colors } = useTheme();
  const [rows, setRows] = useState<Json[]>([]);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    listTenants().then((d) => setRows(d.tenants || [])).catch(() => {});
  }, []);
  if (adding) return <TenantForm onClose={() => setAdding(false)} onSaved={(t) => onPick(t)} />;
  const shown = rows.filter((t) => `${t.legalName} ${t.tradeName} ${t.tenantCode}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <FormModal title="Choose tenant" onClose={onClose} footer={<Button label="New tenant" icon="add" onPress={() => setAdding(true)} style={styles.flex} />}>
      <TextIn value={q} onChange={setQ} placeholder="Search tenant" />
      {shown.map((t, i) => (
        <Pressable key={t._id} onPress={() => onPick(t)} accessibilityRole="button" style={[styles.pick, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
          <Text variant="bodyStrong">{t.legalName}</Text>
          <Text variant="small" color="muted">
            {[t.tenantCode, titleCase(t.entityType), t.tradeName].filter(Boolean).join(" · ")}
          </Text>
        </Pressable>
      ))}
      {!shown.length ? <Note>No tenant yet</Note> : null}
    </FormModal>
  );
};

/* ---------- landlord KYC (3) ---------- */
export const OwnerKycPanel = ({ owner, canManage, canDownload }: { owner: Json; canManage: boolean; canDownload: boolean }) => {
  const { colors } = useTheme();
  const [kyc, setKyc] = useState<Json | null>(null);
  const [error, setError] = useState("");
  const [label, setLabel] = useState("");
  const prompt = usePrompt();
  const load = () =>
    getOwnerKyc(owner._id)
      .then(setKyc)
      .catch((e) => setError(errorMessage(e, "Could not load KYC")));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner._id]);
  const upload = (row: Json | null) => async (file: { url: string; name: string }) => {
    await uploadEnterpriseDocument({ scope: "OWNER", ownerId: owner._id, checklistKey: row?.key || "", label: row?.label || label, category: "KYC", url: file.url, name: file.name });
    setLabel("");
    load();
  };
  const review = async (doc: Json | null, status: string, row?: Json) => {
    const notes = ["REJECTED", "NOT_APPLICABLE"].includes(status) ? await prompt.ask(status === "REJECTED" ? "Why is it rejected?" : "Why is it not applicable?") : "";
    if (notes === null) return;
    try {
      await reviewEnterpriseDocument(doc?._id, { status, notes, row: row ? { scope: "OWNER", ownerId: owner._id, checklistKey: row.key, label: row.label } : null });
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  if (!kyc) return <Note>{error || "Loading KYC…"}</Note>;
  const line = (row: Json | null, doc: Json | null, i: number) => {
    const latest = doc?.versions?.[doc.versions.length - 1];
    const status = doc?.status || "PENDING";
    return (
      <View key={row?.key || doc?._id || i} style={[styles.docLine, { borderTopColor: colors.divider }]}>
        <View style={styles.headRow}>
          <Text variant="bodyStrong" style={styles.flex}>
            {row?.label || doc?.label}
            {row && !row.required ? " (optional)" : ""}
          </Text>
          <Tag t={DOC_TONE[status]}>{titleCase(status)}</Tag>
        </View>
        {doc?.notes ? (
          <Text variant="small" color="muted">
            {doc.notes}
          </Text>
        ) : null}
        <BtnRow>
          {latest ? <FileLink url={latest.url} name={latest.name || doc?.label} label={`Open v${doc?.versions.length}`} canDownload={canDownload} onError={setError} /> : null}
          <FilePick
            label={latest ? "New version" : "Upload"}
            onError={setError}
            onUploaded={
              doc && !row
                ? async (file) => {
                    await uploadEnterpriseDocument({ documentId: doc._id, scope: "OWNER", ownerId: owner._id, url: file.url, name: file.name });
                    load();
                  }
                : upload(row)
            }
          />
          {canManage && latest && status !== "VERIFIED" ? <Btn label="Verify" onPress={() => review(doc, "VERIFIED")} /> : null}
          {canManage && latest && status !== "REJECTED" ? <Btn label="Reject" onPress={() => review(doc, "REJECTED")} /> : null}
          {canManage && row && !latest && status !== "NOT_APPLICABLE" ? <Btn label="N/A" onPress={() => review(null, "NOT_APPLICABLE", row)} /> : null}
        </BtnRow>
      </View>
    );
  };
  return (
    <View style={styles.gap}>
      <Text variant="small" color="muted">
        {kyc.verified}/{kyc.required} required verified · {titleCase(kyc.entityType)} owner · company documents follow the company checklist for this entity type
      </Text>
      {(kyc.rows || []).map((r: Json, i: number) => line(r, r.document, i))}
      {(kyc.extraDocuments || []).map((d: Json, i: number) => line(null, d, i))}
      <TextIn label="Other company document" value={label} onChange={setLabel} placeholder="e.g. Board resolution, MOA, GST certificate" />
      <BtnRow>
        <FilePick label="Upload" disabled={!label.trim()} onError={setError} onUploaded={upload(null)} />
      </BtnRow>
      <Note>Kept in the protected folder: only the Admin or users allowed to download client documents can open these, and every upload, review and download is logged.</Note>
      <InlineError message={error} />
      {prompt.element}
    </View>
  );
};

export const OwnerKycForm = ({ owner, canManage, canDownload, onClose }: { owner: Json; canManage: boolean; canDownload: boolean; onClose: () => void }) => (
  <FormModal title={`KYC · ${owner.name}`} onClose={onClose}>
    <OwnerKycPanel owner={owner} canManage={canManage} canDownload={canDownload} />
  </FormModal>
);



const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  flex2: { flex: 2 },
  gap: { gap: 10 },
  gap6: { gap: 6 },
  inline: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, maxWidth: "100%" },
  chipText: { flexShrink: 1 },
  slot: { gap: 6 },
  steps: { flexDirection: "row", gap: 4 },
  step: { flex: 1, alignItems: "center", gap: 4 },
  stepDot: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  pairRow: { flexDirection: "row", gap: 10 },
  choice: { flex: 1, borderWidth: 1.5, borderRadius: radius.lg, padding: 12, gap: 4 },
  headRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  pick: { paddingVertical: 12, gap: 2 },
  docLine: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, gap: 6 },
});
