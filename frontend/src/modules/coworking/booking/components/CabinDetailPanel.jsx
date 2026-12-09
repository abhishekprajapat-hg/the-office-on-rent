import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Ban,
  BellRing,
  CalendarPlus,
  FileText,
  History,
  IndianRupee,
  LogOut,
  Mail,
  MoveRight,
  Pencil,
  Phone,
  RotateCcw,
  Timer,
  UserPlus,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { Button, cn } from "../../../../components/ui";
import { formatCurrency, formatDate } from "../../../../utils/format";
import { STATUS_META } from "../cabinData";
import DocumentChecklist from "./DocumentChecklist";
import { usePermissions } from "../../../../context/usePermissions";
import { isRestrictedClientFile, RESTRICTED_DOCUMENT_NOTE } from "../../../../utils/clientDocumentAccess";
import { noticeEndDate, todayIso } from "../../../../utils/noticePeriod";
import { uploadFile } from "../../../../services/uploadService";

const signedInUser = () => { try { return JSON.parse(localStorage.getItem("user") || "{}"); } catch { return {}; } };

/*
 * Record a client's notice (Enhancement Nov 2026, 11): when it starts and how
 * many days it runs; the expected vacating date is worked out and can be
 * corrected to match what was agreed.
 */
const NoticeForm = ({ contract, onSave, onCancel }) => {
  const [form, setForm] = useState({ activationDate: todayIso(), unit: "DAYS", duration: String(contract.noticePeriodDays ?? 30), givenBy: "CLIENT", remarks: "", expectedVacatingDate: "" });
  const [doc, setDoc] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const n = Number(form.duration) || 0;
  const expected = form.expectedVacatingDate || noticeEndDate(form.activationDate, form.unit === "MONTHS" ? { months: n } : { days: n });
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value, ...(["activationDate", "unit", "duration"].includes(key) ? { expectedVacatingDate: "" } : {}) }));
  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { setError("File is over the 10 MB limit."); return; }
    setBusy(true); setError("");
    try {
      const saved = await uploadFile(file, "coworking-documents");
      setDoc({ url: saved.url, fileName: saved.fileName || file.name, size: saved.size || file.size, type: saved.mimeType || file.type, uploadedAt: new Date().toISOString() });
    } catch (e) { setError(e.message || "Upload failed"); } finally { setBusy(false); }
  };
  const save = () => {
    const me = signedInUser();
    onSave({
      activationDate: form.activationDate,
      durationDays: form.unit === "DAYS" ? n : 0,
      durationMonths: form.unit === "MONTHS" ? n : 0,
      expectedVacatingDate: expected,
      givenBy: form.givenBy,
      remarks: form.remarks,
      document: doc,
      recordedBy: me.name || me.email || "",
      recordedById: me._id || me.id || "",
    });
  };
  const field = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[12.5px] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 p-2.5 dark:border-amber-500/30 dark:bg-amber-500/10">
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11.5px] font-medium text-slate-700 dark:text-slate-300">Notice starts<input type="date" className={field} value={form.activationDate} onChange={set("activationDate")} /></label>
        <label className="text-[11.5px] font-medium text-slate-700 dark:text-slate-300">Notice period
          <span className="mt-1 flex gap-1"><input type="number" min="1" className={field.replace("mt-1 ", "")} value={form.duration} onChange={set("duration")} /><select className={field.replace("mt-1 w-full", "w-24")} value={form.unit} onChange={set("unit")}><option value="DAYS">days</option><option value="MONTHS">months</option></select></span>
        </label>
        <label className="col-span-2 text-[11.5px] font-medium text-slate-700 dark:text-slate-300">Notice given by<select className={field} value={form.givenBy} onChange={set("givenBy")}><option value="CLIENT">Client</option><option value="COMPANY">The Office On Rent</option></select></label>
        <label className="col-span-2 text-[11.5px] font-medium text-slate-700 dark:text-slate-300">Expected vacating date<input type="date" className={field} value={expected} onChange={set("expectedVacatingDate")} /></label>
        <label className="col-span-2 text-[11.5px] font-medium text-slate-700 dark:text-slate-300">Remarks<textarea rows={2} className={field} value={form.remarks} onChange={set("remarks")} /></label>
        <label className="col-span-2 text-[11.5px] font-medium text-slate-700 dark:text-slate-300">Notice document (letter / email)
          <input type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" className="mt-1 block w-full text-[12px]" onChange={pick} disabled={busy} />
          <span className="text-[11px] text-slate-500">{busy ? "Uploading…" : doc ? `Attached: ${doc.fileName}` : "Optional"}</span>
        </label>
        {error ? <div className="col-span-2 text-[11.5px] text-rose-600">{error}</div> : null}
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={!form.activationDate || !expected || busy} onClick={save}>Save notice</Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
};

