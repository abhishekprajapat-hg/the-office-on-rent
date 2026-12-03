import React, { useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import * as Sharing from "expo-sharing";
import { cacheDirectory, EncodingType, writeAsStringAsync } from "expo-file-system/legacy";
import * as XLSX from "xlsx";
import { errorMessage } from "../../api/client";
import {
  getEnterpriseDashboard, getEnterpriseReport, getOccupancyHistory, listEnterpriseAgreements, listEnterpriseOwners, listEnterpriseReminders, listOffices, listTenants,
  runEnterpriseReminders, type Json,
} from "../../api/enterprise";
import {
  currentFinancialYear, fmtDate, money, officeCity, officeLabel, officeName, periodParams, SEVERITY_TONE, statusLabel, titleCase, type Period,
} from "../../lib/enterprise";
import { useQuery } from "../../lib/useQuery";
import type { RootStackParamList } from "../../navigation/types";
import { useTheme } from "../../theme/ThemeProvider";
import { radius } from "../../theme/tokens";
import { Body, ErrorState, Icon, InlineError, Loading, Text } from "../../ui";
import {
  Btn, BtnRow, DataList, DateIn, Note, OfficeLink, Pair, Panel, PeriodPicker, ReminderList, SelectIn, Stat, StatGrid, Tag, TextIn, useEnterpriseAccess, useEnterpriseMeta,
} from "../../components/enterprise/kit";
import { EnterpriseOwnerForm, OfficeWizard, OwnerKycForm, TenantForm } from "../../components/enterprise/forms";
import { ChecklistAdmin } from "../../components/enterprise/moneyForms";
import { OccupancyHistory, StatementView } from "../../components/enterprise/shared";

/*
 * Enterprise Offices, the pages of the web's sidebar group: Dashboard,
 * Offices, Tenants, Owners, Payments & dues and Reports (EnterpriseDashboard.jsx
 * and EnterpriseWorkspacePage.jsx). Owner-side and tenant-side money is always
 * shown separately, never netted.
 */
type Nav = NativeStackNavigationProp<RootStackParamList>;
const useNav = () => useNavigation<Nav>();

/* ================================================================ Dashboard */
export const EnterpriseDashboardScreen = () => {
  const navigation = useNav();
  const meta = useEnterpriseMeta();
  const [period, setPeriod] = useState<Period>({ period: "MONTH", financialYear: currentFinancialYear(), from: "", to: "" });
  const [dialog, setDialog] = useState("");
  const [actionError, setActionError] = useState("");
  const { data, error, loading, refreshing, refresh, reload } = useQuery(
    () => Promise.all([getEnterpriseDashboard(periodParams(period)), listOffices(), listEnterpriseReminders()]),
    [period.period, period.financialYear, period.from, period.to],
  );
  if (loading) return <Loading />;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;
  const dash = data?.[0] || null;
  const offices = data?.[1]?.offices || [];
  const reminders = data?.[2]?.reminders || [];
  const checkNow = async () => {
    try {
      await runEnterpriseReminders();
      reload();
    } catch (e) {
      setActionError(errorMessage(e, "Could not check reminders"));
    }
  };
  return (
    <Body onRefresh={refresh} refreshing={refreshing}>
      <Text variant="small" color="muted">
        Manage offices the company leases from owners and rents to tenants, across every location.
      </Text>
      <BtnRow>
        {meta?.isAdmin ? <Btn label="Document checklists" icon="clipboard-outline" onPress={() => setDialog("checklists")} /> : null}
        <Btn label="Add office" icon="add" primary onPress={() => setDialog("office")} />
      </BtnRow>
      <InlineError message={actionError || error} />
      {dash ? (
        <>
          {/* Portfolio overview (10.1). */}
          <StatGrid>
            <Stat label="Total offices" value={dash.portfolio.offices} />
            <Stat label="Occupied" value={dash.portfolio.occupied} tone="ok" note={dash.portfolio.notice ? `${dash.portfolio.notice} on notice` : undefined} />
            <Stat label="Vacant" value={dash.portfolio.vacant} tone={dash.portfolio.vacant ? "bad" : "mute"} />
            <Stat label="Under fit-out" value={dash.portfolio.fitOut} tone="info" />
            <Stat label="Ready for occupancy" value={dash.portfolio.ready} tone="vio" />
            <Stat label="Under maintenance" value={dash.portfolio.underMaintenance} />
            <Stat label="Occupancy" value={`${dash.portfolio.occupancyPercent}%`} tone="ok" />
            <Stat label="Vacancy" value={`${dash.portfolio.vacancyPercent}%`} tone={dash.portfolio.vacancyPercent ? "warn" : "mute"} />
          </StatGrid>

          {/* Financial overview for the chosen period (10.2). */}
          <Panel title={`Financial overview · ${dash.range?.from ? `${fmtDate(dash.range.from)} – ${fmtDate(dash.range.to)}` : "all time"}`} icon="wallet-outline">
            <PeriodPicker value={period} onChange={setPeriod} />
            <StatGrid>
              <Stat label="Rent payable to landlords" value={money(dash.statement?.expenses?.rent)} tone="warn" />
              <Stat label="Rent receivable from tenants" value={money(dash.statement?.revenue?.rent)} tone="info" />
              <Stat label="Maintenance" value={money(dash.statement?.expenses?.maintenance)} note={`Billed to tenants ${money(dash.statement?.revenue?.maintenance)}`} />
              <Stat label="Electricity" value={money(dash.statement?.expenses?.electricity)} />
              <Stat label="Other recurring" value={money((dash.statement?.expenses?.otherCharges || 0) + (dash.statement?.expenses?.otherRecurring || 0))} />
              <Stat label="Revenue" value={money(dash.statement?.revenue?.total)} tone="info" />
              <Stat label="TDS" value={money(dash.statement?.tax?.tdsByTenantsExpected)} note={`Deducted by tenants · we deduct ${money(dash.statement?.tax?.tdsWeDeductExpected)}`} />
              <Stat label="GST" value={money(dash.statement?.tax?.gstCollected)} note={`Collected · paid ${money(dash.statement?.tax?.gstPaid)}`} />
              <Stat label="Deposits paid to landlords" value={money(dash.statement?.deposits?.paidToLandlord)} note={`Collected from tenants ${money(dash.statement?.deposits?.collectedFromTenant)}`} />
              <Stat label="Fit-out investment" value={money(dash.statement?.investment?.total)} note={`All time ${money(dash.investment?.total)}`} />
              <Stat label="Operating contribution" value={money(dash.statement?.contribution)} tone={(dash.statement?.contribution || 0) >= 0 ? "ok" : "bad"} note={`Vacancy cost ${money(dash.statement?.vacancy?.cost)}`} />
              <Stat label="Profit / loss" value={money(dash.statement?.profitLoss)} tone={(dash.statement?.profitLoss || 0) >= 0 ? "ok" : "bad"} note="After registration and investment" />
            </StatGrid>
          </Panel>

          <StatGrid>
            <Stat label="Pay landlords this month" value={money(dash.thisMonth.payable)} tone="warn" note={`Overdue ${money(dash.overdue.payable)}`} />
            <Stat label="Collect this month" value={money(dash.thisMonth.receivable)} tone="info" note={`Overdue ${money(dash.overdue.receivable)}`} />
            <Stat label="Next 30 days" value={`${dash.upcoming30.items} items`} tone="vio" note={`Pay ${money(dash.upcoming30.payable)} · collect ${money(dash.upcoming30.receivable)}`} />
            <Stat label="Contribution / month" value={money(dash.monthlyContribution)} tone={dash.monthlyContribution >= 0 ? "ok" : "bad"} note="Estimate for this month" />
            <Stat label="Vacancy holding cost" value={money(dash.holding?.monthly)} tone="bad" note={`per month now · ${money(dash.holding?.accumulated)} so far`} />
            <Stat label="Deposits with landlords" value={money(dash.deposits.heldByLandlords)} />
            <Stat label="Deposits owed to tenants" value={money(dash.deposits.owedToTenants)} />
            <Stat label="Fit-out" value={money(dash.fitOut.actual)} tone={dash.fitOut.actual > dash.fitOut.budget ? "bad" : "a"} note={`Budget ${money(dash.fitOut.budget)}`} />
          </StatGrid>

          <Panel title={`Upcoming vacancies · ${(dash.upcomingVacancies || []).length}`} icon="warning-outline">
            <DataList
              rows={dash.upcomingVacancies || []}
              rowKey={(v) => `${v.officeId}-${v.date}`}
              empty="No tenant expected to leave in the next 90 days"
              columns={[
                { label: "", render: (v) => <OfficeLink id={v.officeId} label={v.officeName} /> },
                { label: "Tenant", render: (v) => v.tenantName || "–" },
                { label: "Vacating", render: (v) => fmtDate(v.date) },
                { label: "", render: (v) => (v.onNotice ? <Tag t="warn">On notice</Tag> : <Tag t="mute">Agreement ends</Tag>) },
              ]}
            />
          </Panel>
          <Panel title="Office-wise contribution" icon="business-outline">
            <DataList
              rows={dash.officeStatements || []}
              rowKey={(o) => String(o.officeId)}
              onRow={(o) => navigation.navigate("EnterpriseOffice", { officeId: String(o.officeId) })}
              empty="No offices"
              columns={[
                { label: "", render: (o) => <Text variant="bodyStrong">{o.name}</Text> },
                { label: "Status", render: (o) => statusLabel(o.status) },
                { label: "Revenue", render: (o) => money(o.revenue?.total) },
                { label: "Expenses", render: (o) => money(o.expenses?.total) },
                { label: "Contribution", render: (o) => <Text variant="smallStrong" color={o.contribution < 0 ? "danger" : "text"}>{money(o.contribution)}</Text> },
              ]}
            />
          </Panel>

          <Panel title={`Reminders · ${reminders.length} open`} icon="notifications-outline" action={<Btn label="Check now" onPress={checkNow} />}>
            <ReminderList reminders={reminders} onChanged={reload} onError={setActionError} />
            <Note>Checked every hour from each agreement's own dates. Sent to Admin, Managers and the office's assigned employee, and to their phones when notifications are on. Mark one done once it's handled.</Note>
          </Panel>
          <Panel title={`Alerts · ${dash.alerts.length}`} icon="warning-outline">
            {dash.alerts.length ? (
              <DataList
                rows={dash.alerts}
                rowKey={(_a, i) => String(i)}
                columns={[
                  { label: "", render: (a) => <OfficeLink id={a.officeId} label={a.officeName} /> },
                  { label: "", render: (a) => <View style={styles.inline}><Tag t={SEVERITY_TONE[a.severity]}>{a.severity}</Tag><Text variant="small" style={styles.flex}>{a.message}</Text></View> },
                  { label: "", render: (a) => [a.date ? fmtDate(a.date) : "", a.amount ? money(a.amount) : ""].filter(Boolean).join(" · ") },
                ]}
              />
            ) : (
              <Note>Nothing needs attention</Note>
            )}
          </Panel>
          <Panel title={`Collections · ${dash.collections.length} overdue`} icon="wallet-outline">
            <DataList
              rows={dash.collections}
              rowKey={(c, i) => String(c._id || i)}
              empty="No tenant item overdue"
              columns={[
                { label: "", render: (c) => <OfficeLink id={c.officeId} label={c.officeName} /> },
                { label: "Tenant", render: (c) => c.tenantName },
                { label: "Item", render: (c) => c.label },
                { label: "Balance", render: (c) => money(c.balance) },
                { label: "Late", render: (c) => `${c.daysOverdue} d` },
                { label: "Promised / next", render: (c) => `${c.promisedDate ? fmtDate(c.promisedDate) : "–"} / ${c.nextFollowUpAt ? fmtDate(c.nextFollowUpAt) : "–"}` },
              ]}
            />
          </Panel>
        </>
      ) : null}

      <Panel title={`Office register · ${offices.length}`} icon="business-outline" action={<Btn label="Open offices" onPress={() => navigation.navigate("EnterpriseOffices")} />}>
        <Text variant="small" color="muted">
          View each office address, rental status, current tenant, and both sides of its rent on the Offices page.
        </Text>
      </Panel>

      {dialog === "office" ? <OfficeWizard onClose={() => setDialog("")} onSaved={(o) => navigation.navigate("EnterpriseOffice", { officeId: String(o._id) })} /> : null}
      {dialog === "checklists" ? <ChecklistAdmin onClose={() => setDialog("")} /> : null}
    </Body>
  );
};

/* ================================================================== Offices */
/* One office as a tile, like the coworking cabin tile: the status colour carries the card, money both ways at the foot. */
const OfficeTile = ({ office: o, onPress }: { office: Json; onPress: () => void }) => {
  const { colors } = useTheme();
  const rented = Boolean(o.tenantId || o.tenantName);
  const vacant = !rented && o.operationalStatus === "READY_VACANT";
  const reserved = ["NEGOTIATION", "TENANT_ONBOARDING", "NOTICE_EXIT"].includes(o.operationalStatus);
  const [fg, bg] = rented ? [colors.success, colors.successSoft] : vacant ? [colors.danger, colors.dangerSoft] : reserved ? [colors.warning, colors.warningSoft] : [colors.textMuted, colors.track];
  const label = o.operationalStatus === "NOTICE_EXIT" ? "Notice period" : rented ? "Occupied" : vacant ? "Vacant" : statusLabel(o.operationalStatus || "");
  const holder = o.tenantName || (vacant ? `Not rented${o.vacancyDays ? ` · ${o.vacancyDays} days` : ""}` : label);
  const area = o.area != null ? `${Number(o.area).toLocaleString("en-IN")} ${titleCase(o.areaBasis || "sq ft")}` : "";
  const place = [o.unit ? `Unit ${o.unit}` : "", o.floor ? `Floor ${o.floor}` : ""].filter(Boolean).join(" · ");
  const pill = place || area || o.officeCode || "Office";
  const city = officeCity(o.address);
  const alerts = Number(o.alertCount || 0);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${officeName(o)}, ${pill}, ${holder}. Open office details`}
      style={({ pressed }) => [styles.tile, { backgroundColor: bg, borderColor: colors.border, opacity: pressed ? 0.85 : 1 }]}
    >
      <View style={[styles.tileBar, { backgroundColor: fg }]} />
      <View style={styles.tileTop}>
        <View style={[styles.dot, { backgroundColor: fg }]} />
        <Text variant="tiny" color={fg} style={styles.flex} numberOfLines={1}>
          {label.toUpperCase()}
        </Text>
        {alerts ? (
          <View style={[styles.alerts, { backgroundColor: colors.warning }]}>
            <Text variant="tiny" color="#fff">
              {String(alerts)}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.tileMid}>
        <Text variant="heading" numberOfLines={1} align="center">
          {o.unit ? `Unit ${o.unit}` : o.name}
        </Text>
        <View style={[styles.tilePill, { backgroundColor: colors.surface }]}>
          <Text variant="tiny" numberOfLines={1}>
            {o.unit ? [o.floor ? `Floor ${o.floor}` : "", area].filter(Boolean).join(" · ") || o.officeCode : pill}
          </Text>
        </View>
        <Text variant="tiny" color="muted" numberOfLines={1} align="center">
          {holder}
          {city ? ` · ${city}` : ""}
        </Text>
      </View>
      <View style={[styles.tileFoot, { borderTopColor: colors.divider }]}>
        <View style={styles.tileMoney}>
          <Text variant="tiny" color="faint">
            OWE LANDLORD
          </Text>
          <Text variant="smallStrong">{money(o.financial?.payableOutstanding || 0)}</Text>
        </View>
        <View style={[styles.tileMoney, { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.divider }]}>
          <Text variant="tiny" color="faint">
            TENANT OWES
          </Text>
          <Text variant="smallStrong">{money(o.financial?.receivableOutstanding || 0)}</Text>
        </View>
      </View>
    </Pressable>
  );
};

export const EnterpriseOfficesScreen = () => {
  const navigation = useNav();
  const { colors } = useTheme();
  const { data, error, loading, refreshing, refresh, reload } = useQuery(() => listOffices());
  const [adding, setAdding] = useState(false);
  const offices: Json[] = data?.offices || [];
  // One building, many units (2.2): units are grouped under their building.
  const buildings = useMemo(() => {
    const map = new Map<string, Json[]>();
    offices.forEach((o) => {
      const k = o.buildingKey || o.name;
      map.set(k, [...(map.get(k) || []), o]);
    });
    return [...map.values()].map((units) => units.sort((a, b) => String(a.unit || "").localeCompare(String(b.unit || ""), undefined, { numeric: true })));
  }, [offices]);
  if (loading) return <Loading />;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;
  const legend: [string, number][] = [
    [colors.success, offices.filter((o) => o.tenantId || o.tenantName).length],
    [colors.danger, offices.filter((o) => !o.tenantId && !o.tenantName && o.operationalStatus === "READY_VACANT").length],
    [colors.warning, offices.filter((o) => o.expectedVacatingDate).length],
  ];
  return (
    <Body onRefresh={refresh} refreshing={refreshing}>
      <Text variant="small" color="muted">
        Choose an office to view its tenant, owner lease, documents, and payments.
      </Text>
      <BtnRow>
        <Btn label="Add office" icon="add" primary onPress={() => setAdding(true)} />
      </BtnRow>
      <View style={styles.legend}>
        {legend.map(([c, n], i) => (
          <View key={i} style={styles.inline}>
            <View style={[styles.dot, { backgroundColor: c }]} />
            <Text variant="small" color="muted">
              {n} {["rented", "vacant", "on notice"][i]}
            </Text>
          </View>
        ))}
      </View>
      {buildings.length ? (
        buildings.map((units) => (
          <View key={units[0]._id} style={styles.building}>
            <View style={styles.inline}>
              <Icon name="business" size={15} color={colors.primary} />
              <Text variant="heading">{units[0].name}</Text>
            </View>
            <Text variant="small" color="muted">
              {units[0].address} · {units.length} unit{units.length === 1 ? "" : "s"}
            </Text>
            <View style={styles.tiles}>
              {units.map((o) => (
                <OfficeTile key={o._id} office={o} onPress={() => navigation.navigate("EnterpriseOffice", { officeId: String(o._id) })} />
              ))}
            </View>
          </View>
        ))
      ) : (
        <Note>No offices added yet. Add your first office to get started.</Note>
      )}
      {adding ? (
        <OfficeWizard
          onClose={() => setAdding(false)}
          onSaved={(o) => {
            reload();
            navigation.navigate("EnterpriseOffice", { officeId: String(o._id) });
          }}
        />
      ) : null}
    </Body>
  );
};

/* ================================================================== Tenants */
export const EnterpriseTenantsScreen = () => {
  const navigation = useNav();
  const { data, error, loading, refreshing, refresh, reload } = useQuery(() => Promise.all([listTenants(), listOffices()]));
  const [tenant, setTenant] = useState<Json | null | undefined>(undefined);
  if (loading) return <Loading />;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;
  const tenants: Json[] = data?.[0]?.tenants || [];
  const offices: Json[] = data?.[1]?.offices || [];
  const officeByTenant = new Map<string, Json[]>();
  offices.filter((o) => o.tenantId).forEach((o) => officeByTenant.set(String(o.tenantId), [...(officeByTenant.get(String(o.tenantId)) || []), o]));
  return (
    <Body onRefresh={refresh} refreshing={refreshing}>
      <Text variant="small" color="muted">
        Tenant entities, their current Enterprise offices, and registration details.
      </Text>
      <BtnRow>
        <Btn label="Add tenant" icon="add" primary onPress={() => setTenant(null)} />
      </BtnRow>
      <Panel title={`Tenant directory · ${tenants.length}`} icon="people-outline">
        <Note>Open a tenant to see all their details: agreements, rent, payments, deposits, TDS, notice, documents and history.</Note>
        <DataList
          rows={tenants}
          empty="No tenants added yet"
          onRow={(t) => navigation.navigate("EnterpriseParty", { partyId: String(t._id), kind: "TENANT" })}
          columns={[
            { label: "", render: (t) => <View><Text variant="bodyStrong">{t.tradeName || t.legalName}</Text><Text variant="tiny" color="faint">{[t.tradeName && t.tradeName !== t.legalName ? t.legalName : "", t.tenantCode].filter(Boolean).join(" · ")}</Text></View> },
            { label: "Entity type", render: (t) => titleCase(t.entityType) },
            {
              label: "Rented office(s)",
              render: (t) => {
                const linked = officeByTenant.get(String(t._id)) || [];
                return linked.length ? <View style={styles.endCol}>{linked.map((o) => <OfficeLink key={o._id} id={o._id} label={officeLabel(o)} />)}</View> : "No current office";
              },
            },
            { label: "PAN / GSTIN", render: (t) => [t.pan && `PAN ${t.pan}`, t.gstin && `GSTIN ${t.gstin}`].filter(Boolean).join(" · ") || "—" },
            { label: "Contacts", render: (t) => String((t.contacts || []).filter((c: Json) => c.active !== false).length) },
          ]}
          actions={(t) => <Btn label="Edit" icon="create-outline" onPress={() => setTenant(t)} />}
        />
      </Panel>
      <OccupancySearch />
      {tenant !== undefined ? (
        <TenantForm
          tenant={tenant || undefined}
          onClose={() => setTenant(undefined)}
          onSaved={() => {
            setTenant(undefined);
            reload();
          }}
        />
      ) : null}
    </Body>
  );
};

/* Previous and current tenants of every office, searchable (12.2, 12.3). */
const OccupancySearch = () => {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const { data, error } = useQuery(() => getOccupancyHistory({ q: q || undefined, status: status || undefined }), [q, status]);
  return (
    <View style={styles.gap}>
      <TextIn label="Search tenant history" value={q} onChange={setQ} placeholder="Tenant, office, unit, contact, phone…" />
      <SelectIn label="Status" value={status} onChange={setStatus} placeholder="All" options={[{ key: "ACTIVE", label: "Active tenants" }, { key: "NOTICE", label: "On notice" }, { key: "PREVIOUS", label: "Previous tenants" }, { key: "UPCOMING", label: "Upcoming" }]} />
      <InlineError message={error} />
      <OccupancyHistory rows={data?.rows || []} showOffice />
    </View>
  );
};

/* =================================================================== Owners */
export const EnterpriseOwnersScreen = () => {
  const navigation = useNav();
  const { canManage, canDownload } = useEnterpriseAccess();
  const { data, error, loading, refreshing, refresh, reload } = useQuery(() => Promise.all([listEnterpriseOwners(), listEnterpriseAgreements()]));
  const [owner, setOwner] = useState<Json | null | undefined>(undefined);
  const [kycOwner, setKycOwner] = useState<Json | null>(null);
  if (loading) return <Loading />;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;
  const owners: Json[] = data?.[0]?.owners || [];
  // Offices each Enterprise Owner leases to us, from their owner-side master leases.
  const officesByOwner = new Map<string, Json[]>();
  (data?.[1]?.agreements || [])
    .filter((a: Json) => a.side === "OWNER" && a.enterpriseOwnerId && a.status !== "TERMINATED")
    .forEach((a: Json) => {
      const key = String(a.enterpriseOwnerId);
      const list = officesByOwner.get(key) || [];
      if (!list.some((x) => String(x._id) === String(a.officeId))) list.push({ _id: a.officeId, name: a.officeName, officeCode: a.officeCode });
      officesByOwner.set(key, list);
    });
  return (
    <Body onRefresh={refresh} refreshing={refreshing}>
      <Text variant="small" color="muted">
        Landlords and owner entities for leased Enterprise Offices. Stored separately from CRM owners.
      </Text>
      <BtnRow>
        <Btn label="Add owner" icon="add" primary onPress={() => setOwner(null)} />
      </BtnRow>
      <Panel title={`Owner directory · ${owners.length}`} icon="key-outline">
        <Note>Open an owner to see all their details: leases, rent, payments, deposits, TDS, KYC and documents.</Note>
        <DataList
          rows={owners}
          empty="No Enterprise Owners added yet"
          onRow={(o) => navigation.navigate("EnterpriseParty", { partyId: String(o._id), kind: "OWNER" })}
          columns={[
            { label: "", render: (o) => <View><Text variant="bodyStrong">{o.name}</Text><Text variant="tiny" color="faint">{[o.entityName, titleCase(o.entityType || "INDIVIDUAL"), o.ownerCode].filter(Boolean).join(" · ")}</Text></View> },
            {
              label: "Leased offices",
              render: (o) => {
                const linked = officesByOwner.get(String(o._id)) || [];
                return linked.length ? <View style={styles.endCol}>{linked.map((x) => <OfficeLink key={x._id} id={x._id} label={officeLabel(x)} />)}</View> : "No office yet";
              },
            },
            { label: "Phone", render: (o) => o.phone || "—" },
            { label: "Email", render: (o) => o.email || "—" },
            {
              label: "Contacts",
              render: (o) => {
                const list = (o.contacts || []).filter((c: Json) => c.active !== false);
                return list.length ? `${list.slice(0, 2).map((c: Json) => c.name).join(", ")}${list.length > 2 ? ` +${list.length - 2}` : ""}` : "—";
              },
            },
          ]}
          actions={(o) => (
            <>
              <Btn label="KYC" icon="shield-checkmark-outline" onPress={() => setKycOwner(o)} />
              <Btn label="Edit" icon="create-outline" onPress={() => setOwner(o)} />
            </>
          )}
        />
      </Panel>
      {kycOwner ? <OwnerKycForm owner={kycOwner} canManage={canManage} canDownload={canDownload} onClose={() => setKycOwner(null)} /> : null}
      {owner !== undefined ? (
        <EnterpriseOwnerForm
          owner={owner || undefined}
          onClose={() => setOwner(undefined)}
          onSaved={() => {
            setOwner(undefined);
            reload();
          }}
        />
      ) : null}
    </Body>
  );
};

/* ========================================================= Payments & dues */
export const EnterprisePaymentsScreen = () => {
  const navigation = useNav();
  const [range, setRange] = useState({ from: "", to: "" });
  const { data, error, loading, refreshing, refresh } = useQuery(() => getEnterpriseReport(range), [range.from, range.to]);
  if (loading) return <Loading />;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;
  const report = data || {};
  return (
    <Body onRefresh={refresh} refreshing={refreshing}>
      <Text variant="small" color="muted">
        Track what is payable to each owner and collectible from each tenant.
      </Text>
      <Pair>
        <DateIn label="From" value={range.from} onChange={(from) => setRange((r) => ({ ...r, from }))} />
        <DateIn label="To" value={range.to} onChange={(to) => setRange((r) => ({ ...r, to }))} />
      </Pair>
      <InlineError message={error} />
      <Panel title={`Open / settled items · ${(report.obligations || []).length}`} icon="receipt-outline">
        <DataList
          rows={report.obligations || []}
          rowKey={(o, i) => String(o._id || i)}
          empty="No due items in this range"
          columns={[
            { label: "", render: (o) => <Text variant="bodyStrong">{o.office}</Text> },
            { label: "Direction", render: (o) => (o.side === "PAYABLE" ? "Pay owner" : "Collect from tenant") },
            { label: "Item", render: (o) => o.label },
            { label: "Due", render: (o) => fmtDate(o.dueDate) },
            { label: "Balance", render: (o) => money(o.balance) },
            { label: "Status", render: (o) => titleCase(o.status) },
          ]}
        />
      </Panel>
      <Panel title={`Payments · ${(report.transactions || []).length}`} icon="wallet-outline">
        <DataList
          rows={report.transactions || []}
          rowKey={(t, i) => String(t._id || i)}
          onRow={(t) => t.officeId && navigation.navigate("EnterpriseOffice", { officeId: String(t.officeId) })}
          empty="No payments in this range"
          columns={[
            { label: "", render: (t) => <Text variant="bodyStrong">{t.office}</Text> },
            { label: "Direction", render: (t) => (t.direction === "PAYABLE" ? "Paid to owner" : "Received from tenant") },
            { label: "Date", render: (t) => fmtDate(t.date) },
            { label: "Cash", render: (t) => money(t.amount) },
            { label: "TDS", render: (t) => money(t.tdsAmount) },
            { label: "Reference", render: (t) => t.reference || t.bankReference || "—" },
          ]}
        />
      </Panel>
    </Body>
  );
};

/* ================================================================== Reports */
const day = (d?: string) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const sideLabel = (side?: string) => (side === "OWNER" || side === "PAYABLE" ? "Landlord" : "Tenant");

/* The web's Excel export, sheet for sheet; the phone hands the file to the share sheet. */
const exportWorkbook = async (report: Json, fileName: string) => {
  const workbook = XLSX.utils.book_new();
  const addSheet = (name: string, rows: Json[]) => XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows.length ? rows : [{ "": "No rows" }]), name);
  const flat = (st: Json) => ({
    office: st.office, status: st.status, revenue: st.revenue?.total, rentReceived: st.revenue?.rent, maintenanceBilled: st.revenue?.maintenance, rentPaid: st.expenses?.rent,
    maintenancePaid: st.expenses?.maintenance, electricity: st.expenses?.electricity, otherExpenses: (st.expenses?.otherCharges || 0) + (st.expenses?.otherRecurring || 0),
    operatingExpenses: st.expenses?.total, contribution: st.contribution, vacancyDays: st.vacancy?.days, vacancyCost: st.vacancy?.cost, registration: st.registration?.total,
    investment: st.investment?.total, profitLoss: st.profitLoss, cashReceived: st.cash?.received, cashPaid: st.cash?.paid, gstCollected: st.tax?.gstCollected, gstPaid: st.tax?.gstPaid,
    tdsByTenants: st.tax?.tdsByTenantsExpected, tdsWeDeduct: st.tax?.tdsWeDeductExpected, depositsPaid: st.deposits?.paidToLandlord, depositsCollected: st.deposits?.collectedFromTenant,
  });
  addSheet("Statement", [...(report.statements || []).map(flat), ...(report.statements?.length > 1 ? [flat({ office: "PORTFOLIO", ...report.portfolioStatement })] : [])]);
  addSheet("Offices", report.offices || []);
  addSheet("Occupancy", (report.occupancy || []).map((r: Json) => ({ office: r.office, tenant: r.tenantName, agreement: r.agreementCode, from: day(r.from), to: r.to ? day(r.to) : "Present", status: r.status, rent: r.rent, billed: r.billed, received: r.received, tds: r.tdsByTenant, depositCollected: r.deposit?.collected, depositHeld: r.deposit?.held, notice: r.notice ? `${day(r.notice.activationDate)} -> ${day(r.notice.expectedVacatingDate)}` : "", endReason: r.endReason })));
  addSheet("TDS-GST", report.taxSummary || []);
  addSheet("Electricity", (report.electricity || []).map((e: Json) => ({ ...e, billingMonth: day(e.billingMonth), dueDate: day(e.dueDate), paymentDate: day(e.paymentDate) })));
  addSheet("Registration", (report.agreementExpenses || []).map((e: Json) => ({ ...e, date: day(e.date), paymentDate: day(e.paymentDate) })));
  addSheet("Dues", (report.obligations || []).map((o: Json) => ({ ...o, dueDate: day(o.dueDate) })));
  addSheet("Payments", (report.transactions || []).map((t: Json) => ({ ...t, date: day(t.date) })));
  addSheet("Maintenance", report.maintenance || []);
  addSheet("Deposits", (report.deposits || []).map((d: Json) => ({ office: d.office, side: sideLabel(d.side), required: d.required, paidOrCollected: d.paidOrCollected, shortfall: d.shortfall, refunded: d.refunded, deducted: d.deducted, adjusted: d.adjusted, outstanding: d.outstanding, expectedSettlement: day(d.expectedSettlementDate) })));
  addSheet("Fit-out", (report.fitOut || []).map((f: Json) => ({ ...f, date: day(f.date) })));
  addSheet("Deadlines", (report.deadlines || []).map((d: Json) => ({ office: d.officeName, type: titleCase(d.type), message: d.message, date: day(d.date) })));
  if (Platform.OS === "web") {
    XLSX.writeFile(workbook, fileName);
    return;
  }
  const base64 = XLSX.write(workbook, { type: "base64", bookType: "xlsx" });
  const uri = `${cacheDirectory}${fileName}`;
  await writeAsStringAsync(uri, base64, { encoding: EncodingType.Base64 });
  await Sharing.shareAsync(uri, { mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", dialogTitle: fileName, UTI: "org.openxmlformats.spreadsheetml.sheet" });
};

export const EnterpriseReportsScreen = () => {
  const [range, setRange] = useState<Period & { officeId: string }>({ period: "FY", financialYear: currentFinancialYear(), from: "", to: "", officeId: "" });
  const [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false);
  const { data, error, loading, refreshing, refresh } = useQuery(
    () => getEnterpriseReport({ ...periodParams(range), officeId: range.officeId || undefined }),
    [range.period, range.financialYear, range.from, range.to, range.officeId],
  );
  const offices = useQuery(() => listOffices());
  const officeChoices = (offices.data?.offices || []).map((o: Json) => ({ key: String(o._id), label: officeLabel(o) }));
  if (loading) return <Loading />;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;
  const report = data || {};
  const exportExcel = async () => {
    setExporting(true);
    try {
      const officeTag = range.officeId ? `-${(officeChoices.find((o: Json) => o.key === range.officeId)?.label || "office").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}` : "";
      await exportWorkbook(report, `enterprise-offices${officeTag}-${new Date().toISOString().slice(0, 10)}.xlsx`);
      setExportError("");
    } catch (e) {
      setExportError(errorMessage(e, "Could not export report"));
    } finally {
      setExporting(false);
    }
  };
  return (
    <Body onRefresh={refresh} refreshing={refreshing}>
      <Text variant="small" color="muted">
        Office performance, payments, maintenance, deposits, fit-out and lease deadlines. Filter by office and date range.
      </Text>
      <BtnRow>
        <Btn label={exporting ? "Exporting…" : "Export Excel"} icon="download-outline" disabled={exporting} onPress={exportExcel} />
      </BtnRow>
      <InlineError message={error || exportError} />
      <SelectIn label="Office" value={range.officeId} onChange={(officeId) => setRange((r) => ({ ...r, officeId }))} placeholder="All offices" options={officeChoices} />
      <PeriodPicker value={range} onChange={(v) => setRange((r) => ({ ...r, ...v }))} />
      <Note>The period applies to every figure below: billed rent and charges by their period, payments, bills and expenses by their date. Revenue less operating expenses is the operating contribution; GST, TDS, deposits and investment are shown apart and never counted as profit.</Note>
      <StatementView st={range.officeId ? report.statements?.[0] : report.portfolioStatement} />
      <Panel title={`Office-wise statement · ${(report.statements || []).length}`} icon="business-outline">
        <DataList
          rows={report.statements || []}
          rowKey={(r) => String(r.officeId)}
          empty="No Enterprise offices"
          columns={[
            { label: "", render: (r) => <View><Text variant="bodyStrong">{r.office}</Text><Text variant="tiny" color="faint">{statusLabel(r.status)}</Text></View> },
            { label: "Revenue", render: (r) => money(r.revenue?.total) },
            { label: "Rent paid", render: (r) => money(r.expenses?.rent) },
            { label: "Maint. / elec. / other", render: (r) => money((r.expenses?.maintenance || 0) + (r.expenses?.electricity || 0) + (r.expenses?.otherCharges || 0) + (r.expenses?.otherRecurring || 0)) },
            { label: "Vacancy", render: (r) => `${money(r.vacancy?.cost)} · ${r.vacancy?.days || 0} days` },
            { label: "Contribution", render: (r) => <Text variant="smallStrong" color={r.contribution < 0 ? "danger" : "text"}>{money(r.contribution)}</Text> },
            { label: "Investment + reg.", render: (r) => money((r.investment?.total || 0) + (r.registration?.total || 0)) },
            { label: "Profit / loss", render: (r) => <Text variant="smallStrong" color={r.profitLoss < 0 ? "danger" : "text"}>{money(r.profitLoss)}</Text> },
            { label: "Deposits paid / collected", render: (r) => `${money(r.deposits?.paidToLandlord)} / ${money(r.deposits?.collectedFromTenant)}` },
          ]}
        />
      </Panel>
      <Panel title={`TDS and GST by financial year · ${(report.taxSummary || []).length}`} icon="receipt-outline">
        <DataList
          rows={report.taxSummary || []}
          rowKey={(r) => `${r.office}-${r.side}-${r.financialYear}`}
          empty="No tax rows"
          columns={[
            { label: "", render: (r) => <Text variant="bodyStrong">{`${r.office} · FY ${r.financialYear}`}</Text> },
            { label: "Side", render: (r) => (r.side === "TENANT" ? "Tenant pays us" : "We pay landlord") },
            { label: "Gross", render: (r) => money(r.gross) },
            { label: "GST", render: (r) => money(r.gst) },
            { label: "TDS", render: (r) => money(r.tdsExpected) },
            { label: "Net", render: (r) => money(r.net) },
            { label: "Pending records", render: (r) => String(r.pendingRecords || "–") },
          ]}
        />
      </Panel>
      <Panel title={`Office performance · ${(report.offices || []).length}`} icon="speedometer-outline">
        <DataList
          rows={report.offices || []}
          rowKey={(o, i) => String(o.officeId || i)}
          empty="No Enterprise offices"
          columns={[
            { label: "", render: (o) => <Text variant="bodyStrong">{o.office}</Text> },
            { label: "Status", render: (o) => titleCase(o.status) },
            { label: "Tenant", render: (o) => o.tenant || "Not rented" },
            { label: "Owner rent", render: (o) => money(o.ownerRent) },
            { label: "Tenant rent", render: (o) => money(o.tenantRent) },
            { label: "Holding cost / mo", render: (o) => money(o.holdingCost) },
            { label: "Contribution (est.)", render: (o) => money(o.contribution) },
            { label: "Landlord overdue", render: (o) => money(o.payableOverdue) },
            { label: "Tenant overdue", render: (o) => money(o.receivableOverdue) },
          ]}
        />
      </Panel>
      <Panel title={`Maintenance · ${(report.maintenance || []).length}`} icon="construct-outline">
        <DataList
          rows={report.maintenance || []}
          rowKey={(m, i) => `${m.office}-${i}`}
          empty="No maintenance charges"
          columns={[
            { label: "", render: (m) => <Text variant="bodyStrong">{m.office}</Text> },
            { label: "Landlord billed", render: (m) => money(m.ownerBilled) },
            { label: "Paid", render: (m) => money(m.ownerPaid) },
            { label: "Tenant billed", render: (m) => money(m.tenantBilled) },
            { label: "Collected", render: (m) => money(m.tenantCollected) },
            { label: "Variance", render: (m) => <Text variant="small" color={m.variance < 0 ? "#a96400" : "text"}>{money(m.variance)}</Text> },
          ]}
        />
      </Panel>
      <Panel title={`Deposits · ${(report.deposits || []).length}`} icon="lock-closed-outline">
        <DataList
          rows={report.deposits || []}
          rowKey={(d, i) => `${d.office}-${d.side}-${i}`}
          empty="No deposits"
          columns={[
            { label: "", render: (d) => <Text variant="bodyStrong">{d.office}</Text> },
            { label: "Side", render: (d) => <Tag t={d.side === "OWNER" ? "warn" : "info"}>{d.side === "OWNER" ? "With landlord" : "From tenant"}</Tag> },
            { label: "Required", render: (d) => money(d.required) },
            { label: "Paid / collected", render: (d) => money(d.paidOrCollected) },
            { label: "Refunded / adjusted", render: (d) => money((d.refunded || 0) + (d.deducted || 0) + (d.adjusted || 0)) },
            { label: "Outstanding", render: (d) => money(d.outstanding) },
            { label: "Settle by", render: (d) => (d.expectedSettlementDate ? fmtDate(d.expectedSettlementDate) : "—") },
          ]}
        />
      </Panel>
      <Panel title="Fit-out budget vs actual" icon="hammer-outline">
        <DataList
          rows={report.offices || []}
          rowKey={(o, i) => `fit-${o.officeId || i}`}
          empty="No offices"
          columns={[
            { label: "", render: (o) => <Text variant="bodyStrong">{o.office}</Text> },
            { label: "Budget", render: (o) => money(o.fitOutBudget) },
            { label: "Actual", render: (o) => money(o.fitOutActual) },
            { label: "Variance", render: (o) => money((o.fitOutBudget || 0) - (o.fitOutActual || 0)) },
            { label: "Payback (est.)", render: (o) => (o.paybackMonths != null ? `${o.paybackMonths} mo` : "—") },
          ]}
        />
      </Panel>
      <Panel title={`Fit-out expenses · ${(report.fitOut || []).length}`} icon="hammer-outline">
        <DataList
          rows={report.fitOut || []}
          rowKey={(f, i) => String(f._id || i)}
          empty="No fit-out expenses in this range"
          columns={[
            { label: "", render: (f) => <Text variant="bodyStrong">{f.office}</Text> },
            { label: "Date", render: (f) => fmtDate(f.date) },
            { label: "Category", render: (f) => titleCase(f.category || "") },
            { label: "Vendor", render: (f) => f.vendor || "—" },
            { label: "Amount", render: (f) => money(f.amount) },
            { label: "Status", render: (f) => titleCase(f.status || "") },
          ]}
        />
      </Panel>
      <OccupancyHistory rows={(report.occupancy || []).map((r: Json) => ({ ...r, officeName: r.office }))} showOffice />
      <Panel title={`Deadlines · ${(report.deadlines || []).length}`} icon="calendar-outline">
        <DataList
          rows={report.deadlines || []}
          rowKey={(d, i) => `${d.officeName}-${d.type}-${i}`}
          empty="No upcoming lease deadlines"
          columns={[
            { label: "", render: (d) => <Text variant="bodyStrong">{d.officeName}</Text> },
            { label: "Type", render: (d) => titleCase(d.type) },
            { label: "Details", render: (d) => d.message },
            { label: "Date", render: (d) => fmtDate(d.date) },
          ]}
        />
      </Panel>
    </Body>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  gap: { gap: 10 },
  inline: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  endCol: { alignItems: "flex-end", gap: 2 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  building: { gap: 6 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 },
  tile: { flexBasis: "47%", flexGrow: 1, minHeight: 170, borderWidth: 1, borderRadius: radius.lg, overflow: "hidden" },
  tileBar: { height: 3 },
  tileTop: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingTop: 9 },
  alerts: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: "center", justifyContent: "center" },
  tileMid: { flex: 1, alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 8 },
  tilePill: { borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 2, maxWidth: "100%" },
  tileFoot: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth },
  tileMoney: { flex: 1, alignItems: "center", paddingVertical: 7, gap: 1 },
});
