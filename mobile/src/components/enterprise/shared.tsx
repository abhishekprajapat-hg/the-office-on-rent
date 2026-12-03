import React from "react";
import { View } from "react-native";
import type { Json } from "../../api/enterprise";
import { fmtDate, money, OCC_LABEL, OCC_TONE, titleCase } from "../../lib/enterprise";
import { useTheme } from "../../theme/ThemeProvider";
import { Text } from "../../ui";
import { DataList, Note, OfficeLink, Panel, Row, Tag } from "./kit";

/* Every tenant period of an office, newest first (12.2), as the web's OccupancyHistory. */
export const OccupancyHistory = ({ rows = [], showOffice = false }: { rows?: Json[]; showOffice?: boolean }) => (
  <Panel title={`Occupancy history · ${rows.length}`} icon="time-outline">
    <DataList
      rows={rows}
      rowKey={(r) => String(r.agreementId)}
      empty="No tenant yet"
      columns={[
        { label: "", render: (r) => <Text variant="bodyStrong">{r.tenantName}</Text> },
        ...(showOffice ? [{ label: "Office", render: (r: Json) => <OfficeLink id={r.officeId} label={r.officeName} /> }] : []),
        { label: "Agreement", render: (r) => [r.agreementCode, r.contacts?.[0] && `${r.contacts[0].name}${r.contacts[0].phone ? ` · ${r.contacts[0].phone}` : ""}`].filter(Boolean).join(" · ") },
        { label: "Period", render: (r) => `${fmtDate(r.from)} – ${r.to ? fmtDate(r.to) : "Present"}${!r.to && r.expectedEnd ? ` (ends ${fmtDate(r.expectedEnd)})` : ""}` },
        { label: "Status", render: (r) => <Tag t={OCC_TONE[r.status] || "mute"}>{OCC_LABEL[r.status] || titleCase(r.status)}</Tag> },
        { label: "Rent / month", render: (r) => money(r.rent) },
        { label: "Billed / received", render: (r) => `${money(r.billed)} / ${money(r.received)}${r.tdsByTenant ? ` + TDS ${money(r.tdsByTenant)}` : ""}` },
        { label: "Deposit", render: (r) => `${money(r.deposit?.collected)} · held ${money(r.deposit?.held)}` },
        { label: "Notice / exit", render: (r) => [r.notice ? `Notice ${fmtDate(r.notice.activationDate)} → ${fmtDate(r.notice.expectedVacatingDate)}` : "", r.endReason || ""].filter(Boolean).join(" · ") || "–" },
        { label: "Docs", render: (r) => String(r.documents ?? 0) },
      ]}
    />
    <Note>Each tenant keeps their own record: agreements, documents, rent, deposits, TDS / GST and notice. Nothing is overwritten when a tenant changes.</Note>
  </Panel>
);

/* One money line of a statement. */
const L = ({ label, value, strong, negative }: { label: string; value: unknown; strong?: boolean; negative?: boolean }) => {
  const { colors } = useTheme();
  return (
    <Row label={label}>
      <Text variant={strong ? "smallStrong" : "small"} color={negative && Number(value) < 0 ? colors.danger : colors.text} align="right">
        {money(value)}
      </Text>
    </Row>
  );
};

/*
 * Office-wise financial statement (10.4): revenue and operating expenses make
 * contribution; taxes, deposits and investment are on their own lines.
 */
export const StatementView = ({ st }: { st?: Json | null }) => {
  if (!st) return null;
  return (
    <View style={{ gap: 12 }}>
      <Panel title="Operating" icon="bar-chart-outline">
        <View>
          <L label="Rent from tenants" value={st.revenue?.rent} />
          <L label="Maintenance from tenants" value={st.revenue?.maintenance} />
          <L label="Other charges to tenants" value={st.revenue?.other} />
          <L label="Revenue" value={st.revenue?.total} strong />
          <L label="Rent to landlords" value={st.expenses?.rent} />
          <L label="Building maintenance" value={st.expenses?.maintenance} />
          <L label="Electricity bills" value={st.expenses?.electricity} />
          <L label="Other landlord charges" value={st.expenses?.otherCharges} />
          <L label="Other recurring (estimate)" value={st.expenses?.otherRecurring} />
          <L label="Operating expenses" value={st.expenses?.total} strong />
          <L label="Operating contribution" value={st.contribution} strong negative />
        </View>
        <Note>{`Of which vacancy cost: ${money(st.vacancy?.cost)} over ${st.vacancy?.days || 0} vacant day(s)`}</Note>
      </Panel>
      <Panel title="Investment and profit / loss" icon="hammer-outline">
        <View>
          <L label="Fit-out" value={st.investment?.fitOut} />
          <L label="Electricity connection" value={st.investment?.electricityConnection} />
          <L label="Total investment" value={st.investment?.total} strong />
          <L label="Registration - landlord agreement" value={st.registration?.owner} />
          <L label="Registration - tenant agreement" value={st.registration?.tenant} />
          <L label="Registration & stamp duty" value={st.registration?.total} strong />
          <L label="Profit / loss (contribution − registration − investment)" value={st.profitLoss} strong negative />
        </View>
      </Panel>
      <Panel title="Cash, tax and deposits" icon="wallet-outline">
        <View>
          <L label="Cash received" value={st.cash?.received} />
          <L label="Cash paid to landlords" value={st.cash?.paid} />
          <L label="Electricity paid" value={st.cash?.electricityPaid} />
          <L label="GST collected (tenants)" value={st.tax?.gstCollected} />
          <L label="GST paid (landlords)" value={st.tax?.gstPaid} />
          <L label="TDS deducted by tenants" value={st.tax?.tdsByTenantsExpected} />
          <L label="TDS we deduct from landlords" value={st.tax?.tdsWeDeductExpected} />
          <L label="Deposits paid to landlords" value={st.deposits?.paidToLandlord} />
          <L label="Deposits collected from tenants" value={st.deposits?.collectedFromTenant} />
        </View>
        <Note>Taxes and deposits are not revenue or profit.</Note>
      </Panel>
    </View>
  );
};
