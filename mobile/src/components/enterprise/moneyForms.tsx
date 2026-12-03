import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { errorMessage } from "../../api/client";
import {
  addAdjustment, addFollowUp, addLedgerEntry, addPromise, allocatePayment, createObligation, endOccupancy, listChecklists, recordNotice, recordPayment,
  saveChecklist, setDispute, type Json,
} from "../../api/enterprise";
import { currentFinancialYear, fmtDate, isoDate, money, noticeEndDate, num, options, statusOptions, titleCase } from "../../lib/enterprise";
import { useTheme } from "../../theme/ThemeProvider";
import { Text } from "../../ui";
import { Btn, BtnRow, CheckIn, DateIn, FilePick, FormModal, Group, Note, Pair, SelectIn, TextIn, useEnterpriseMeta } from "./kit";
import { PendingFiles } from "./forms";

/*
 * Money and lifecycle forms for Enterprise Offices, as the web's
 * enterpriseForms.jsx: payments with allocation, promise / follow-up /
 * dispute / adjustment, charges, ledger entries, notice and end of occupancy,
 * plus the Admin's document checklists.
 */

/* Record money received or paid (2.5): one transfer split across several items, cash and TDS apart. */
export const PaymentForm = ({ officeId, direction, obligations = [], transaction, onClose, onSaved }: {
  officeId: string;
  direction: "PAYABLE" | "RECEIVABLE";
  obligations?: Json[];
  transaction?: Json | null;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const meta = useEnterpriseMeta();
  const { colors } = useTheme();
  const open = useMemo(() => obligations.filter((o) => o.direction === direction && o.balance > 0).sort((a, b) => +new Date(a.dueDate) - +new Date(b.dueDate)), [obligations, direction]);
  const [form, setForm] = useState<Json>({ date: isoDate(new Date()), amount: "", tdsAmount: "", mode: "BANK_TRANSFER", reference: "", bankReference: "", tdsCertificateRef: "", notes: "" });
  const [alloc, setAlloc] = useState<Record<string, { cash?: unknown; tds?: unknown }>>({});
  const [files, setFiles] = useState<Json[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k: string) => (v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const available = transaction ? { cash: transaction.unallocatedCash, tds: transaction.unallocatedTds } : { cash: Number(form.amount) || 0, tds: Number(form.tdsAmount) || 0 };
  const used = Object.values(alloc).reduce<{ cash: number; tds: number }>((a, x) => ({ cash: a.cash + (Number(x.cash) || 0), tds: a.tds + (Number(x.tds) || 0) }), { cash: 0, tds: 0 });
  const autoFill = () => {
    let cash = available.cash;
    let tds = available.tds;
    const next: typeof alloc = {};
    open.forEach((o) => {
      if (cash <= 0 && tds <= 0) return;
      const t = Math.min(tds, Math.max(0, (o.tdsExpected || 0) - (o.paidTds || 0)), o.balance);
      const c = Math.min(cash, o.balance - t);
      if (c > 0 || t > 0) next[o._id] = { cash: Math.round(c * 100) / 100, tds: Math.round(t * 100) / 100 };
      cash -= c;
      tds -= t;
    });
    setAlloc(next);
  };
  const save = async () => {
    setError("");
    setSaving(true);
    const allocations = Object.entries(alloc)
      .map(([obligationId, a]) => ({ obligationId, cash: Number(a.cash) || 0, tds: Number(a.tds) || 0 }))
      .filter((a) => a.cash > 0 || a.tds > 0);
    try {
      if (transaction) await allocatePayment(transaction._id, { allocations });
      else await recordPayment(officeId, { ...form, direction, amount: Number(form.amount) || 0, tdsAmount: Number(form.tdsAmount) || 0, allocations, attachments: files });
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e, "Could not save the payment"));
    } finally {
      setSaving(false);
    }
  };
  const isPay = direction === "PAYABLE";
  const setAl = (id: string, k: "cash" | "tds") => (v: string) => setAlloc((a) => ({ ...a, [id]: { ...a[id], [k]: v } }));
  return (
    <FormModal title={transaction ? "Allocate the rest of this payment" : isPay ? "Record payment to landlord" : "Record money received from tenant"} onClose={onClose} onSave={save} saving={saving} error={error}>
      {!transaction ? (
        <>
          <DateIn label="Date" value={form.date} onChange={set("date")} />
          <Pair>
            <TextIn label={isPay ? "Cash paid (₹)" : "Cash received (₹)"} keyboard="number" value={form.amount} onChange={set("amount")} />
            <TextIn label={isPay ? "TDS we deducted (₹)" : "TDS tenant deducted (₹)"} keyboard="number" value={form.tdsAmount} onChange={set("tdsAmount")} />
          </Pair>
          <SelectIn label="Mode" value={form.mode} onChange={set("mode")} options={options(meta?.paymentModes || ["BANK_TRANSFER"])} />
          <Pair>
            <TextIn label="Reference" value={form.reference} onChange={set("reference")} />
            <TextIn label="Bank / UTR ref." value={form.bankReference} onChange={set("bankReference")} />
          </Pair>
          <TextIn label="TDS certificate ref." value={form.tdsCertificateRef} onChange={set("tdsCertificateRef")} />
          <TextIn label="Notes" value={form.notes} onChange={set("notes")} />
          <PendingFiles files={files} setFiles={setFiles} onError={setError} label={isPay ? "Payment proof / bank advice" : "Receipt / bank advice"} />
        </>
      ) : (
        <Text variant="body">
          Unallocated: {money(transaction.unallocatedCash)} cash, {money(transaction.unallocatedTds)} TDS
        </Text>
      )}
      <Group title="Settle these items" action={<Btn label="Fill oldest first" onPress={autoFill} />}>
        {open.length ? (
          open.map((o, i) => (
            <View key={o._id} style={[styles.alloc, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
              <Text variant="bodyStrong">{o.label || titleCase(o.chargeType)}</Text>
              <Text variant="small" color="muted">
                due {fmtDate(o.dueDate)} · balance {money(o.balance)}
                {o.daysOverdue ? ` · ${o.daysOverdue} days late` : ""} · TDS expected {money(o.tdsExpected)}
              </Text>
              <Pair>
                <TextIn label="Cash" keyboard="number" value={alloc[o._id]?.cash ?? ""} onChange={setAl(o._id, "cash")} />
                <TextIn label="TDS" keyboard="number" value={alloc[o._id]?.tds ?? ""} onChange={setAl(o._id, "tds")} />
              </Pair>
            </View>
          ))
        ) : (
          <Note>Nothing outstanding on this side</Note>
        )}
      </Group>
      <Text variant="small" color="muted">
        Allocated {money(used.cash)} cash of {money(available.cash)} · {money(used.tds)} TDS of {money(available.tds)}. Anything left stays unallocated on the payment.
      </Text>
    </FormModal>
  );
};

/* Promise, follow-up, dispute or adjustment on one item. */
export const ObligationActionForm = ({ obligation, action, onClose, onSaved }: { obligation: Json; action: "promise" | "followup" | "dispute" | "adjust"; onClose: () => void; onSaved: () => void }) => {
  const [form, setForm] = useState<Json>({ promisedDate: "", amount: "", note: "", nextFollowUpAt: "", reason: obligation.disputeReason || "", kind: "ADJUSTMENT" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k: string) => (v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const titles = { promise: "Promise to pay", followup: "Follow-up", dispute: obligation.disputed ? "Close dispute" : "Mark disputed", adjust: "Waive or adjust" };
  const save = async () => {
    setSaving(true);
    try {
      if (action === "promise") await addPromise(obligation._id, { promisedDate: form.promisedDate, amount: num(form.amount), note: form.note });
      if (action === "followup") await addFollowUp(obligation._id, { note: form.note, nextFollowUpAt: form.nextFollowUpAt });
      if (action === "dispute") await setDispute(obligation._id, { disputed: !obligation.disputed, reason: form.reason });
      if (action === "adjust") await addAdjustment(obligation._id, { amount: num(form.amount), reason: form.reason, kind: form.kind });
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e, "Could not save"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <FormModal title={`${titles[action]} · ${obligation.label || titleCase(obligation.chargeType)}`} onClose={onClose} onSave={save} saving={saving} error={error}>
      <Text variant="small" color="muted">
        Balance {money(obligation.balance)} · due {fmtDate(obligation.dueDate)}
      </Text>
      {action === "promise" ? (
        <>
          <DateIn label="Promised date" value={form.promisedDate} onChange={set("promisedDate")} />
          <TextIn label="Promised amount" keyboard="number" value={form.amount} onChange={set("amount")} />
          <TextIn label="Note" value={form.note} onChange={set("note")} />
          <Note>A promise is a follow-up, not a payment. The balance stays until money is recorded.</Note>
        </>
      ) : null}
      {action === "followup" ? (
        <>
          <TextIn label="What happened" multiline value={form.note} onChange={set("note")} />
          <DateIn label="Next follow-up" value={form.nextFollowUpAt} onChange={set("nextFollowUpAt")} />
        </>
      ) : null}
      {action === "dispute" && !obligation.disputed ? <TextIn label="What is disputed" multiline value={form.reason} onChange={set("reason")} /> : null}
      {action === "adjust" ? (
        <>
          <SelectIn label="Kind" value={form.kind} onChange={set("kind")} options={[{ key: "ADJUSTMENT", label: "Adjustment" }, { key: "WAIVER", label: "Waiver" }]} />
          <TextIn label="Amount" keyboard="number" value={form.amount} onChange={set("amount")} />
          <TextIn label="Reason (kept for audit)" multiline value={form.reason} onChange={set("reason")} />
        </>
      ) : null}
    </FormModal>
  );
};

/* A one-off charge, or an actual-cost bill (e.g. landlord's maintenance at actuals). */
export const ChargeForm = ({ officeId, direction, agreementId, onClose, onSaved }: { officeId: string; direction: "PAYABLE" | "RECEIVABLE"; agreementId?: string; onClose: () => void; onSaved: () => void }) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState<Json>({ chargeType: "MAINTENANCE", label: "", dueDate: "", gross: "", gstPercent: "", tdsExpected: "", billReference: "", notes: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k: string) => (v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    setSaving(true);
    try {
      await createObligation(officeId, { ...form, direction, agreementId, gross: num(form.gross), gstPercent: num(form.gstPercent), tdsExpected: num(form.tdsExpected) });
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e, "Could not save"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <FormModal title={direction === "PAYABLE" ? "Add landlord bill / charge" : "Add tenant charge"} onClose={onClose} onSave={save} saving={saving} error={error}>
      <SelectIn label="Type" value={form.chargeType} onChange={set("chargeType")} options={options(meta?.chargeTypes || [])} />
      <TextIn label="Name" value={form.label} onChange={set("label")} placeholder="e.g. CAM Oct 2026 (actuals)" />
      <DateIn label="Due date" value={form.dueDate} onChange={set("dueDate")} />
      <TextIn label="Amount before tax (₹)" keyboard="number" value={form.gross} onChange={set("gross")} />
      <Pair>
        <TextIn label="GST %" hint="Blank = none" keyboard="number" value={form.gstPercent} onChange={set("gstPercent")} />
        <TextIn label="TDS expected (₹)" keyboard="number" value={form.tdsExpected} onChange={set("tdsExpected")} />
      </Pair>
      <TextIn label="Bill reference" value={form.billReference} onChange={set("billReference")} />
      <TextIn label="Notes" value={form.notes} onChange={set("notes")} />
    </FormModal>
  );
};

/* Deposit entry (2.8), fit-out expense (2.9), registration / stamp duty (4.5), electricity bill (5.2) or TDS / GST record (6.2, 7). */
const LEDGER_TITLES: Record<string, string> = { DEPOSIT: "Deposit entry", EXPENSE: "Fit-out expense", AGREEMENT_EXPENSE: "Registration / agreement expense", ELECTRICITY: "Electricity bill", TAX: "TDS / GST record" };
const DEPOSIT_LABEL: Record<string, string> = { REQUIRED: "Amount required", PAID: "Paid to landlord", COLLECTED: "Collected from tenant", REFUND: "Refund", DEDUCTION: "Deduction", ADJUSTMENT: "Adjustment" };
const EXPENSE_LABEL: Record<string, string> = { REGISTRATION: "Registration charges", STAMP_DUTY: "Stamp duty", LEGAL_FEES: "Legal / drafting fees", OTHER: "Other" };
export const LedgerForm = ({ officeId, kind, side, agreementId, defaults = {}, onClose, onSaved }: {
  officeId: string;
  kind: "DEPOSIT" | "EXPENSE" | "AGREEMENT_EXPENSE" | "ELECTRICITY" | "TAX";
  side?: "OWNER" | "TENANT";
  agreementId?: string;
  defaults?: Json;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const meta = useEnterpriseMeta();
  const [form, setForm] = useState<Json>({
    entryType: side === "OWNER" ? "PAID" : "COLLECTED", date: isoDate(new Date()), amount: "", amountPaid: "", category: "CIVIL", vendor: "", reference: "", reason: "", expectedSettlementDate: "", warrantyUntil: "", notes: "",
    side: side || "OWNER", expenseType: "REGISTRATION", paymentDate: "", billingMonth: isoDate(new Date()), dueDate: "", provider: "", portalAmount: "",
    taxType: "TDS", taxStatus: "PENDING", financialYear: currentFinancialYear(), period: "", baseAmount: "", rate: "", ...defaults,
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [files, setFiles] = useState<Json[]>([]);
  const set = (k: string) => (v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const types: string[] = (meta?.depositEntryTypes || []).filter((t: string) => (side === "OWNER" ? t !== "COLLECTED" : t !== "PAID"));
  const other = ["AGREEMENT_EXPENSE", "ELECTRICITY", "TAX"].includes(kind);
  const save = async () => {
    setSaving(true);
    try {
      const sideNow = kind === "DEPOSIT" ? side : other && kind !== "ELECTRICITY" ? form.side : side;
      await addLedgerEntry(officeId, {
        ...form, kind, side: sideNow, agreementId: kind === "DEPOSIT" ? agreementId : undefined,
        amount: num(form.amount), amountPaid: num(form.amountPaid), portalAmount: num(form.portalAmount), baseAmount: num(form.baseAmount), rate: num(form.rate),
        // Electricity is billed by month: the first of the picked month.
        billingMonth: form.billingMonth ? `${String(form.billingMonth).slice(0, 7)}-01` : "", attachments: files,
      });
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e, "Could not save"));
    } finally {
      setSaving(false);
    }
  };
  if (other) {
    return (
      <FormModal title={LEDGER_TITLES[kind]} onClose={onClose} onSave={save} saving={saving} error={error}>
        {kind !== "ELECTRICITY" ? (
          <SelectIn label={kind === "TAX" ? "Side" : "Agreement"} value={form.side} onChange={set("side")} options={[{ key: "OWNER", label: kind === "TAX" ? "Landlord side (we deduct / pay)" : "Landlord agreement" }, { key: "TENANT", label: kind === "TAX" ? "Tenant side (tenant deducts / we collect)" : "Tenant agreement" }]} />
        ) : null}
        {kind === "AGREEMENT_EXPENSE" ? <SelectIn label="Expense" value={form.expenseType} onChange={set("expenseType")} options={(meta?.agreementExpenseTypes || ["REGISTRATION", "STAMP_DUTY", "LEGAL_FEES", "OTHER"]).map((v: string) => ({ key: v, label: EXPENSE_LABEL[v] || titleCase(v) }))} /> : null}
        {kind === "ELECTRICITY" ? (
          <>
            <DateIn label="Billing month" value={form.billingMonth} onChange={set("billingMonth")} hint="Any day in the month" />
            <TextIn label="Provider / billed by" value={form.provider} onChange={set("provider")} />
          </>
        ) : null}
        {kind === "TAX" ? (
          <>
            <SelectIn label="Tax" value={form.taxType} onChange={set("taxType")} options={(meta?.taxTypes || ["TDS", "GST"]).map((v: string) => ({ key: v, label: v }))} />
            <Pair>
              <TextIn label="Financial year" value={form.financialYear} onChange={set("financialYear")} placeholder="2026-27" />
              <TextIn label="Quarter / month" value={form.period} onChange={set("period")} placeholder="Q3 or Nov 2026" />
            </Pair>
            <Pair>
              <TextIn label="Taxable amount (₹)" keyboard="number" value={form.baseAmount} onChange={set("baseAmount")} />
              <TextIn label="Rate %" keyboard="number" value={form.rate} onChange={set("rate")} hint="As confirmed by the accountant" />
            </Pair>
            <SelectIn label="Status" value={form.taxStatus} onChange={set("taxStatus")} options={(meta?.taxStatuses || ["PENDING"]).map((v: string) => ({ key: v, label: titleCase(v) }))} />
          </>
        ) : null}
        <DateIn label={kind === "ELECTRICITY" ? "Bill date" : "Date"} value={form.date} onChange={set("date")} />
        <TextIn label={kind === "TAX" ? `${form.taxType} amount (₹)` : kind === "ELECTRICITY" ? "Bill amount (₹)" : "Amount (₹)"} keyboard="number" value={form.amount} onChange={set("amount")} />
        {kind === "ELECTRICITY" ? (
          <>
            <DateIn label="Due date" value={form.dueDate} onChange={set("dueDate")} />
            <TextIn label="Amount on the electricity board portal (₹)" hint="IVRS check" keyboard="number" value={form.portalAmount} onChange={set("portalAmount")} />
          </>
        ) : null}
        {kind !== "TAX" ? <TextIn label="Paid so far (₹)" hint={kind === "AGREEMENT_EXPENSE" ? "Blank = paid in full" : undefined} keyboard="number" value={form.amountPaid} onChange={set("amountPaid")} /> : null}
        <DateIn label={kind === "TAX" ? "Deposit / payment date" : "Payment date"} value={form.paymentDate} onChange={set("paymentDate")} />
        <TextIn label={kind === "TAX" ? "Challan / certificate no." : "Reference"} value={form.reference} onChange={set("reference")} />
        <TextIn label="Notes" value={form.notes} onChange={set("notes")} />
        <PendingFiles files={files} setFiles={setFiles} onError={setError} label={kind === "TAX" ? "Challan / TDS certificate / GST invoice" : kind === "ELECTRICITY" ? "Bill / receipt" : "Receipt / proof"} />
      </FormModal>
    );
  }
  return (
    <FormModal title={kind === "DEPOSIT" ? `${side === "OWNER" ? "Landlord" : "Tenant"} deposit entry` : "Fit-out expense"} onClose={onClose} onSave={save} saving={saving} error={error}>
      {kind === "DEPOSIT" ? (
        <SelectIn label="Entry" value={form.entryType} onChange={set("entryType")} options={types.map((t) => ({ key: t, label: DEPOSIT_LABEL[t] || titleCase(t) }))} />
      ) : (
        <SelectIn label="Category" value={form.category} onChange={set("category")} options={options(meta?.expenseCategories || [])} />
      )}
      <DateIn label="Date" value={form.date} onChange={set("date")} />
      <TextIn label={kind === "EXPENSE" ? "Bill amount (₹)" : "Amount (₹)"} keyboard="number" value={form.amount} onChange={set("amount")} />
      {kind === "EXPENSE" ? (
        <>
          <TextIn label="Paid to vendor so far (₹)" keyboard="number" value={form.amountPaid} onChange={set("amountPaid")} />
          <TextIn label="Vendor" value={form.vendor} onChange={set("vendor")} />
          <DateIn label="Warranty until" value={form.warrantyUntil} onChange={set("warrantyUntil")} />
        </>
      ) : null}
      {kind === "DEPOSIT" && ["DEDUCTION", "ADJUSTMENT"].includes(form.entryType) ? <TextIn label="Reason" value={form.reason} onChange={set("reason")} /> : null}
      {kind === "DEPOSIT" ? <DateIn label="Expected settlement date" value={form.expectedSettlementDate} onChange={set("expectedSettlementDate")} /> : null}
      <TextIn label="Reference" value={form.reference} onChange={set("reference")} />
      <TextIn label="Notes" value={form.notes} onChange={set("notes")} />
      <PendingFiles files={files} setFiles={setFiles} onError={setError} label={kind === "EXPENSE" ? "Vendor invoice / receipt" : "Receipt / proof"} />
    </FormModal>
  );
};

/* Record a notice period (11): start and length; the expected vacating date is worked out and can be corrected. */
export const NoticeForm = ({ agreement, onClose, onSaved }: { agreement: Json; onClose: () => void; onSaved: () => void }) => {
  const [form, setForm] = useState<Json>({ activationDate: isoDate(new Date()), unit: agreement?.noticePeriodMonths ? "months" : "days", length: agreement?.noticePeriodMonths || 30, expectedVacatingDate: "", givenBy: agreement?.side === "OWNER" ? "LANDLORD" : "TENANT", remarks: "" });
  const [file, setFile] = useState<{ url: string; name: string } | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k: string) => (v: unknown) => setForm((f) => ({ ...f, [k]: v, ...(["activationDate", "unit", "length"].includes(k) ? { expectedVacatingDate: "" } : {}) }));
  const worked = noticeEndDate(form.activationDate, form.unit === "months" ? { months: Number(form.length) } : { days: Number(form.length) });
  const expected = form.expectedVacatingDate || worked;
  const save = async () => {
    if (!form.activationDate || !expected) return setError("Enter the notice start and its length.");
    setSaving(true);
    setError("");
    try {
      await recordNotice(agreement._id, {
        activationDate: form.activationDate,
        ...(form.unit === "months" ? { durationMonths: Number(form.length) } : { durationDays: Number(form.length) }),
        expectedVacatingDate: form.expectedVacatingDate || undefined,
        givenBy: form.givenBy,
        remarks: form.remarks,
        documentUrl: file?.url,
        documentName: file?.name,
      });
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e, "Could not record the notice"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <FormModal title={`Record notice · ${agreement?.agreementCode || ""}`} onClose={onClose} onSave={save} saving={saving} saveLabel="Save notice" error={error}>
      <DateIn label="Notice activation date" value={form.activationDate} onChange={set("activationDate")} />
      <SelectIn label="Notice given by" value={form.givenBy} onChange={set("givenBy")} options={[{ key: "TENANT", label: "Tenant" }, { key: "COMPANY", label: "The Office On Rent" }, { key: "LANDLORD", label: "Landlord" }]} />
      <Pair>
        <TextIn label="Notice duration" keyboard="number" value={form.length} onChange={set("length")} />
        <SelectIn label="In" value={form.unit} onChange={set("unit")} options={[{ key: "months", label: "Months" }, { key: "days", label: "Days" }]} />
      </Pair>
      <DateIn label="Expected vacating date" hint={form.expectedVacatingDate ? "Changed by hand" : "Worked out"} value={expected} onChange={(v) => setForm((f) => ({ ...f, expectedVacatingDate: v }))} />
      <BtnRow>
        <FilePick label={file ? `Notice: ${file.name}` : "Attach notice letter"} onError={setError} onUploaded={(f) => setFile(f)} />
      </BtnRow>
      <TextIn label="Remarks" multiline value={form.remarks} onChange={set("remarks")} />
      <Note>{`From ${form.activationDate ? fmtDate(form.activationDate) : "the start date"} the agreement shows as on notice, the office as Notice Period and as an upcoming vacancy; the assigned employee and management get an alert that day.`}</Note>
    </FormModal>
  );
};

/* End the current tenant's occupancy (12.1); everything stays as history. */
export const EndOccupancyForm = ({ office, agreement, tenant, onClose, onSaved }: { office: Json; agreement?: Json | null; tenant?: Json | null; onClose: () => void; onSaved: () => void }) => {
  const meta = useEnterpriseMeta();
  const expected = isoDate(agreement?.notice?.expectedVacatingDate || agreement?.noticeExpiryDate || new Date());
  const today = isoDate(new Date());
  const [form, setForm] = useState<Json>({ vacatingDate: expected < today ? expected : today, billingEndDate: "", reason: "", nextStatus: "READY_VACANT", closeOutNotes: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k: string) => (v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    if (!form.vacatingDate) return setError("Enter the vacating date.");
    if (form.vacatingDate > today) return setError("The vacating date can be today or earlier.");
    setSaving(true);
    setError("");
    try {
      await endOccupancy(office._id, { ...form, billingEndDate: form.billingEndDate || undefined });
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e, "Could not end the occupancy"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <FormModal title={`End occupancy · ${tenant?.legalName || ""}`} onClose={onClose} onSave={save} saving={saving} saveLabel="End occupancy" error={error}>
      <DateIn label="Vacating date" hint="Today or earlier" value={form.vacatingDate} onChange={set("vacatingDate")} />
      <DateIn label="Last billable date" hint="Blank = vacating date" value={form.billingEndDate} onChange={set("billingEndDate")} />
      <SelectIn label="Office status after" value={form.nextStatus} onChange={set("nextStatus")} options={statusOptions((meta?.operationalStatuses || ["READY_VACANT"]).filter((s: string) => !["OCCUPIED", "NOTICE_EXIT", "TENANT_ONBOARDING"].includes(s)))} />
      <TextIn label="Reason" value={form.reason} onChange={set("reason")} placeholder="Notice served / lease expired / moved out" />
      <TextIn label="Handover / close-out notes" multiline value={form.closeOutNotes} onChange={set("closeOutNotes")} />
      <Note>{`${tenant?.legalName || "The tenant"}'s record, agreement ${agreement?.agreementCode || ""}, documents, payments, deposits and TDS / GST stay in the office's occupancy history. Deposit refunds are recorded on the Deposits tab. You can then add the next tenant.`}</Note>
    </FormModal>
  );
};

/* Admin: the company's document checklist per tenant entity type (2.4). */
export const ChecklistAdmin = ({ onClose }: { onClose: () => void }) => {
  const [lists, setLists] = useState<Json[]>([]);
  const [type, setType] = useState("COMPANY");
  const [items, setItems] = useState<Json[]>([]);
  const [note, setNote] = useState("");
  const [sourceVersion, setSourceVersion] = useState("");
  const [sourceConfirmed, setSourceConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const choose = (t: string, ls: Json[]) => {
    const c = ls.find((l) => l.entityType === t);
    setType(t);
    setItems(c ? c.items.map((i: Json) => ({ ...i })) : []);
    setNote(c?.sourceNote || "");
    setSourceVersion(c?.sourceVersion || "");
    setSourceConfirmed(c?.sourceConfirmed === true);
    setSaved("");
  };
  useEffect(() => {
    listChecklists()
      .then((d) => {
        setLists(d.checklists || []);
        choose("COMPANY", d.checklists || []);
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);
  const save = async () => {
    setSaving(true);
    try {
      const out = await saveChecklist(type, { items, sourceNote: note, sourceVersion, sourceConfirmed });
      setLists((ls) => ls.map((l) => (l.entityType === type ? { ...l, items: out.checklist.items, custom: true } : l)));
      setSaved("Saved");
      setError("");
    } catch (e) {
      setError(errorMessage(e, "Could not save"));
    } finally {
      setSaving(false);
    }
  };
  const upd = (i: number, k: string) => (v: unknown) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const current = lists.find((l) => l.entityType === type);
  return (
    <FormModal title="Document checklists" onClose={onClose} onSave={save} saving={saving} saveLabel={`Save ${titleCase(type)} list`} error={error}>
      <SelectIn label="Entity type" value={type} onChange={(t) => choose(t, lists)} options={lists.map((l) => ({ key: l.entityType, label: `${titleCase(l.entityType)} · ${l.items.length}` }))} />
      {saved ? (
        <Text variant="smallStrong" color="primary">
          {saved}
        </Text>
      ) : null}
      {current?.sourceNeedsConfirmation ? <Note>Confirm this list against the latest entity-wise checklist before relying on it for tenant onboarding.</Note> : null}
      <Note>{`${current?.custom ? `Company list${current.updatedByName ? `, last changed by ${current.updatedByName}` : ""}.` : "Starting list from existing company onboarding records."} Signatory items are asked once per signing authority.`}</Note>
      {items.map((it, i) => (
        <Group key={i} title={it.label || `Document ${i + 1}`} action={<Btn label="Remove" icon="trash-outline" onPress={() => setItems((xs) => xs.filter((_, j) => j !== i))} />}>
          <TextIn label="Document" value={it.label} onChange={upd(i, "label")} />
          <SelectIn label="Who" value={it.scope} onChange={upd(i, "scope")} options={[{ key: "ENTITY", label: "The entity" }, { key: "SIGNATORY", label: "Each signatory" }, { key: "AGREEMENT", label: "The agreement" }]} />
          <TextIn label="Hint" value={it.hint} onChange={upd(i, "hint")} />
          <CheckIn label="Required" value={it.required !== false} onChange={upd(i, "required")} />
        </Group>
      ))}
      <BtnRow>
        <Btn label="Add document" icon="add" onPress={() => setItems((xs) => [...xs, { label: "", scope: "ENTITY", required: true, hint: "" }])} />
      </BtnRow>
      <TextIn label="Where this list comes from" value={note} onChange={setNote} />
      <TextIn label="Checklist version / effective date" value={sourceVersion} onChange={setSourceVersion} placeholder="e.g. Entity checklist v3, 18 Nov 2026" />
      <CheckIn label="I confirmed these items against the approved company checklist" value={sourceConfirmed} onChange={setSourceConfirmed} />
    </FormModal>
  );
};

const styles = StyleSheet.create({
  alloc: { paddingTop: 10, gap: 6 },
});
