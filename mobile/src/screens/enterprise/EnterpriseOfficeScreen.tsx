import React, { useLayoutEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { errorMessage } from "../../api/client";
import { getEnterpriseReport, getOffice, recordNotice, recoverFromTenant, reviewEnterpriseDocument, updateLedgerEntry, uploadEnterpriseDocument, type Json } from "../../api/enterprise";
import {
  currentFinancialYear, DOC_TONE, fmtDate, money, OB_TONE, officeName, options, periodParams, SEVERITY_TONE, STATUS_TONE, statusLabel, TAX_TONE, tenureLabel, titleCase, type Period,
} from "../../lib/enterprise";
import { useQuery } from "../../lib/useQuery";
import type { RootStackParamList } from "../../navigation/types";
import { useTheme } from "../../theme/ThemeProvider";
import { radius } from "../../theme/tokens";
import { Body, ErrorState, Icon, InlineError, Loading, Text, type IconName } from "../../ui";
import {
  Attachments, Btn, BtnRow, DataList, FileLink, FilePick, LinkText, Note, Panel, PeriodPicker, ReminderList, Row, SelectIn, Stat, StatGrid, Tag, TextIn,
  useEnterpriseAccess, useEnterpriseMeta, usePrompt,
} from "../../components/enterprise/kit";
import { AgreementForm, OfficeEdit, OwnerContactChips, OwnerKycPanel, TenantForm, TenantPicker } from "../../components/enterprise/forms";
import { ChargeForm, EndOccupancyForm, LedgerForm, NoticeForm, ObligationActionForm, PaymentForm } from "../../components/enterprise/moneyForms";
import { OccupancyHistory, StatementView } from "../../components/enterprise/shared";

/* One Enterprise office (2.2-2.9): both agreements, money both ways, deposits, fit-out, documents. Same tabs as the web. */
const TABS: [string, string, IconName][] = [
  ["overview", "Overview", "business-outline"], ["owner", "Owner lease", "key-outline"], ["tenant", "Tenant", "people-outline"], ["payable", "Pay landlord", "wallet-outline"],
  ["receivable", "Collect from tenant", "receipt-outline"], ["deposits", "Deposits", "lock-closed-outline"], ["fitout", "Fit-out", "hammer-outline"],
  ["costs", "Electricity, registration & tax", "flash-outline"], ["statement", "Statement", "bar-chart-outline"], ["documents", "Documents", "document-text-outline"],
];

type Dialog =
  | null
  | { kind: "office" }
  | { kind: "agreement"; side: "OWNER" | "TENANT"; agreement: Json | null; tenantId?: string }
  | { kind: "notice"; agreement: Json }
  | { kind: "endOccupancy" }
  | { kind: "pickTenant"; renewal?: boolean }
  | { kind: "tenant"; tenant: Json }
  | { kind: "payment"; direction: "PAYABLE" | "RECEIVABLE"; transaction?: Json }
  | { kind: "action"; action: "promise" | "followup" | "dispute" | "adjust"; obligation: Json }
  | { kind: "charge"; direction: "PAYABLE" | "RECEIVABLE"; agreementId?: string }
  | { kind: "ledger"; ledgerKind: "DEPOSIT" | "EXPENSE" | "AGREEMENT_EXPENSE" | "ELECTRICITY" | "TAX"; side?: "OWNER" | "TENANT"; defaults?: Json };

export const EnterpriseOfficeScreen = () => {
  const { params } = useRoute<RouteProp<RootStackParamList, "EnterpriseOffice">>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const { canManage, canDownload } = useEnterpriseAccess();
  const prompt = usePrompt();
  const [tab, setTab] = useState("overview");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [actionError, setActionError] = useState("");
  const { data: d, error, loading, refreshing, refresh, reload: load } = useQuery(() => getOffice(params.officeId), [params.officeId]);
  useLayoutEffect(() => {
    if (d?.office) navigation.setOptions({ title: officeName(d.office) });
  }, [navigation, d?.office]);
  if (loading) return <Loading />;
  if (!d) return <ErrorState message={error || "Couldn't load this office"} onRetry={refresh} />;
  const { office, ownerAgreement, tenantAgreement, tenant, obligations = [], deposits, fitOut, checklist, alerts = [], metrics = {}, financial = {}, landlord, transactions = [], ledger = [], escalations = {}, assignedUser, otherContacts = [], reminders = [], vacancy = {}, occupancy = [], taxSummary = [] } = d;
  const noticeOpen = ["SCHEDULED", "ACTIVE"].includes(tenantAgreement?.notice?.status);
  const close = () => setDialog(null);
  const done = () => {
    setDialog(null);
    load();
  };
  const setError = (m: string) => setActionError(m);

  return (
    <View style={styles.flex}>
      <Body onRefresh={refresh} refreshing={refreshing}>
        <View style={styles.gap6}>
          <View style={styles.inline}>
            <Text variant="small" color="muted">
              {office.officeCode}
            </Text>
            <Tag t={STATUS_TONE[office.operationalStatus] || "mute"}>{statusLabel(office.operationalStatus)}</Tag>
            <Tag t="mute">{`Fit-out: ${titleCase(office.fitOutStatus)}`}</Tag>
            {noticeOpen ? <Tag t="warn">{`Vacating ${fmtDate(tenantAgreement.notice.expectedVacatingDate)}`}</Tag> : null}
          </View>
          <Text variant="small" color="muted">
            {[`Building ${office.name}`, office.unit ? `Unit ${office.unit}` : "", office.floor ? `floor ${office.floor}` : "", office.area ? `${office.area} ${office.areaBasis || ""}` : "", assignedUser ? `Handled by ${assignedUser.name}` : "No one assigned"].filter(Boolean).join(" · ")}
          </Text>
          {office.address ? (
            <Text variant="small" color="muted">
              Building address: {office.address}
            </Text>
          ) : null}
          <BtnRow>
            <Btn label="Edit office" icon="create-outline" onPress={() => setDialog({ kind: "office" })} />
          </BtnRow>
        </View>
        <InlineError message={actionError || error} />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
          {TABS.map(([k, l, icon]) => {
            const on = tab === k;
            return (
              <Pressable
                key={k}
                onPress={() => setTab(k)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={[styles.tab, { backgroundColor: on ? colors.primarySoft : colors.surface, borderColor: on ? colors.primary : colors.border }]}
              >
                <Icon name={icon} size={14} color={on ? colors.primary : colors.textMuted} />
                <Text variant="smallStrong" color={on ? colors.primary : colors.text}>
                  {l}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {tab === "overview" ? (
          <>
            <StatGrid>
              <Stat label="Owner rent / month" value={money(metrics.ownerRentMonthly)} tone="warn" />
              <Stat label="Tenant rent / month" value={money(metrics.tenantRentMonthly)} tone="info" />
              <Stat label="Contribution / month" value={money(metrics.operatingContributionMonthly)} tone={metrics.operatingContributionMonthly >= 0 ? "ok" : "bad"} note="Estimate" />
              <Stat label="Payback" value={metrics.paybackMonths ? `${metrics.paybackMonths} months` : "–"} note="Estimate on actual fit-out" />
              <Stat label="Owe landlord" value={money(financial.payableOutstanding)} tone="warn" note={`Overdue ${money(financial.payableOverdue)}`} />
              <Stat label="Tenant owes" value={money(financial.receivableOutstanding)} tone="info" note={`Overdue ${money(financial.receivableOverdue)}`} />
              <Stat label="Holding cost / month" value={money(metrics.holdingCostMonthly)} tone={vacancy.currentlyVacant ? "bad" : "mute"} note={`Rent ${money(metrics.holdingBreakdown?.rent)} · maint. ${money(metrics.holdingBreakdown?.maintenance)} · elec. ${money(metrics.holdingBreakdown?.electricity)} · other ${money(metrics.holdingBreakdown?.other)}`} />
              <Stat label="Vacancy so far" value={`${vacancy.days || 0} days`} tone={vacancy.days ? "warn" : "mute"} note={`Accumulated ${money(vacancy.accumulated)}${vacancy.vacantSince ? ` · vacant since ${fmtDate(vacancy.vacantSince)}` : ""}`} />
              <Stat label="Total investment" value={money(metrics.totalInvestment)} note="Fit-out + electricity connection + registration" />
              <Stat label="Revenue / month" value={money(metrics.revenueMonthly)} tone="info" note={`Expenses ${money(metrics.expensesMonthly)}`} />
            </StatGrid>
            {metrics.basis ? <Note>{metrics.basis}</Note> : null}
            <Panel title={`Reminders · ${reminders.length} open`} icon="notifications-outline">
              <ReminderList reminders={reminders} showOffice={false} onChanged={load} onError={setError} empty="No open reminders for this office" />
              <Note>Sent to Admin, Managers and the assigned employee (and to their phones when notifications are on). Overdue money is reminded every week.</Note>
            </Panel>
            <Panel title={`Alerts · ${alerts.length}`} icon="warning-outline">
              {alerts.length ? (
                <DataList
                  rows={alerts}
                  rowKey={(_a, i) => String(i)}
                  columns={[
                    { label: "", render: (a) => <View style={styles.inline}><Tag t={SEVERITY_TONE[a.severity]}>{a.severity}</Tag><Text variant="small" style={styles.flex}>{a.message}</Text></View> },
                    { label: "", render: (a) => [a.date ? fmtDate(a.date) : "", a.amount ? money(a.amount) : ""].filter(Boolean).join(" · ") },
                  ]}
                />
              ) : (
                <Note>Nothing needs attention</Note>
              )}
            </Panel>
            <Panel title="Status history" icon="time-outline">
              {(office.statusHistory || []).length ? (
                [...office.statusHistory].reverse().map((h: Json, i: number) => (
                  <View key={i} style={[styles.historyLine, i > 0 && { borderTopColor: colors.divider, borderTopWidth: StyleSheet.hairlineWidth }]}>
                    <Tag t={STATUS_TONE[h.status] || "mute"}>{statusLabel(h.status)}</Tag>
                    <Text variant="small">
                      {fmtDate(h.from)} – {h.to ? fmtDate(h.to) : "now"}
                      {h.note ? ` · ${h.note}` : ""}
                    </Text>
                  </View>
                ))
              ) : (
                <Note>No status change yet</Note>
              )}
            </Panel>
            <Panel title="History" icon="time-outline">
              {[...(office.history || [])].reverse().map((h: Json, i: number) => (
                <View key={i} style={[styles.historyLine, i > 0 && { borderTopColor: colors.divider, borderTopWidth: StyleSheet.hairlineWidth }]}>
                  <Text variant="tiny" color="muted">
                    {fmtDate(h.at)} · {h.byName}
                  </Text>
                  <Text variant="small">{h.change}</Text>
                </View>
              ))}
            </Panel>
          </>
        ) : null}

        {tab === "owner" ? (
          <>
            <AgreementPanel
              side="OWNER"
              agreement={ownerAgreement}
              party={
                landlord ? (
                  <View style={styles.endCol}>
                    <LinkText label={landlord.name} onPress={() => navigation.navigate("EnterpriseParty", { partyId: String(landlord._id), kind: "OWNER" })} />
                    <OwnerContactChips owner={landlord} />
                  </View>
                ) : (
                  <Text variant="smallStrong" color={colors.warning}>
                    Enterprise Owner not set
                  </Text>
                )
              }
              escalations={escalations.OWNER}
              onEdit={() => setDialog({ kind: "agreement", side: "OWNER", agreement: ownerAgreement ? { ...ownerAgreement, landlord, otherContacts } : null })}
              onNotice={ownerAgreement && ["ACTIVE", "NOTICE"].includes(ownerAgreement.status) ? () => setDialog({ kind: "notice", agreement: ownerAgreement }) : null}
            />
            {landlord ? (
              <Panel title={`Landlord KYC · ${landlord.name}`} icon="shield-checkmark-outline">
                <OwnerKycPanel owner={landlord} canManage={canManage} canDownload={canDownload} />
              </Panel>
            ) : null}
          </>
        ) : null}

        {tab === "tenant" ? (
          <>
            {tenant ? (
              <Panel title={`${tenant.legalName}${tenant.tradeName ? ` (${tenant.tradeName})` : ""}`} icon="people-outline">
                <BtnRow>
                  <Btn label="Edit tenant" icon="create-outline" onPress={() => setDialog({ kind: "tenant", tenant })} />
                  <Btn label="Open tenant" icon="open-outline" onPress={() => navigation.navigate("EnterpriseParty", { partyId: String(tenant._id), kind: "TENANT" })} />
                  {tenantAgreement && ["ACTIVE", "NOTICE"].includes(tenantAgreement.status) ? (
                    noticeOpen ? (
                      <Btn
                        label="Withdraw notice"
                        onPress={async () => {
                          const remarks = await prompt.ask("Why is the notice withdrawn?");
                          if (remarks === null) return;
                          try {
                            await recordNotice(tenantAgreement._id, { withdraw: true, remarks });
                            load();
                          } catch (e) {
                            setError(errorMessage(e));
                          }
                        }}
                      />
                    ) : (
                      <Btn label="Record notice" icon="notifications-outline" onPress={() => setDialog({ kind: "notice", agreement: tenantAgreement })} />
                    )
                  ) : null}
                  {canManage && office.tenantAgreementId ? <Btn label="End occupancy" icon="log-out-outline" onPress={() => setDialog({ kind: "endOccupancy" })} /> : null}
                  {!office.tenantAgreementId ? <Btn label="New tenant" icon="add" primary onPress={() => setDialog({ kind: "pickTenant" })} /> : <Btn label="New agreement" onPress={() => setDialog({ kind: "pickTenant", renewal: true })} />}
                </BtnRow>
                {noticeOpen ? (
                  <View style={[styles.notice, { backgroundColor: colors.warningSoft }]}>
                    <Text variant="small" color={colors.warning}>
                      {`Notice ${tenantAgreement.notice.status === "ACTIVE" ? "running" : "starts"} from ${fmtDate(tenantAgreement.notice.activationDate)} (${tenantAgreement.notice.durationMonths ? tenureLabel(tenantAgreement.notice.durationMonths) : `${tenantAgreement.notice.durationDays} days`}) · expected to vacate ${fmtDate(tenantAgreement.notice.expectedVacatingDate)}${tenantAgreement.notice.remarks ? ` · ${tenantAgreement.notice.remarks}` : ""}`}
                    </Text>
                  </View>
                ) : null}
                <Text variant="small" color="muted">
                  {[tenant.tenantCode, titleCase(tenant.entityType), tenant.pan && `PAN ${tenant.pan}`, tenant.gstin && `GSTIN ${tenant.gstin}`].filter(Boolean).join(" · ")}
                </Text>
                {(tenant.contacts || []).map((c: Json) => (
                  <View key={c._id} style={[styles.contact, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
                    <View style={styles.inline}>
                      <Tag t={c.role === "SIGNATORY" ? "vio" : "a"}>{c.role === "SIGNATORY" ? "Signing authority" : titleCase(c.role)}</Tag>
                      <Text variant="bodyStrong">{c.name}</Text>
                    </View>
                    <Text variant="small" color="muted">
                      {[c.designation, c.phone, c.email].filter(Boolean).join(" · ")}
                    </Text>
                  </View>
                ))}
              </Panel>
            ) : (
              <Panel title="No tenant yet" icon="people-outline">
                <Text variant="small" color="muted">
                  The owner lease runs on its own - holding cost {money(metrics.holdingCostMonthly)} a month while empty. Add the tenant and their agreement when the office is let.
                </Text>
                <BtnRow>
                  <Btn label="Add tenant agreement" icon="add" primary onPress={() => setDialog({ kind: "pickTenant" })} />
                </BtnRow>
              </Panel>
            )}
            {tenantAgreement ? (
              <AgreementPanel side="TENANT" agreement={tenantAgreement} party={tenant?.legalName} escalations={escalations.TENANT} onEdit={() => setDialog({ kind: "agreement", side: "TENANT", agreement: tenantAgreement, tenantId: tenantAgreement.tenantId })} />
            ) : null}
            <OccupancyHistory rows={occupancy} />
          </>
        ) : null}

        {tab === "payable" || tab === "receivable" ? (
          <MoneyTab
            direction={tab === "payable" ? "PAYABLE" : "RECEIVABLE"}
            obligations={obligations}
            transactions={transactions}
            canManage={canManage}
            canDownload={canDownload}
            agreementId={(tab === "payable" ? ownerAgreement : tenantAgreement)?._id}
            setDialog={setDialog}
            reload={load}
            setError={setError}
          />
        ) : null}

        {tab === "deposits"
          ? (["OWNER", "TENANT"] as const).map((side) => {
              const x = deposits?.[side] || {};
              const hasAgreement = Boolean(side === "OWNER" ? ownerAgreement : tenantAgreement);
              return (
                <Panel key={side} title={side === "OWNER" ? "Deposit with landlord" : "Deposit from tenant"} icon="lock-closed-outline">
                  <BtnRow>
                    <Btn label="Entry" icon="add" disabled={!hasAgreement} onPress={() => setDialog({ kind: "ledger", ledgerKind: "DEPOSIT", side })} />
                  </BtnRow>
                  {!hasAgreement ? <Note>Add the agreement before recording its deposit.</Note> : null}
                  <StatGrid>
                    <Stat label="Required" value={money(x.required)} />
                    <Stat label={side === "OWNER" ? "Paid" : "Collected"} value={money(x.paidOrCollected)} tone={x.shortfall ? "warn" : "ok"} note={x.shortfall ? `Short by ${money(x.shortfall)}` : undefined} />
                    <Stat label="Refunded / deducted" value={`${money(x.refunded)} / ${money((x.deducted || 0) + (x.adjusted || 0))}`} />
                    <Stat label={side === "OWNER" ? "Still with landlord" : "Still owed to tenant"} value={money(x.outstanding)} tone="info" note={x.expectedSettlementDate ? `Settle by ${fmtDate(x.expectedSettlementDate)}` : undefined} />
                  </StatGrid>
                  <DataList
                    rows={[...(x.entries || [])].reverse()}
                    empty="No entries"
                    columns={[
                      { label: "", render: (e) => <Text variant="bodyStrong">{`${titleCase(e.entryType)} · ${money(e.amount)}`}</Text> },
                      { label: "Date", render: (e) => fmtDate(e.date) },
                      { label: "Ref / reason", render: (e) => [e.reference, e.reason].filter(Boolean).join(" · ") },
                      { label: "Proof", render: (e) => <Attachments files={e.attachments} canDownload={canDownload} target="ledger" id={e._id} onChanged={load} onError={setError} /> },
                    ]}
                  />
                </Panel>
              );
            })
          : null}

        {tab === "fitout" ? (
          <FitOutTab fitOut={fitOut || {}} ledger={ledger} canDownload={canDownload} setDialog={setDialog} reload={load} setError={setError} ask={prompt.ask} />
        ) : null}

        {tab === "costs" ? <CostsTab office={office} ledger={ledger} taxSummary={taxSummary} canManage={canManage} canDownload={canDownload} setDialog={setDialog} reload={load} setError={setError} ask={prompt.ask} /> : null}
        {tab === "statement" ? <StatementTab officeId={office._id} /> : null}
        {tab === "documents" ? (
          <>
            <OfficeDocuments officeId={office._id} ownerAgreement={ownerAgreement} tenantAgreement={tenantAgreement} documents={d.documents} canManage={canManage} canDownload={canDownload} reload={load} setError={setError} ask={prompt.ask} />
            <DocumentsTab tenant={tenant} officeId={office._id} agreementId={tenantAgreement?._id} checklist={checklist} documents={d.documents} canManage={canManage} canDownload={canDownload} reload={load} setError={setError} ask={prompt.ask} />
          </>
        ) : null}
      </Body>

      {dialog?.kind === "office" ? <OfficeEdit office={office} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "agreement" ? <AgreementForm side={dialog.side} officeId={office._id} agreement={dialog.agreement} tenantId={dialog.tenantId} officeArea={office.area} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "notice" ? <NoticeForm agreement={dialog.agreement} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "endOccupancy" ? <EndOccupancyForm office={office} agreement={tenantAgreement} tenant={tenant} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "pickTenant" ? <TenantPicker onClose={close} onPick={(t) => setDialog({ kind: "agreement", side: "TENANT", agreement: null, tenantId: t._id })} /> : null}
      {dialog?.kind === "tenant" ? <TenantForm tenant={dialog.tenant} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "payment" ? <PaymentForm officeId={office._id} direction={dialog.direction} obligations={obligations} transaction={dialog.transaction} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "action" ? <ObligationActionForm obligation={dialog.obligation} action={dialog.action} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "charge" ? <ChargeForm officeId={office._id} direction={dialog.direction} agreementId={dialog.agreementId} onClose={close} onSaved={done} /> : null}
      {dialog?.kind === "ledger" ? (
        <LedgerForm officeId={office._id} kind={dialog.ledgerKind} side={dialog.side} defaults={dialog.defaults} agreementId={dialog.side === "OWNER" ? ownerAgreement?._id : tenantAgreement?._id} onClose={close} onSaved={done} />
      ) : null}
      {prompt.element}
    </View>
  );
};

type Ask = (title: string, initial?: unknown, number?: boolean) => Promise<string | null>;

/* ---------------------------------------------------------------- agreement */
const AgreementPanel = ({ side, agreement, party, escalations = [], onEdit, onNotice = null }: { side: "OWNER" | "TENANT"; agreement?: Json | null; party?: React.ReactNode; escalations?: Json[]; onEdit: () => void; onNotice?: (() => void) | null }) => {
  if (!agreement) {
    return (
      <Panel title={side === "OWNER" ? "Owner master lease" : "Tenant agreement"} icon="key-outline">
        <Text variant="small" color="muted">
          Not entered yet.
        </Text>
        <BtnRow>
          <Btn label={`Add ${side === "OWNER" ? "master lease" : "agreement"}`} icon="add" primary onPress={onEdit} />
        </BtnRow>
      </Panel>
    );
  }
  const a = agreement;
  return (
    <>
      <Panel title={`${side === "OWNER" ? "Owner master lease" : "Tenant agreement"} · ${a.agreementCode}`} icon="key-outline">
        <BtnRow>
          {onNotice && !["SCHEDULED", "ACTIVE"].includes(a.notice?.status) ? <Btn label="Record notice" icon="notifications-outline" onPress={onNotice} /> : null}
          <Btn label="Edit / amend" icon="create-outline" onPress={onEdit} />
        </BtnRow>
        <View>
          <Row label={side === "OWNER" ? "Landlord" : "Tenant"}>{party as React.ReactNode}</Row>
          <Row label="Status">
            <Tag t={a.status === "ACTIVE" ? "ok" : a.status === "NOTICE" ? "warn" : "mute"}>{titleCase(a.status)}</Tag>
          </Row>
          <Row label="Type">{a.agreementType || "–"}</Row>
          <Row label="Signed">{fmtDate(a.signingDate)}</Row>
          <Row label="Possession">{fmtDate(a.possessionDate)}</Row>
          <Row label="Commencement">{fmtDate(a.commencementDate)}</Row>
          <Row label="Rent starts">{fmtDate(a.rentCommencementDate)}</Row>
          <Row label="Ends">{fmtDate(a.endDate)}</Row>
          <Row label="Tenure">{a.tenureMonths ? tenureLabel(a.tenureMonths) : "–"}</Row>
          <Row label="Lock-in">{[a.lockInMonths ? tenureLabel(a.lockInMonths) : "", a.lockInEndDate ? `expires ${fmtDate(a.lockInEndDate)}` : ""].filter(Boolean).join(" · ") || "–"}</Row>
          <Row label="Notice period">{a.noticePeriodMonths ? `${a.noticePeriodMonths} months` : "–"}</Row>
          <Row label="Rent">{`${money(a.baseRent)} / month${a.rentDueDay ? `, due on the ${a.rentDueDay}` : ""}`}</Row>
          <Row label="Maintenance">
            {a.maintenance?.method === "PER_SQFT"
              ? `${money(a.maintenance.rate)}/sq ft × ${a.maintenance.area} sq ft = ${money(a.maintenance.amount)} / month`
              : `${titleCase(a.maintenance?.method)}${a.maintenance?.amount ? ` ${money(a.maintenance.amount)}` : ""}${a.maintenance?.passThroughAllowed ? " · pass-through allowed" : ""}`}
          </Row>
          <Row label="GST">{a.gstApplicable === false ? "Not applicable" : a.gstPercent != null ? `${a.gstPercent}%` : a.gstApplicable ? "Applicable · rate not set" : "Not set"}</Row>
          <Row label="TDS">
            {a.tdsPercent != null ? `${a.tdsPercent}% · ${money(((Number(a.baseRent) || 0) * a.tdsPercent) / 100)} on ${money(a.baseRent)} → net ${money((Number(a.baseRent) || 0) * (1 - a.tdsPercent / 100))}` : "None"}
          </Row>
          {a.escalationRule?.percent ? <Row label="Escalation">{`${a.escalationRule.percent}% every ${tenureLabel(a.escalationRule.everyMonths)} from ${fmtDate(a.escalationRule.firstEffectiveDate)}`}</Row> : null}
          {a.notice?.status ? <Row label="Notice">{`${titleCase(a.notice.status)} · from ${fmtDate(a.notice.activationDate)} · vacating ${fmtDate(a.notice.expectedVacatingDate)}`}</Row> : null}
          <Row label="Deposit">{money(a.depositRequired)}</Row>
          {a.noticeReceivedDate ? <Row label="Notice received">{`${fmtDate(a.noticeReceivedDate)} · ends ${fmtDate(a.noticeExpiryDate)}`}</Row> : null}
          {a.vacatingDate ? <Row label="Vacating">{fmtDate(a.vacatingDate)}</Row> : null}
        </View>
      </Panel>
      <Panel title="Rent and escalations" icon="time-outline">
        <Text variant="small">
          From {fmtDate(a.rentCommencementDate || a.commencementDate)}: {money(a.baseRent)}
        </Text>
        {escalations.map((e, i) => (
          <Text key={i} variant="small">
            From {fmtDate(e.effectiveDate)}: {money(e.rentBefore)} → {money(e.rentAfter)} ({e.method === "PERCENT" ? `+${e.value}%` : e.method === "AMOUNT" ? `+${money(e.value)}` : "new rent"}
            {e.auto ? " · repeating rule" : ""})
          </Text>
        ))}
      </Panel>
      <Panel title="Amendments" icon="time-outline">
        {(a.amendments || []).length ? (
          [...a.amendments].reverse().map((m: Json, i: number) => (
            <Text key={i} variant="small">
              {fmtDate(m.at)} · {m.byName} — {m.note || "Changed"}: {(m.changes || []).join(", ")}
            </Text>
          ))
        ) : (
          <Note>No amendment</Note>
        )}
      </Panel>
    </>
  );
};

/* ------------------------------------------------------- pay / collect tabs */
const MoneyTab = ({ direction, obligations, transactions, canManage, canDownload, agreementId, setDialog, reload, setError }: {
  direction: "PAYABLE" | "RECEIVABLE";
  obligations: Json[];
  transactions: Json[];
  canManage: boolean;
  canDownload: boolean;
  agreementId?: string;
  setDialog: (d: Dialog) => void;
  reload: () => void;
  setError: (m: string) => void;
}) => {
  const { colors } = useTheme();
  const [show, setShow] = useState("open");
  // Open = unsettled and due within the next 45 days (or already late).
  const [horizon] = useState(() => Date.now() + 45 * 86400000);
  const isPay = direction === "PAYABLE";
  const rows = obligations
    .filter((o) => o.direction === direction)
    .filter((o) => (show === "all" ? true : show === "open" ? o.balance > 0 && new Date(o.dueDate).getTime() <= horizon : o.balance <= 0));
  const txs = transactions.filter((t) => t.direction === direction);
  const recover = async (o: Json) => {
    try {
      await recoverFromTenant(o._id);
      reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <>
      <Panel title={isPay ? "What we owe the landlord" : "What the tenant owes us"} icon={isPay ? "wallet-outline" : "receipt-outline"}>
        <SelectIn label="Show" value={show} onChange={setShow} options={[{ key: "open", label: "Open (due soon / late)" }, { key: "settled", label: "Settled" }, { key: "all", label: "Everything" }]} />
        <BtnRow>
          <Btn label="Charge" icon="add" onPress={() => setDialog({ kind: "charge", direction, agreementId })} />
          <Btn label={isPay ? "Record payment" : "Record receipt"} primary onPress={() => setDialog({ kind: "payment", direction })} />
        </BtnRow>
        <DataList
          rows={rows}
          empty="Nothing here"
          columns={[
            { label: "", render: (o) => <View><Text variant="bodyStrong">{o.label || titleCase(o.chargeType)}</Text>{o.billReference ? <Text variant="tiny" color="faint">Bill {o.billReference}</Text> : null}</View> },
            { label: "Due", render: (o) => fmtDate(o.dueDate) },
            { label: "Amount", render: (o) => `${money(o.totalDue)}${o.taxAmount ? ` (incl. GST ${money(o.taxAmount)})` : ""}` },
            { label: "Settled", render: (o) => `${money(o.paidCash)}${o.paidTds ? ` + TDS ${money(o.paidTds)}` : ""}` },
            { label: "TDS difference", render: (o) => (o.tdsDifference ? <Text variant="small" color={colors.warning}>{money(o.tdsDifference)}</Text> : null) },
            { label: "Balance", render: (o) => <Text variant="smallStrong">{money(o.balance)}</Text> },
            {
              label: "Status",
              render: (o) => (
                <View style={styles.tagsEnd}>
                  <Tag t={OB_TONE[o.status]}>{`${titleCase(o.status)}${o.daysOverdue ? ` · ${o.daysOverdue}d` : ""}`}</Tag>
                  {o.latestPromise ? <Tag t="vio">{`Promised ${fmtDate(o.latestPromise.promisedDate)}`}</Tag> : null}
                </View>
              ),
            },
          ]}
          actions={(o) => (
            <>
              {o.balance > 0 && !isPay ? <Btn label="Promise" onPress={() => setDialog({ kind: "action", action: "promise", obligation: o })} /> : null}
              {o.balance > 0 ? <Btn label="Follow-up" onPress={() => setDialog({ kind: "action", action: "followup", obligation: o })} /> : null}
              <Btn label={o.disputed ? "Undispute" : "Dispute"} onPress={() => setDialog({ kind: "action", action: "dispute", obligation: o })} />
              {canManage && o.balance > 0 ? <Btn label="Adjust" onPress={() => setDialog({ kind: "action", action: "adjust", obligation: o })} /> : null}
              {isPay && !o.generated ? <Btn label="Recover from tenant" onPress={() => recover(o)} /> : null}
            </>
          )}
        />
      </Panel>
      <Panel title={isPay ? "Payments made" : "Money received"} icon="time-outline">
        <DataList
          rows={txs}
          empty="No payment yet"
          columns={[
            { label: "", render: (t) => <Text variant="bodyStrong">{`${fmtDate(t.date)} · ${money(t.amount)}`}</Text> },
            { label: "TDS", render: (t) => money(t.tdsAmount) },
            { label: "Mode / ref", render: (t) => [titleCase(t.mode), t.reference, t.bankReference].filter(Boolean).join(" · ") },
            { label: "Items", render: (t) => String((t.allocations || []).length) },
            { label: "Receipt / proof", render: (t) => <Attachments files={t.attachments} canDownload={canDownload} target="transaction" id={t._id} onChanged={reload} onError={setError} /> },
            { label: "Unallocated", render: (t) => (t.unallocatedCash || t.unallocatedTds ? `${money(t.unallocatedCash)}` : "–") },
          ]}
          actions={(t) => (t.unallocatedCash || t.unallocatedTds ? <Btn label="Allocate" onPress={() => setDialog({ kind: "payment", direction, transaction: t })} /> : null)}
        />
      </Panel>
    </>
  );
};

/* ------------------------------------------------------------------ fit-out */
const FitOutTab = ({ fitOut, ledger, canDownload, setDialog, reload, setError, ask }: { fitOut: Json; ledger: Json[]; canDownload: boolean; setDialog: (d: Dialog) => void; reload: () => void; setError: (m: string) => void; ask: Ask }) => (
  <Panel title="Fit-out" icon="hammer-outline">
    <BtnRow>
      <Btn label="Expense" icon="add" primary onPress={() => setDialog({ kind: "ledger", ledgerKind: "EXPENSE" })} />
    </BtnRow>
    <StatGrid>
      <Stat label="Budget" value={money(fitOut.budget)} />
      <Stat label="Actual" value={money(fitOut.actual)} tone={fitOut.overBudget ? "bad" : "a"} note={fitOut.variance != null ? (fitOut.overBudget ? `Over by ${money(-fitOut.variance)}` : `Under by ${money(fitOut.variance)}`) : "No budget set"} />
      <Stat label="Paid to vendors" value={money(fitOut.vendorPaid)} tone="ok" />
      <Stat label="Owed to vendors" value={money(fitOut.vendorOutstanding)} tone="warn" />
    </StatGrid>
    <View style={styles.inline}>
      {Object.entries(fitOut.byCategory || {}).map(([k, v]) => (
        <Tag key={k} t="a">{`${titleCase(k)} ${money(v)}`}</Tag>
      ))}
    </View>
    <DataList
      rows={ledger.filter((l) => l.kind === "EXPENSE")}
      empty="No expense yet"
      columns={[
        { label: "", render: (e) => <Text variant="bodyStrong">{`${titleCase(e.category)} · ${money(e.amount)}`}</Text> },
        { label: "Date", render: (e) => fmtDate(e.date) },
        { label: "Vendor", render: (e) => e.vendor || "–" },
        { label: "Paid", render: (e) => money(e.amountPaid) },
        { label: "Status", render: (e) => <Tag t={e.paymentStatus === "PAID" ? "ok" : e.paymentStatus === "PARTIALLY_PAID" ? "info" : "warn"}>{titleCase(e.paymentStatus)}</Tag> },
        { label: "Invoice / receipt", render: (e) => <Attachments files={e.attachments} canDownload={canDownload} target="ledger" id={e._id} onChanged={reload} onError={setError} /> },
      ]}
      actions={(e) =>
        e.paymentStatus !== "PAID" ? (
          <Btn
            label="Update paid"
            onPress={async () => {
              const v = await ask("Total paid to the vendor so far (₹)", e.amountPaid, true);
              if (v === null) return;
              try {
                await updateLedgerEntry(e._id, { amountPaid: Number(v) });
                reload();
              } catch (err) {
                setError(errorMessage(err));
              }
            }}
          />
        ) : null
      }
    />
  </Panel>
);

/* ------------------------------- electricity, registration and tax (5, 4.5, 6, 7) */
const CostsTab = ({ office, ledger, taxSummary, canManage, canDownload, setDialog, reload, setError, ask }: {
  office: Json;
  ledger: Json[];
  taxSummary: Json[];
  canManage: boolean;
  canDownload: boolean;
  setDialog: (d: Dialog) => void;
  reload: () => void;
  setError: (m: string) => void;
  ask: Ask;
}) => {
  const meta = useEnterpriseMeta();
  const { colors } = useTheme();
  const bills = ledger.filter((l) => l.kind === "ELECTRICITY").sort((a, b) => +new Date(b.billingMonth) - +new Date(a.billingMonth));
  const regs = ledger.filter((l) => l.kind === "AGREEMENT_EXPENSE");
  const taxes = ledger.filter((l) => l.kind === "TAX");
  const total = (rows: Json[]) => rows.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const patch = async (row: Json, body: Json) => {
    try {
      await updateLedgerEntry(row._id, body);
      reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const e = office.electricity || {};
  return (
    <>
      <Panel title="Electricity" icon="flash-outline">
        <BtnRow>
          <Btn label="Bill" icon="add" primary onPress={() => setDialog({ kind: "ledger", ledgerKind: "ELECTRICITY", defaults: { provider: e.provider || "" } })} />
        </BtnRow>
        <StatGrid>
          <Stat label="Connection" value={office.electricityConnection === "YES" ? "Available" : office.electricityConnection === "NO" ? "Paid for" : "Not recorded"} note={office.electricityConnection === "NO" ? `Expense ${money(office.electricityConnectionCost)} (in setup investment)` : undefined} />
          <Stat label="We pay while vacant" value={e.applicable ? "Yes" : "No"} note={e.applicable ? `${e.billingType === "METER" ? "Meter-based" : e.billingType === "FIXED" ? "Fixed" : ""} · about ${money(e.monthlyAmount)} / month` : "Edit office to change"} />
          <Stat label="Provider · IVRS" value={e.provider || "–"} note={e.consumerNumber ? `IVRS ${e.consumerNumber}` : undefined} />
          <Stat label="Bills outstanding" value={money(bills.reduce((a, b) => a + Math.max(0, (b.amount || 0) - (b.amountPaid || 0)), 0))} tone="warn" note={`${bills.length} bill(s) · ${money(total(bills))} total`} />
        </StatGrid>
        <DataList
          rows={bills}
          empty="No electricity bill recorded"
          columns={[
            { label: "", render: (b) => <Text variant="bodyStrong">{b.billingMonth ? new Date(b.billingMonth).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }) : "–"}</Text> },
            { label: "Bill (building)", render: (b) => money(b.amount) },
            {
              label: "Portal (IVRS)",
              render: (b) =>
                b.portalAmount == null ? (
                  "Not checked"
                ) : (
                  <Text variant="small" color={Math.abs((b.amount || 0) - b.portalAmount) > 0.5 ? colors.warning : colors.success}>
                    {`${money(b.portalAmount)} · ${Math.abs((b.amount || 0) - b.portalAmount) > 0.5 ? `diff ${money((b.amount || 0) - b.portalAmount)}` : "matches"}`}
                  </Text>
                ),
            },
            { label: "Due", render: (b) => fmtDate(b.dueDate) },
            { label: "Status", render: (b) => <Tag t={b.paymentStatus === "PAID" ? "ok" : b.paymentStatus === "PARTIALLY_PAID" ? "info" : "warn"}>{titleCase(b.paymentStatus)}</Tag> },
            { label: "Paid on", render: (b) => fmtDate(b.paymentDate) },
            { label: "Bill / receipt", render: (b) => <Attachments files={b.attachments} canDownload={canDownload} target="ledger" id={b._id} onChanged={reload} onError={setError} /> },
          ]}
          actions={(b) => (
            <>
              {b.portalAmount == null ? (
                <Btn
                  label="Check"
                  onPress={async () => {
                    const v = await ask("Amount shown on the electricity board portal for this IVRS number (₹)", "", true);
                    if (v !== null && v !== "") patch(b, { portalAmount: Number(v) });
                  }}
                />
              ) : null}
              {b.paymentStatus !== "PAID" ? (
                <Btn
                  label="Mark paid"
                  onPress={async () => {
                    const v = await ask("Total paid so far (₹)", b.amount, true);
                    if (v !== null) patch(b, { amountPaid: Number(v), paymentDate: new Date().toISOString().slice(0, 10) });
                  }}
                />
              ) : null}
            </>
          )}
        />
        <Note>Electricity counts in the vacancy holding cost until the tenant takes possession. IVRS check: open the electricity board's bill page with this IVRS number, enter the amount it shows, and any difference from the building's bill is flagged. There is no public API for automatic fetching.</Note>
      </Panel>

      <Panel title="Registration and agreement expenses" icon="document-attach-outline">
        <BtnRow>
          <Btn label="Expense" icon="add" primary onPress={() => setDialog({ kind: "ledger", ledgerKind: "AGREEMENT_EXPENSE", defaults: { side: "OWNER" } })} />
        </BtnRow>
        <StatGrid>
          <Stat label="Landlord agreement" value={money(total(regs.filter((r) => r.side === "OWNER")))} />
          <Stat label="Tenant agreement" value={money(total(regs.filter((r) => r.side === "TENANT")))} />
          <Stat label="Office total" value={money(total(regs))} tone="a" />
        </StatGrid>
        <DataList
          rows={regs}
          empty="No registration or stamp duty recorded"
          columns={[
            { label: "", render: (r) => <Text variant="bodyStrong">{`${({ REGISTRATION: "Registration", STAMP_DUTY: "Stamp duty", LEGAL_FEES: "Legal fees" } as Json)[r.expenseType] || titleCase(r.expenseType)} · ${money(r.amount)}`}</Text> },
            { label: "Date", render: (r) => fmtDate(r.date) },
            { label: "Agreement", render: (r) => (r.side === "OWNER" ? "Landlord" : "Tenant") },
            { label: "Status", render: (r) => <Tag t={r.paymentStatus === "PAID" ? "ok" : "warn"}>{titleCase(r.paymentStatus)}</Tag> },
            { label: "Paid on", render: (r) => fmtDate(r.paymentDate) },
            { label: "Receipt", render: (r) => <Attachments files={r.attachments} canDownload={canDownload} target="ledger" id={r._id} onChanged={reload} onError={setError} /> },
          ]}
        />
      </Panel>

      <Panel title="TDS and GST" icon="receipt-outline">
        <BtnRow>
          <Btn label="Record" icon="add" primary onPress={() => setDialog({ kind: "ledger", ledgerKind: "TAX", defaults: { side: "TENANT" } })} />
        </BtnRow>
        <DataList
          rows={taxSummary}
          rowKey={(r) => `${r.side}-${r.financialYear}`}
          empty="No rent billed yet"
          columns={[
            { label: "", render: (r) => <Text variant="bodyStrong">{`FY ${r.financialYear} · ${r.side === "TENANT" ? "Tenant pays us" : "We pay landlord"}`}</Text> },
            { label: "Gross rent & charges", render: (r) => money(r.gross) },
            { label: "GST", render: (r) => money(r.gst) },
            { label: "TDS expected / recorded", render: (r) => `${money(r.tdsExpected)} / ${money(r.tdsRecorded)}` },
            { label: "Net cash", render: (r) => <Text variant="smallStrong">{money(r.net)}</Text> },
            { label: "Records", render: (r) => `${r.records}${r.pendingRecords ? ` · ${r.pendingRecords} pending` : ""}` },
          ]}
        />
        <DataList
          rows={taxes}
          empty="No TDS certificate, challan or GST record yet"
          columns={[
            { label: "", render: (r) => <View><Text variant="bodyStrong">{`${r.taxType} · ${r.side === "OWNER" ? "landlord side" : "tenant side"}`}</Text><Text variant="tiny" color="faint">{[r.financialYear, r.period, r.reference].filter(Boolean).join(" · ")}</Text></View> },
            { label: "Taxable", render: (r) => money(r.baseAmount) },
            { label: "Amount", render: (r) => `${money(r.amount)}${r.rate != null ? ` · ${r.rate}%` : ""}` },
            { label: "Status", render: (r) => <Tag t={TAX_TONE[r.taxStatus] || "mute"}>{titleCase(r.taxStatus)}</Tag> },
            { label: "Challan / certificate", render: (r) => <Attachments files={r.attachments} canDownload={canDownload} target="ledger" id={r._id} onChanged={reload} onError={setError} /> },
          ]}
          actions={(r) => (
            <View style={styles.flex}>
              <SelectIn
                label="Change status"
                value={r.taxStatus}
                onChange={(taxStatus) => patch(r, { taxStatus })}
                options={(meta?.taxStatuses || [r.taxStatus]).filter((x: string) => canManage || x !== "VERIFIED" || r.taxStatus === "VERIFIED").map((x: string) => ({ key: x, label: titleCase(x) }))}
              />
            </View>
          )}
        />
        <Note>Rates come from each agreement as the accountant confirms them - none are assumed. TDS and GST are shown apart from rent and are never counted as income or cost.</Note>
      </Panel>
    </>
  );
};

/* ---------------------------------------------------------------- statement */
const StatementTab = ({ officeId }: { officeId: string }) => {
  const [p, setP] = useState<Period>({ period: "FY", financialYear: currentFinancialYear(), from: "", to: "" });
  const { data, error } = useQuery(() => getEnterpriseReport({ officeId, ...periodParams(p) }), [officeId, p.period, p.financialYear, p.from, p.to]);
  const st = data?.statements?.[0];
  return (
    <>
      <PeriodPicker value={p} onChange={setP} />
      <InlineError message={error} />
      {st ? (
        <>
          <Text variant="small" color="muted">
            {st.from ? `${fmtDate(st.from)} – ${fmtDate(st.to)}` : "All time"}
          </Text>
          <StatementView st={st} />
        </>
      ) : (
        <Note>Loading…</Note>
      )}
    </>
  );
};

/* ------------------------------------------------- office and lease papers */
const docType = (c?: string) => (c === "NOC" ? "NOC" : titleCase(c));
const OfficeDocuments = ({ officeId, ownerAgreement, tenantAgreement, documents = [], canManage, canDownload, reload, setError, ask }: {
  officeId: string;
  ownerAgreement?: Json | null;
  tenantAgreement?: Json | null;
  documents?: Json[];
  canManage: boolean;
  canDownload: boolean;
  reload: () => void;
  setError: (m: string) => void;
  ask: Ask;
}) => {
  const meta = useEnterpriseMeta();
  const { colors } = useTheme();
  const [form, setForm] = useState({ label: "", category: "LEASE_DEED", link: ownerAgreement ? "OWNER" : "OFFICE" });
  const rows = documents.filter((x) => !x.tenantId);
  const agreementLabel = (x: Json) =>
    x.agreementId && String(x.agreementId) === String(ownerAgreement?._id) ? "Owner lease" : x.agreementId && String(x.agreementId) === String(tenantAgreement?._id) ? "Tenant agreement" : x.agreementId ? "Earlier agreement" : "Office";
  const upload = async (file: { url: string; name: string }) => {
    if (!form.label.trim()) {
      setError("Name the document first (e.g. Lease deed, Electricity bill Oct)");
      return;
    }
    const agreementId = form.link === "OWNER" ? ownerAgreement?._id : form.link === "TENANT" ? tenantAgreement?._id : null;
    await uploadEnterpriseDocument({ officeId, agreementId, scope: agreementId ? "AGREEMENT" : "OFFICE", label: form.label, category: form.category, url: file.url, name: file.name });
    setForm((f) => ({ ...f, label: "" }));
    reload();
  };
  const review = async (x: Json, status: string) => {
    const notes = status === "REJECTED" ? await ask("Why is it rejected?") : "";
    if (notes === null) return;
    try {
      await reviewEnterpriseDocument(x._id, { status, notes });
      reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Panel title={`Office and lease documents · ${rows.length}`} icon="document-text-outline">
      <TextIn label="Document" value={form.label} onChange={(label) => setForm((f) => ({ ...f, label }))} placeholder="e.g. Registered lease deed, CAM bill Oct" />
      <SelectIn label="Type" value={form.category} onChange={(category) => setForm((f) => ({ ...f, category }))} options={options(meta?.documentCategories || ["LEASE_DEED", "BILL", "RECEIPT", "APPROVAL", "OTHER"], docType)} />
      <SelectIn label="Belongs to" value={form.link} onChange={(link) => setForm((f) => ({ ...f, link }))} options={[{ key: "OFFICE", label: "Office" }, ...(ownerAgreement ? [{ key: "OWNER", label: "Owner lease" }] : []), ...(tenantAgreement ? [{ key: "TENANT", label: "Tenant agreement" }] : [])]} />
      <BtnRow>
        <FilePick label="Upload" onError={setError} onUploaded={upload} disabled={!form.label.trim()} />
      </BtnRow>
      {rows.length ? (
        rows.map((x) => {
          const latest = x.versions?.[x.versions.length - 1];
          return (
            <View key={x._id} style={[styles.docLine, { borderTopColor: colors.divider }]}>
              <View style={styles.inline}>
                <Text variant="bodyStrong" style={styles.flex}>
                  {x.label}
                </Text>
                <Tag t={DOC_TONE[x.status] || "mute"}>{titleCase(x.status)}</Tag>
              </View>
              <Text variant="small" color="muted">
                {[x.category ? docType(x.category) : "", agreementLabel(x), latest ? `v${x.versions.length} · ${fmtDate(latest.uploadedAt)} · ${latest.uploadedByName || ""}` : "", x.notes].filter(Boolean).join(" · ")}
              </Text>
              <BtnRow>
                {latest ? <FileLink url={latest.url} name={latest.name || x.label} label="Open" canDownload={canDownload} onError={setError} /> : null}
                <FilePick
                  label="New version"
                  onError={setError}
                  onUploaded={async (file) => {
                    await uploadEnterpriseDocument({ documentId: x._id, officeId, scope: x.scope, url: file.url, name: file.name });
                    reload();
                  }}
                />
                {canManage && x.status !== "VERIFIED" ? <Btn label="Verify" onPress={() => review(x, "VERIFIED")} /> : null}
                {canManage && x.status !== "REJECTED" ? <Btn label="Reject" onPress={() => review(x, "REJECTED")} /> : null}
              </BtnRow>
            </View>
          );
        })
      ) : (
        <Note>No office or lease document yet</Note>
      )}
    </Panel>
  );
};

/* ------------------------------------------------- tenant checklist (2.4) */
const DocumentsTab = ({ tenant, officeId, agreementId, checklist, documents = [], canManage, canDownload, reload, setError, ask }: {
  tenant?: Json | null;
  officeId: string;
  agreementId?: string;
  checklist?: Json | null;
  documents?: Json[];
  canManage: boolean;
  canDownload: boolean;
  reload: () => void;
  setError: (m: string) => void;
  ask: Ask;
}) => {
  const { colors } = useTheme();
  if (!tenant || !checklist)
    return (
      <Panel title="Tenant documents" icon="document-text-outline">
        <Text variant="small" color="muted">
          Add the tenant first; their checklist follows their entity type.
        </Text>
      </Panel>
    );
  const send = (r: Json) => async (file: { url: string; name: string }) => {
    await uploadEnterpriseDocument({ tenantId: tenant._id, officeId, agreementId: r.scope === "AGREEMENT" ? agreementId : null, signatoryId: r.signatoryId, scope: r.scope, checklistKey: r.key, label: r.label, url: file.url, name: file.name });
    reload();
  };
  const review = async (r: Json, status: string) => {
    const notes = status === "REJECTED" || status === "NOT_APPLICABLE" ? await ask(status === "REJECTED" ? "Why is it rejected?" : "Why is it not applicable?") : "";
    if (notes === null) return;
    try {
      await reviewEnterpriseDocument(r.document?._id, { status, notes, row: { tenantId: tenant._id, officeId, scope: r.scope, checklistKey: r.key, signatoryId: r.signatoryId, agreementId: r.scope === "AGREEMENT" ? agreementId : null, label: r.label } });
      reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Panel title={`Checklist · ${titleCase(tenant.entityType)} · ${checklist.verified}/${checklist.required} verified`} icon="document-text-outline">
      <Note>Files are kept in a protected folder: only the Admin or a user allowed to download client documents can open them, and each download is logged. An upload is not proof; a manager marks it verified.</Note>
      {checklist.sourceNeedsConfirmation ? <Note>This checklist is based on existing onboarding records. Confirm the current company approved version in Enterprise → Document checklists.</Note> : null}
      {(checklist.rows || []).length ? (
        checklist.rows.map((r: Json) => {
          const doc = r.document;
          const status = doc?.status || "PENDING";
          const latest = doc?.versions?.[doc.versions.length - 1];
          return (
            <View key={`${r.key}:${r.signatoryId || ""}`} style={[styles.docLine, { borderTopColor: colors.divider }]}>
              <View style={styles.inline}>
                <Text variant="bodyStrong" style={styles.flex}>
                  {r.label}
                  {r.required ? "" : " (optional)"}
                </Text>
                <Tag t={DOC_TONE[status]}>{titleCase(status)}</Tag>
              </View>
              <Text variant="small" color="muted">
                {r.scope === "SIGNATORY" ? `Signing authority: ${r.signatoryName}` : r.scope === "AGREEMENT" ? "Agreement" : "Entity"}
                {r.hint ? ` · ${r.hint}` : ""}
                {doc?.notes ? ` · ${doc.notes}` : ""}
              </Text>
              {r.needsSignatory ? (
                <Text variant="small" color={colors.warning}>
                  Add a signing authority to the tenant first
                </Text>
              ) : (
                <BtnRow>
                  {latest ? <FileLink url={latest.url} name={latest.name || r.label} label={`Open v${doc.versions.length}`} canDownload={canDownload} onError={setError} /> : null}
                  <FilePick label={latest ? "New version" : "Upload"} onError={setError} onUploaded={send(r)} />
                  {canManage && latest && status !== "VERIFIED" ? <Btn label="Verify" onPress={() => review(r, "VERIFIED")} /> : null}
                  {canManage && latest && status === "UPLOADED" ? <Btn label="Reviewing" onPress={() => review(r, "UNDER_REVIEW")} /> : null}
                  {canManage && latest && status !== "REJECTED" ? <Btn label="Reject" onPress={() => review(r, "REJECTED")} /> : null}
                  {canManage && status !== "NOT_APPLICABLE" && !latest ? <Btn label="N/A" onPress={() => review(r, "NOT_APPLICABLE")} /> : null}
                </BtnRow>
              )}
            </View>
          );
        })
      ) : (
        <Note>No checklist for this entity type yet. The Admin can set one under Document checklists.</Note>
      )}
      {documents.filter((x) => !x.checklistKey).length ? <Note>{`${documents.filter((x) => !x.checklistKey).length} other document(s) on file`}</Note> : null}
    </Panel>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  gap6: { gap: 6 },
  inline: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  endCol: { alignItems: "flex-end", gap: 4 },
  tagsEnd: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 4 },
  tabs: { gap: 6, paddingVertical: 2 },
  tab: { flexDirection: "row", alignItems: "center", gap: 6, height: 36, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1.5 },
  historyLine: { paddingVertical: 6, gap: 3 },
  notice: { borderRadius: 12, padding: 10 },
  contact: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 4 },
  docLine: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, gap: 6 },
});