/*
 * Everything known about one cabin, in the order a manager asks for it:
 * who is in it now, on what terms, and who was in it before.
 *
 * The previous-client count is a first-class number here rather than a footnote.
 * It is what tells you whether a cabin churns - a cabin on its fifth tenant in
 * two years is a different proposition to one on its first, and that only shows
 * up if the count is on the screen.
 */

const DAY = 24 * 60 * 60 * 1000;
const daysBetween = (from, to) => Math.max(0, Math.round((new Date(to) - new Date(from)) / DAY));
const monthsBetween = (from, to) => Math.max(1, Math.round(daysBetween(from, to) / 30));

const initials = (name = "") =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

const Row = ({ label, value, icon: Icon, mono }) => (
  <div className="flex items-baseline gap-3 py-1">
    <dt className="flex w-[104px] shrink-0 items-center gap-1.5 text-[11.5px] text-slate-500 dark:text-slate-400">
      {Icon ? <Icon aria-hidden="true" size={12} /> : null}
      {label}
    </dt>
    <dd
      className={cn(
        "min-w-0 flex-1 break-words text-[12.5px] text-slate-800 dark:text-slate-200",
        mono && "font-mono text-[12px]",
      )}
    >
      {value}
    </dd>
  </div>
);

const Section = ({ title, count, icon: Icon, children, className }) => (
  <section className={cn("border-t border-slate-200 pt-3 dark:border-slate-800", className)}>
    <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
      {Icon ? <Icon aria-hidden="true" size={13} /> : null}
      {title}
      {count !== undefined ? (
        <span className="rounded-full bg-slate-100 px-1.5 py-px text-[10.5px] font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {count}
        </span>
      ) : null}
    </h3>
    {children}
  </section>
);

/** Capacity and rate, the two facts that describe the room itself. */
const CabinFacts = ({ cabin }) => (
  <div className="grid grid-cols-2 gap-2">
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <p className="text-[11px] text-slate-500 dark:text-slate-400">Capacity</p>
      <p className="mt-0.5 text-[15px] font-semibold text-slate-950 dark:text-slate-50">{cabin.seats} seater</p>
    </div>
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      {/* A let cabin shows what its tenant pays; an empty one its list rate. */}
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{cabin.contract ? "Tenant's rent / month" : "List rent / month"}</p>
      <p className="mt-0.5 text-[15px] font-semibold tabular-nums text-slate-950 dark:text-slate-50">
        {formatCurrency(cabin.contract?.monthlyRent ?? cabin.monthlyRent)}
      </p>
    </div>
  </div>
);

