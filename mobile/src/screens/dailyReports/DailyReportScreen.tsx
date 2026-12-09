import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { errorMessage } from "../../api/client";
import { getMyToday, getSummary, submitReport, amendReport } from "../../api/dailyReports";
import { DailyReportFields } from "../../components/DailyReportFields";
import { emptyFormValue, findFormProblem, labelForField, shiftDateKey, toPayload, valueFromReport, type ReportValue } from "../../lib/dailyReport";
import { formatTime } from "../../lib/format";
import { useQuery } from "../../lib/useQuery";
import { useNavigation } from "@react-navigation/native";
import { useUser } from "../../auth/AuthProvider";
import { isManagement } from "../../lib/roles";
import { useTheme } from "../../theme/ThemeProvider";
import { Badge, Body, Button, Card, EmptyState, ErrorState, InlineError, ListCard, ListRow, Loading, SectionTitle, Text } from "../../ui";

/*
 * Today's daily report and my last 30 days, as the web's Daily Reports page
 * shows a non-manager. Today's report can be corrected until the day ends;
 * earlier days only by a manager.
 */
export const DailyReportScreen = () => {
  const { colors } = useTheme();
  const navigation = useNavigation();
  // The web's Daily Reports page also shows a manager the team's reports.
  const manager = isManagement(useUser().role);
  const teamLink = manager ? <Button label="Team reports" icon="people-outline" variant="secondary" onPress={() => navigation.navigate("TeamReports")} /> : null;
  const { data, error, loading, refreshing, refresh, reload } = useQuery(async () => {
    const today = await getMyToday();
    const history = today.required
      ? await getSummary({ from: shiftDateKey(today.reportDate, -29), to: today.reportDate }).catch(() => null)
      : null;
    return { today, mine: history?.employees?.[0] || null };
  });
  const [value, setValue] = useState<ReportValue>(emptyFormValue(null));
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ field: string; message: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const today = data?.today;
  const form = today?.form || null;

  useEffect(() => {
    if (form) setValue(valueFromReport(form, today?.report));
  }, [form, today?.report]);

  if (loading) return <Loading />;
  if (error || !today) return <ErrorState message={error || "Couldn't load your report"} onRetry={refresh} />;
  if (!today.required || !form) {
    return (
      <Body onRefresh={refresh} refreshing={refreshing}>
        {teamLink}
        <EmptyState icon="document-text-outline" title="No daily report for your role" message="Your role doesn't file a daily report. Your manager can change this from the web app." />
      </Body>
    );
  }

  const locked = today.submitted && !editing;

  const save = async () => {
    const found = findFormProblem(form, value);
    setProblem(found);
    setSaved(null);
    if (found) return;
    setSaving(true);
    try {
      if (today.report) await amendReport(today.report._id, toPayload(value));
      else await submitReport(toPayload(value));
      setEditing(false);
      setSaved(today.report ? "Report updated" : "Daily report submitted");
      reload();
    } catch (err) {
      const field = (err as { response?: { data?: { field?: string } } })?.response?.data?.field || "";
      setProblem({ field, message: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  const mine = data?.mine;
  const missing = mine?.missingDates || [];
  const days = [...(mine?.days || [])].reverse();
  const countFields = form.fields.filter((f) => f.kind === "count").slice(0, 3);

  return (
    <Body onRefresh={refresh} refreshing={refreshing}>
      {teamLink}
      {/* Change request 4: Daily Reports is what you did today; Reports is management's results. */}
      <Text variant="small" color="muted">Your activity today: calls, follow-ups, meetings, site visits, deals and cabins closed.</Text>
      <Card>
        <View style={styles.head}>
          <View style={styles.flex}>
            <Text variant="heading">{form.label}</Text>
            <Text variant="small" color="muted">
              Report for {today.reportDate}
            </Text>
          </View>
          <Badge label={today.submitted ? "Submitted" : "Not submitted"} tone={today.submitted ? "success" : "warning"} />
        </View>
        {today.report?.submittedAt ? (
          <Text variant="small" color="muted" style={styles.sent}>
            Sent at {formatTime(today.report.submittedAt)}
            {today.report.amendments?.length ? ` · edited ${today.report.amendments.length}×` : ""}
          </Text>
        ) : null}
      </Card>

      {saved ? (
        <View style={[styles.saved, { backgroundColor: colors.successSoft }]}>
          <Text variant="smallStrong" color={colors.success}>
            {saved}
          </Text>
        </View>
      ) : null}

      <DailyReportFields form={form} value={value} onChange={setValue} errorField={problem?.field} disabled={locked || saving} targets={today.targets} />
      <InlineError message={problem?.message} />

      {locked ? (
        <Button label="Edit today's report" icon="create-outline" variant="secondary" onPress={() => setEditing(true)} />
      ) : (
        <View style={styles.actions}>
          {editing ? (
            <Button
              label="Cancel"
              variant="secondary"
              style={styles.flex}
              onPress={() => {
                setEditing(false);
                setProblem(null);
                setValue(valueFromReport(form, today.report));
              }}
            />
          ) : null}
          <Button label={today.report ? "Save changes" : "Submit report"} style={styles.flex} loading={saving} onPress={save} />
        </View>
      )}

      {mine ? (
        <>
          <SectionTitle title="Last 30 days" />
          <Text variant="small" color="muted">
            {mine.daysSubmitted} submitted{missing.length ? ` · ${missing.length} worked day${missing.length === 1 ? "" : "s"} without a report` : ""}
          </Text>
          {missing.length ? (
            <View style={[styles.saved, { backgroundColor: colors.dangerSoft }]}>
              <Text variant="small" color={colors.danger}>
                No report on {missing.slice(-6).join(", ")}
                {missing.length > 6 ? ` and ${missing.length - 6} more` : ""}. Ask your manager if one needs adding.
              </Text>
            </View>
          ) : null}
          {days.length ? (
            <ListCard>
              {days.map((day) => (
                <ListRow
                  key={day._id}
                  title={day.reportDate}
                  subtitle={countFields.map((f) => `${labelForField(form, f.key)} ${day.counts?.[f.key] ?? 0}`).join(" · ")}
                  right={day.amended ? <Badge label="Edited" tone="neutral" /> : undefined}
                />
              ))}
            </ListCard>
          ) : null}
        </>
      ) : null}
    </Body>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  sent: { marginTop: 6 },
  saved: { borderRadius: 12, padding: 12 },
  actions: { flexDirection: "row", gap: 10 },
});
