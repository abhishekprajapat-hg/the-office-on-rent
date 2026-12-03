import React, { useLayoutEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { getOwnerDetail, getTenantDetail, type Json } from "../../api/enterprise";
import { AG_TONE, CONTACT_ROLE, DOC_TONE, fmtDate, money, STATUS_TONE, statusLabel, tenureLabel, titleCase } from "../../lib/enterprise";
import { useQuery } from "../../lib/useQuery";
import type { RootStackParamList } from "../../navigation/types";
import { useTheme } from "../../theme/ThemeProvider";
import { Body, ErrorState, InlineError, Loading, Text } from "../../ui";
import { Attachments, Btn, BtnRow, DataList, FileLink, Group, Note, OfficeLink, Panel, Row, Stat, StatGrid, Tag, useEnterpriseAccess } from "../../components/enterprise/kit";
import { EnterpriseOwnerForm, OwnerKycPanel, TenantForm } from "../../components/enterprise/forms";
import { OccupancyHistory } from "../../components/enterprise/shared";

/*
 * One Enterprise Owner or tenant with everything about them (the web's
 * EnterprisePartyPage): profile and contacts, the offices involved, each
 * agreement with its terms, money, deposit, TDS / GST, notice and documents,
 * KYC and history.
 */
const DocList = ({ docs = [], canDownload, empty = "No document", onError }: { docs?: Json[]; canDownload: boolean; empty?: string; onError: (m: string) => void }) => {
  const { colors } = useTheme();
  if (!docs.length) return <Note>{empty}</Note>;
  return (
    <View>
      {docs.map((d, i) => {
        const latest = d.versions?.[d.versions.length - 1];
        return (
          <View key={d._id} style={[styles.docLine, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
            <View style={styles.inline}>
              <Text variant="smallStrong" style={styles.flex}>
                {d.label}
              </Text>
              <Tag t={DOC_TONE[d.status] || "mute"}>{titleCase(d.status)}</Tag>
            </View>
            <Text variant="tiny" color="faint">
              {[d.category ? titleCase(d.category) : "", latest ? `v${d.versions.length} · ${fmtDate(latest.uploadedAt)}` : ""].filter(Boolean).join(" · ")}
            </Text>
            {latest ? <FileLink url={latest.url} name={latest.name || d.label} label="Open" canDownload={canDownload} onError={onError} /> : null}
          </View>
        );
      })}
    </View>
  );
};

const AgreementCard = ({ a, isOwner, canDownload, onError }: { a: Json; isOwner: boolean; canDownload: boolean; onError: (m: string) => void }) => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const [open, setOpen] = useState(Boolean(a.isCurrent));
  const m = a.money || {};
  return (
    <Panel title={`${a.agreementCode} · ${a.officeName}`} icon="key-outline">
      <View style={styles.inline}>
        <Tag t={AG_TONE[a.status] || "mute"}>{titleCase(a.status)}</Tag>
        {a.isCurrent ? <Tag t="info">Current</Tag> : null}
      </View>
      <BtnRow>
        <Btn label={open ? "Hide details" : "Show details"} onPress={() => setOpen((x) => !x)} />
        <Btn label="Open office" icon="open-outline" onPress={() => navigation.navigate("EnterpriseOffice", { officeId: String(a.officeId) })} />
      </BtnRow>
      <StatGrid>
        <Stat label="Rent now" value={a.rentNow == null ? "–" : money(a.rentNow)} note={`Base ${money(a.baseRent)}`} />
        <Stat label="Term" value={`${fmtDate(a.commencementDate)} – ${fmtDate(a.endDate)}`} note={a.tenureMonths ? tenureLabel(a.tenureMonths) : undefined} />
        <Stat label={isOwner ? "Billed by landlord (due so far)" : "Billed to tenant (due so far)"} value={money(m.billed)} note={`Upcoming ${money(m.upcoming)}${m.gst ? ` · incl. GST ${money(m.gst)}` : ""}`} />
        <Stat label={isOwner ? "Paid" : "Received"} value={money(m.settledCash)} tone="ok" note={m.tds ? `+ TDS ${money(m.tds)}` : undefined} />
        <Stat label="Outstanding" value={money(m.outstanding)} tone={m.overdue ? "bad" : "warn"} note={m.overdue ? `Overdue ${money(m.overdue)}` : undefined} />
        <Stat label="Deposit held" value={money(a.deposit?.held)} note={`${isOwner ? "Paid" : "Collected"} ${money(a.deposit?.paidOrCollected)} of ${money(a.deposit?.required)}`} />
      </StatGrid>
      {open ? (
        <>
          <View>
            <Row label="Office">{`${a.officeName} (${statusLabel(a.officeStatus)})`}</Row>
            <Row label="Building address">{a.officeAddress}</Row>
            <Row label="Agreement type">{a.agreementType || "–"}</Row>
            <Row label="Signed / possession">{`${fmtDate(a.signingDate)} / ${fmtDate(a.possessionDate)}`}</Row>
            <Row label="Commencement / rent starts">{`${fmtDate(a.commencementDate)} / ${fmtDate(a.rentCommencementDate || a.commencementDate)}`}</Row>
            <Row label="Expiry">{`${fmtDate(a.endDate)}${a.billingEndDate ? ` · billed to ${fmtDate(a.billingEndDate)}` : ""}`}</Row>
            <Row label="Tenure">{a.tenureMonths ? tenureLabel(a.tenureMonths) : "–"}</Row>
            <Row label="Lock-in">{[a.lockInMonths ? tenureLabel(a.lockInMonths) : "", a.lockInEndDate ? `expires ${fmtDate(a.lockInEndDate)}` : ""].filter(Boolean).join(" · ") || "–"}</Row>
            <Row label="Notice period">{a.noticePeriodMonths ? tenureLabel(a.noticePeriodMonths) : "–"}</Row>
            {a.notice?.status ? <Row label="Notice">{`${titleCase(a.notice.status)} · from ${fmtDate(a.notice.activationDate)} · vacating ${fmtDate(a.notice.expectedVacatingDate)}${a.notice.remarks ? ` · ${a.notice.remarks}` : ""}`}</Row> : null}
            {a.occupancyEndedAt ? <Row label="Occupancy ended">{`${fmtDate(a.occupancyEndedAt)}${a.occupancyEndReason ? ` · ${a.occupancyEndReason}` : ""}`}</Row> : null}
            <Row label="Rent due day">{a.rentDueDay || "–"}</Row>
            <Row label="Maintenance">{a.maintenance?.method === "PER_SQFT" ? `${money(a.maintenance.rate)}/sq ft × ${a.maintenance.area} = ${money(a.maintenanceMonthly)}` : a.maintenanceMonthly ? money(a.maintenanceMonthly) : titleCase(a.maintenance?.method || "INCLUDED")}</Row>
            <Row label="GST">{a.gstApplicable === false ? "Not applicable" : a.gstPercent != null ? `${a.gstPercent}%` : "Not set"}</Row>
            <Row label="TDS">{a.tdsPercent != null ? `${a.tdsPercent}% · expected ${money(m.tdsExpected)} · recorded ${money(m.tds)}` : "None"}</Row>
            <Row label="Deposit">{`Required ${money(a.deposit?.required)} · refunded ${money(a.deposit?.refunded)} · deducted ${money(a.deposit?.deducted)}`}</Row>
            {a.renewalTerms ? <Row label="Renewal terms">{a.renewalTerms}</Row> : null}
            {a.terminationTerms ? <Row label="Termination terms">{a.terminationTerms}</Row> : null}
          </View>
          <Group title="Rent and escalations">
            <Text variant="small">
              From {fmtDate(a.rentCommencementDate || a.commencementDate)}: {money(a.baseRent)}
            </Text>
            {(a.escalationHistory || []).map((e: Json, i: number) => (
              <Text key={i} variant="small">
                From {fmtDate(e.effectiveDate)}: {money(e.rentBefore)} → {money(e.rentAfter)} ({e.method === "PERCENT" ? `+${e.value}%` : e.method === "AMOUNT" ? `+${money(e.value)}` : "new rent"})
              </Text>
            ))}
          </Group>
          <Group title="Due next">
            {(m.dueNow || []).length ? (
              m.dueNow.map((o: Json) => (
                <View key={o._id} style={styles.inline}>
                  <Text variant="small" style={styles.flex}>
                    {o.label} · {fmtDate(o.dueDate)}
                  </Text>
                  <Text variant="smallStrong" color={o.daysOverdue ? colors.danger : colors.text}>
                    {money(o.balance)}
                    {o.daysOverdue ? ` · ${o.daysOverdue}d late` : ""}
                  </Text>
                </View>
              ))
            ) : (
              <Note>Nothing outstanding</Note>
            )}
          </Group>
          <Group title={`Agreement documents · ${a.documents?.length || 0}`}>
            <DocList docs={a.documents} canDownload={canDownload} onError={onError} empty="No agreement document yet - upload on the office's Documents tab or in the agreement form" />
          </Group>
          <Group title={`${isOwner ? "Payments made" : "Money received"} · ${a.payments?.length || 0}`}>
            <DataList
              rows={a.payments || []}
              empty="No payment yet"
              columns={[
                { label: "", render: (t) => <Text variant="bodyStrong">{`${fmtDate(t.date)} · ${money(t.amount)}`}</Text> },
                { label: "TDS", render: (t) => money(t.tdsAmount) },
                { label: "Mode / ref", render: (t) => [titleCase(t.mode), t.reference].filter(Boolean).join(" · ") },
                { label: "Proof", render: (t) => <Attachments files={t.attachments} canDownload={canDownload} target="transaction" id={t._id} onError={onError} /> },
              ]}
            />
          </Group>
          {(a.agreementExpenses || []).length || (a.taxRecords || []).length ? (
            <>
              <Group title="Registration / stamp duty">
                <DataList
                  rows={a.agreementExpenses || []}
                  empty="None"
                  columns={[
                    { label: "", render: (r) => <Text variant="bodyStrong">{`${titleCase(r.expenseType)} · ${money(r.amount)}`}</Text> },
                    { label: "Date", render: (r) => fmtDate(r.date) },
                    { label: "Status", render: (r) => titleCase(r.paymentStatus) },
                  ]}
                />
              </Group>
              <Group title="TDS / GST records">
                <DataList
                  rows={a.taxRecords || []}
                  empty="None"
                  columns={[
                    { label: "", render: (r) => <Text variant="bodyStrong">{`${r.taxType} · ${[r.financialYear, r.period].filter(Boolean).join(" ")}`}</Text> },
                    { label: "Amount", render: (r) => money(r.amount) },
                    { label: "Status", render: (r) => titleCase(r.taxStatus) },
                  ]}
                />
              </Group>
            </>
          ) : null}
        </>
      ) : null}
    </Panel>
  );
};

export const EnterprisePartyScreen = () => {
  const { params } = useRoute<RouteProp<RootStackParamList, "EnterpriseParty">>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const isOwner = params.kind === "OWNER";
  const { canManage, canDownload } = useEnterpriseAccess();
  const [editing, setEditing] = useState(false);
  const [actionError, setActionError] = useState("");
  const { data: d, error, loading, refreshing, refresh, reload } = useQuery(() => (isOwner ? getOwnerDetail(params.partyId) : getTenantDetail(params.partyId)), [params.partyId, isOwner]);
  useLayoutEffect(() => {
    if (d?.party) navigation.setOptions({ title: isOwner ? d.party.name : d.party.legalName });
  }, [navigation, d?.party, isOwner]);
  if (loading) return <Loading />;
  if (!d) return <ErrorState message={error || "Couldn't load this record"} onRetry={refresh} />;
  const p = d.party;
  const s = d.summary || {};
  const contacts = (p.contacts || []).filter((c: Json) => c.active !== false);
  return (
    <Body onRefresh={refresh} refreshing={refreshing}>
      <Text variant="small" color="muted">
        {[isOwner ? p.ownerCode : p.tenantCode, isOwner ? p.entityName : p.tradeName, titleCase(p.entityType || "INDIVIDUAL"), p.active === false ? "Inactive" : ""].filter(Boolean).join(" · ")}
      </Text>
      <BtnRow>
        <Btn label={`Edit ${isOwner ? "owner" : "tenant"}`} icon="create-outline" onPress={() => setEditing(true)} />
      </BtnRow>
      <InlineError message={actionError || error} />

      <StatGrid>
        <Stat label="Offices" value={s.offices} />
        <Stat label="Agreements" value={`${s.currentAgreements} current`} note={`${s.totalAgreements} in all`} />
        <Stat label="Rent / month now" value={money(s.monthlyRent)} tone="info" />
        <Stat label={isOwner ? "Billed by them (due so far)" : "Billed to them (due so far)"} value={money(s.billed)} note={`Upcoming ${money(s.upcoming)}`} />
        <Stat label={isOwner ? "Paid to them" : "Received from them"} value={money(s.settled)} tone="ok" note={s.tds ? `+ TDS ${money(s.tds)}` : undefined} />
        <Stat label="Outstanding" value={money(s.outstanding)} tone={s.overdue ? "bad" : "warn"} note={s.overdue ? `Overdue ${money(s.overdue)}` : undefined} />
        <Stat label="Deposit held" value={money(s.depositHeld)} note={isOwner ? "With this landlord" : "Owed back to this tenant"} />
      </StatGrid>

      <Panel title="Details" icon={isOwner ? "key-outline" : "people-outline"}>
        <View>
          {isOwner ? (
            <>
              <Row label="Phone">{p.phone || "–"}</Row>
              <Row label="Email">{p.email || "–"}</Row>
              <Row label="Address">{p.address || "–"}</Row>
              <Row label="PAN">{p.pan || "–"}</Row>
              <Row label="GSTIN">{p.gstin || "–"}</Row>
            </>
          ) : (
            <>
              <Row label="Trade name">{p.tradeName || "–"}</Row>
              <Row label="Business address">{p.businessAddress || "–"}</Row>
              <Row label="Registered address">{p.registeredAddress || "–"}</Row>
              <Row label="PAN">{p.pan || "–"}</Row>
              <Row label="GSTIN">{p.gstin || "–"}</Row>
              {p.cin ? <Row label="CIN">{p.cin}</Row> : null}
              {p.llpin ? <Row label="LLPIN">{p.llpin}</Row> : null}
              <Row label="TAN">{p.tan || "–"}</Row>
            </>
          )}
          {p.notes ? <Row label="Notes">{p.notes}</Row> : null}
          <Row label="Added">{fmtDate(p.createdAt)}</Row>
        </View>
      </Panel>
      <Panel title={`Contacts · ${contacts.length}`} icon="people-outline">
        {contacts.length ? (
          contacts.map((c: Json, i: number) => (
            <Group key={c._id || i}>
              <View style={styles.inline}>
                <Tag t={c.role === "SIGNATORY" ? "vio" : c.role === "ESCALATION" ? "warn" : "a"}>{CONTACT_ROLE[c.role] || titleCase(c.role)}</Tag>
                <Text variant="bodyStrong">{c.name}</Text>
              </View>
              <Text variant="small" color="muted">
                {[c.designation, c.phone, c.email].filter(Boolean).join(" · ") || "No phone / email"}
              </Text>
            </Group>
          ))
        ) : (
          <Note>No contact saved</Note>
        )}
      </Panel>

      <Panel title={`Offices · ${(d.offices || []).length}`} icon="business-outline">
        <DataList
          rows={d.offices || []}
          empty={isOwner ? "No office leased from this owner yet" : "No office rented yet"}
          columns={[
            { label: "", render: (o) => <OfficeLink id={o._id} label={`${o.officeCode} · ${o.name}`} /> },
            { label: "Building address", render: (o) => o.address },
            { label: "Status", render: (o) => <Tag t={STATUS_TONE[o.status] || "mute"}>{statusLabel(o.status)}</Tag> },
          ]}
        />
      </Panel>

      <Text variant="heading">Agreements · {(d.agreements || []).length}</Text>
      {(d.agreements || []).length ? (
        d.agreements.map((a: Json) => <AgreementCard key={a._id} a={a} isOwner={isOwner} canDownload={canDownload} onError={setActionError} />)
      ) : (
        <Note>{`No agreement yet. Add one from an office's ${isOwner ? "Owner lease" : "Tenant"} tab.`}</Note>
      )}

      {isOwner ? (
        <Panel title="KYC and company documents" icon="shield-checkmark-outline">
          <OwnerKycPanel owner={p} canManage={canManage} canDownload={canDownload} />
        </Panel>
      ) : (
        <Panel title={`Documents · ${d.checklist ? `${d.checklist.verified}/${d.checklist.required} required verified` : ""}`} icon="shield-checkmark-outline">
          {(d.checklist?.rows || []).map((r: Json) => {
            const doc = r.document;
            const latest = doc?.versions?.[doc.versions.length - 1];
            return (
              <View key={`${r.key}-${r.signatoryId || ""}`} style={styles.docLine}>
                <View style={styles.inline}>
                  <Text variant="smallStrong" style={styles.flex}>
                    {r.label}
                    {r.required ? "" : " (optional)"} · {r.scope === "SIGNATORY" ? r.signatoryName : r.scope === "AGREEMENT" ? "Agreement" : "Company"}
                  </Text>
                  <Tag t={DOC_TONE[doc?.status || "PENDING"]}>{titleCase(doc?.status || "PENDING")}</Tag>
                </View>
                {latest ? <FileLink url={latest.url} name={latest.name || r.label} label="Open" canDownload={canDownload} onError={setActionError} /> : null}
              </View>
            );
          })}
          {(d.documents || []).filter((x: Json) => !x.checklistKey).length ? (
            <>
              <Text variant="smallStrong">Other documents</Text>
              <DocList docs={d.documents.filter((x: Json) => !x.checklistKey)} canDownload={canDownload} onError={setActionError} />
            </>
          ) : null}
          <Note>Upload or verify on the office's Documents tab, or with Edit tenant.</Note>
        </Panel>
      )}

      {!isOwner ? <OccupancyHistory rows={d.occupancy || []} showOffice /> : null}

      <Panel title="Money at a glance" icon={isOwner ? "wallet-outline" : "receipt-outline"}>
        <DataList
          rows={d.agreements || []}
          empty="No agreement"
          columns={[
            { label: "", render: (a) => <Text variant="bodyStrong">{`${a.agreementCode} · ${a.officeName}`}</Text> },
            { label: "Billed (due so far)", render: (a) => money(a.money?.billed) },
            { label: "Upcoming", render: (a) => money(a.money?.upcoming) },
            { label: isOwner ? "Paid" : "Received", render: (a) => money(a.money?.settledCash) },
            { label: "TDS", render: (a) => money(a.money?.tds) },
            { label: "Outstanding", render: (a) => <Text variant="smallStrong">{money(a.money?.outstanding)}</Text> },
            { label: "Deposit held", render: (a) => money(a.deposit?.held) },
          ]}
        />
      </Panel>
      <Note>Previous agreements and tenants stay here; nothing is deleted when an agreement ends.</Note>

      {editing && isOwner ? (
        <EnterpriseOwnerForm
          owner={p}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      ) : null}
      {editing && !isOwner ? (
        <TenantForm
          tenant={p}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      ) : null}
    </Body>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  inline: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  docLine: { paddingVertical: 8, gap: 3 },
});