const CabinDetailPanel = ({ cabin, onClose, onAction, onOnboard, onHold, onTransfer, onOpenClient, onOpenFormerClient, onEditClient, propertyLabel }) => {
  const { canDownloadClientDocuments } = usePermissions();
  const [noticeOpen, setNoticeOpen] = useState(false);
  const meta = STATUS_META[cabin.status];
  const contract = cabin.contract;
  const isLet = cabin.status === "BOOKED" || cabin.status === "RESERVED";
  const unavailable = cabin.status === "BLOCKED" || cabin.status === "MAINTENANCE";

  // Term progress comes off the agreement itself. Reading the clock here would
  // be impure, and the numbers already say everything needed.
  const termDays = contract ? daysBetween(contract.startDate, contract.endDate) : 0;
  const elapsed = contract ? Math.max(0, termDays - contract.endsInDays) : 0;

  // A stored birth date wins; otherwise fall back to one read off an uploaded document.
  const clientDateOfBirth =
    cabin.client?.dateOfBirth
    || cabin.client?.documents?.find((doc) => doc.extractedDateOfBirth)?.extractedDateOfBirth
    || "";

  // Rendered inside a Modal, which owns the padding and the scroll. The panel
  // keeps its own header because the dialog is opened without one.
  return (
    <div className="space-y-4">
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-mono text-[19px] font-semibold leading-none tracking-tight text-slate-950 dark:text-slate-50">
              {cabin.label}
            </h2>
            <span
              className={cn(
                "rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                meta.badge,
              )}
            >
              {meta.label}
            </span>
          </div>
          <p className="mt-1.5 text-[11.5px] text-slate-500 dark:text-slate-400">
            {cabin.seats} seater · Wing {cabin.wing} · {propertyLabel}
          </p>
        </div>
        <button
          type="button"
          aria-label="Close cabin details"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-400 outline-none transition hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-blue-500/40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X size={15} />
        </button>
      </header>

      <CabinFacts cabin={cabin} />

      {isLet && cabin.client ? (
        <>
          <Section title={cabin.status === "RESERVED" ? "Held for" : "Current client"} icon={Users}>
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[12px] font-semibold text-white">
                {initials(cabin.client.name)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-slate-950 dark:text-slate-50">
                  {cabin.client.name}
                </p>
                <p className="truncate text-[11.5px] text-slate-500 dark:text-slate-400">
                  {cabin.client.industry} · with us since {formatDate(cabin.client.since)}
                </p>
              </div>
            </div>

            <dl className="mt-3">
              <Row label={cabin.client.kind === "company" || !cabin.client.kind ? "Signing authority 1" : "Contact"} value={cabin.client.contactPerson} />
              {cabin.client.signingAuthority2 ? <Row label="Signing authority 2" value={cabin.client.signingAuthority2} /> : null}
              {cabin.client.secondPersonName ? <Row label="Person 2" value={cabin.client.secondPersonName} /> : null}
              <Row label="Phone" value={cabin.client.phone} icon={Phone} mono />
              <Row label="Email" value={cabin.client.email} icon={Mail} />
              <Row label="GSTIN" value={cabin.client.gstin} mono />
            </dl>

            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button size="sm" variant="secondary" leftIcon={Pencil} onClick={onEditClient}>
                Edit client
              </Button>
              <Button size="sm" variant="secondary" rightIcon={ArrowUpRight} onClick={onOpenClient}>
                Open client record
              </Button>
            </div>
          </Section>

          <Section title="Agreement" count={contract.id}>
            <p className="text-[12.5px] text-slate-800 dark:text-slate-200">
              {formatDate(contract.startDate)} – {formatDate(contract.endDate)}
            </p>
            {cabin.status === "BOOKED" ? (
              <>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      contract.endsInDays <= 45 ? "bg-amber-500" : "bg-blue-600",
                    )}
                    style={{ width: `${termDays ? Math.round((elapsed / termDays) * 100) : 0}%` }}
                  />
                </div>
                <p
                  className={cn(
                    "mt-1.5 text-[11.5px]",
                    contract.endsInDays <= 45
                      ? "font-semibold text-amber-700 dark:text-amber-400"
                      : "text-slate-500 dark:text-slate-400",
                  )}
                >
                  {contract.endsInDays} days left · lock-in {contract.lockInMonths} months
                </p>
              </>
            ) : (
              <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-amber-700 dark:text-amber-400">
                <Timer aria-hidden="true" size={12} />
                Hold expires {formatDate(cabin.holdExpiresAt)} · moves in {formatDate(contract.startDate)}
              </p>
            )}

            <dl className="mt-2">
              <Row label="Monthly rent" value={formatCurrency(contract.monthlyRent)} />
              <Row
                label="Deposit"
                value={`${formatCurrency(contract.deposit)}${contract.depositMode === "custom" ? " (custom)" : contract.depositMonths ? ` (${contract.depositMonths} ${contract.depositMonths === 1 ? "month" : "months"})` : ""}`}
              />
              <Row label="Token paid" value={formatCurrency(contract.tokenAmount || 0)} />
              <Row label="Notice period" value={`${contract.noticePeriodDays ?? 30} days`} />
              <Row label="Agreement renewal date" value={contract.renewalDate ? formatDate(contract.renewalDate) : "Not set"} />
              {["ACTIVE", "SCHEDULED"].includes(contract.noticeStatus) ? (
                <Row
                  label={contract.noticeStatus === "ACTIVE" ? "On notice" : "Notice starts"}
                  value={<span className="font-semibold text-amber-700 dark:text-amber-400">{formatDate(contract.notice.activationDate)} · vacating {formatDate(contract.notice.expectedVacatingDate)}{contract.vacatesInDays != null && contract.vacatesInDays >= 0 ? ` (${contract.vacatesInDays} days)` : ""}</span>}
                />
              ) : null}
              {contract.notice && contract.notice.status !== "WITHDRAWN" ? <>
                <Row label="Notice details" value={[contract.notice.durationMonths ? `${contract.notice.durationMonths} month(s)` : `${contract.notice.durationDays} days`, contract.notice.givenBy === "COMPANY" ? "given by us" : "given by client", contract.notice.recordedBy && `recorded by ${contract.notice.recordedBy}`, contract.notice.remarks].filter(Boolean).join(" · ")} />
                {contract.notice.document?.url ? <Row label="Notice document" value={!canDownloadClientDocuments && isRestrictedClientFile(contract.notice.document.url) ? RESTRICTED_DOCUMENT_NOTE : <a href={contract.notice.document.url} target="_blank" rel="noreferrer" className="font-semibold text-blue-700 hover:underline dark:text-blue-400">View {contract.notice.document.fileName || "notice"}</a>} /> : null}
              </> : null}
              <Row label="Date of birth" value={formatDate(clientDateOfBirth) || "-"} />
              <div className="mt-3 border-t pt-2"><h4 className="text-xs font-semibold">Security Cheque</h4><Row label="Cheque number" value={contract.securityCheque?.number} /><Row label="Bank" value={contract.securityCheque?.bank} /><Row label="Amount" value={formatCurrency(contract.securityCheque?.amount || 0)} /><Row label="Cheque date" value={contract.securityCheque?.date} />{contract.securityCheque?.file?.url && !canDownloadClientDocuments && isRestrictedClientFile(contract.securityCheque.file.url) ? <Row label="Cheque copy" value={RESTRICTED_DOCUMENT_NOTE} /> : contract.securityCheque?.file?.url ? <Row label="Cheque copy" value={<a href={contract.securityCheque.file.url} target="_blank" rel="noreferrer" className="font-semibold text-blue-700 hover:underline dark:text-blue-400">View {contract.securityCheque.file.fileName || "cheque"}</a>} /> : <Row label="Cheque copy" value="Not uploaded" />}</div>
              <Row
                label="Payment status"
                value={
                  <span
                    className={cn(
                      "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                      contract.duesAmount > 0
                        ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
                    )}
                  >
                    {contract.duesAmount > 0 ? "Overdue" : "Paid"}
                  </span>
                }
              />
              <Row label="Next due date" value={formatDate(contract.nextInvoiceDate)} />
              <Row label="Next invoice" value={formatCurrency(contract.nextInvoiceAmount)} />
            </dl>

            {contract.duesAmount > 0 ? (
              <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 dark:border-rose-500/30 dark:bg-rose-500/10">
                <p className="flex items-start gap-1.5 text-[11.5px] text-rose-800 dark:text-rose-300">
                  <AlertTriangle aria-hidden="true" size={13} className="mt-px shrink-0" />
                  {formatCurrency(contract.duesAmount)} overdue. Settle before renewing.
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={IndianRupee}
                  className="mt-2 w-full"
                  onClick={() => onAction({ type: "RECORD_PAYMENT", cabinCode: cabin.code })}
                >
                  Record payment
                </Button>
              </div>
            ) : null}

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {cabin.status === "BOOKED" ? (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={CalendarPlus}
                    onClick={() => onAction({ type: "RENEW", cabinCode: cabin.code, months: 12 })}
                  >
                    Renew 12m
                  </Button>
                  <Button size="sm" variant="secondary" leftIcon={MoveRight} onClick={() => onTransfer(cabin)}>
                    Move cabin
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    leftIcon={LogOut}
                    className="col-span-2"
                    onClick={() => onAction({ type: "RELEASE", cabinCode: cabin.code })}
                  >
                    Release cabin
                  </Button>
                  {["ACTIVE", "SCHEDULED"].includes(contract.noticeStatus) ? (
                    <Button size="sm" variant="secondary" leftIcon={BellRing} className="col-span-2" onClick={() => onAction({ type: "WITHDRAW_NOTICE", cabinCode: cabin.code })}>
                      Withdraw notice
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" leftIcon={BellRing} className="col-span-2" onClick={() => setNoticeOpen((open) => !open)}>
                      Record notice period
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button size="sm" onClick={() => onAction({ type: "CONFIRM_HOLD", cabinCode: cabin.code })}>
                    Confirm booking
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onAction({ type: "DROP_HOLD", cabinCode: cabin.code })}
                  >
                    Drop hold
                  </Button>
                </>
              )}
            </div>
          </Section>

          {noticeOpen && cabin.status === "BOOKED" ? (
            <NoticeForm contract={contract} onCancel={() => setNoticeOpen(false)} onSave={(notice) => { setNoticeOpen(false); onAction({ type: "GIVE_NOTICE", cabinCode: cabin.code, ...notice }); }} />
          ) : null}

          <Section title="Client documents" count={cabin.client.documents?.length || 0} icon={FileText}>
            <DocumentChecklist
              kind={cabin.client.kind || "company"}
              documents={cabin.client.documents || []}
              readOnly
            />
            <Button
              size="sm"
              variant="secondary"
              rightIcon={ArrowUpRight}
              className="mt-2 w-full"
              onClick={onOpenClient}
            >
              Manage documents in client profile
            </Button>
          </Section>
        </>
      ) : null}

      {cabin.status === "VACANT" ? (
        <Section title="Available to let">
          <p className="text-[12.5px] text-slate-600 dark:text-slate-300">
            Free since {formatDate(cabin.vacantSince)} ·{" "}
            <strong className="font-semibold tabular-nums">{cabin.vacantDays} days</strong> idle
          </p>

          <dl className="mt-2">
            <Row label="Deposit" value={`${formatCurrency(cabin.deposit)} (2 months)`} />
            <Row label="Includes" value={(cabin.amenities || []).join(", ") || "Not configured"} />
          </dl>

          <Button leftIcon={UserPlus} className="mt-3 w-full" onClick={() => onOnboard([cabin])}>
            Onboard client
          </Button>
          <Button size="sm" variant="secondary" className="mt-2 w-full" onClick={() => onHold(cabin)}>
            Hold for a lead
          </Button>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Button
              size="sm"
              variant="ghost"
              leftIcon={Ban}
              onClick={() =>
                onAction({
                  type: "SET_UNAVAILABLE",
                  cabinCode: cabin.code,
                  status: "BLOCKED",
                  reason: "Blocked from the board.",
                })
              }
            >
              Block
            </Button>
            <Button
              size="sm"
              variant="ghost"
              leftIcon={Wrench}
              onClick={() =>
                onAction({
                  type: "SET_UNAVAILABLE",
                  cabinCode: cabin.code,
                  status: "MAINTENANCE",
                  reason: "Sent for upkeep from the board.",
                })
              }
            >
              Upkeep
            </Button>
          </div>
        </Section>
      ) : null}

      {unavailable ? (
        <Section title="Off the market">
          <p className="text-[12.5px] text-slate-600 dark:text-slate-300">{cabin.unavailableReason}</p>
          <Button
            size="sm"
            variant="secondary"
            leftIcon={RotateCcw}
            className="mt-3 w-full"
            onClick={() => onAction({ type: "RETURN_TO_INVENTORY", cabinCode: cabin.code })}
          >
            Return to inventory
          </Button>
        </Section>
      ) : null}

      {/* The ex-client count, and the stays behind it. */}
      <Section title="Previous clients" count={cabin.previousClientCount} icon={History}>
        {cabin.previousClients.length ? (
          <ol className="space-y-1.5">
            {cabin.previousClients.map((stay) => (
              // A departed client keeps their own record in the client directory (12.2).
              <li key={stay.id}>
                <button type="button" onClick={() => onOpenFormerClient?.(stay.clientId || stay.client?.id || "")} className="flex w-full items-center gap-2.5 rounded-lg border border-slate-200 px-2.5 py-2 text-left transition hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-700 dark:hover:bg-blue-500/10">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {initials(stay.name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-medium text-slate-800 dark:text-slate-200">
                      {stay.name}
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                      {formatDate(stay.from)} – {formatDate(stay.to)} · {monthsBetween(stay.from, stay.to)} months{stay.monthlyRent ? ` · ₹${Number(stay.monthlyRent).toLocaleString("en-IN")}/mo` : ""}{stay.endReason ? ` · ${stay.endReason}` : ""}
                    </span>
                  </span>
                  <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">Open</span>
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-[12px] text-slate-500 dark:text-slate-400">
            No earlier tenant on record. This cabin has only ever had its current occupant.
          </p>
        )}
      </Section>
    </div>
  );
};

export default CabinDetailPanel;
