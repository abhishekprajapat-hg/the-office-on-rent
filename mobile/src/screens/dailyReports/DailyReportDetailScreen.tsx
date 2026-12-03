import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRoute, type RouteProp } from "@react-navigation/native";
import type { RootStackParamList } from "../../navigation/types";
import { errorMessage } from "../../api/client";
import { amendReport, getForms, getReport } from "../../api/dailyReports";
import { DailyReportFields } from "../../components/DailyReportFields";
import { emptyFormValue, findFormProblem, toPayload, valueFromReport, type ReportValue } from "../../lib/dailyReport";
import { formatWhen } from "../../lib/format";
import { useQuery } from "../../lib/useQuery";
import { Badge, Body, Button, Card, ErrorState, Field, InlineError, Loading, SectionTitle, Text } from "../../ui";

/*
 * One person's report for a day. A Manager (own team) or Admin can correct
 * it; the server keeps the old values and asks for a reason.
 */
export const DailyReportDetailScreen = () => {
  const { params } = useRoute<RouteProp<RootStackParamList, "DailyReportDetail">>();
  const { data, error, loading, refresh, reload } = useQuery(async () => {
    const [report, forms] = await Promise.all([getReport(params.reportId), getForms()]);
    return { report, form: forms.forms.find((f) => f.key === report.formKey) || null };
  }, [params.reportId]);
  const [value, setValue] = useState<ReportValue>(emptyFormValue(null));
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ field: string; message: string } | null>(null);

  useEffect(() => {
    if (data?.form) setValue(valueFromReport(data.form, data.report));
  }, [data]);

  if (loading) return <Loading />;
  if (error || !data) return <ErrorState message={error || "Couldn't load this report"} onRetry={refresh} />;
  const { report, form } = data;
  if (!form) return <ErrorState message="This report uses a form that no longer exists." />;

  const save = async () => {
    const found = findFormProblem(form, value) || (!reason.trim() ? { field: "reason", message: "Add a reason for the correction" } : null);
    setProblem(found);
    if (found) return;
    setSaving(true);
    try {
      await amendReport(report._id, { ...toPayload(value), reason: reason.trim() });
      setEditing(false);
      setReason("");
      reload();
    } catch (err) {
      const field = (err as { response?: { data?: { field?: string } } })?.response?.data?.field || "";
      setProblem({ field, message: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Body>
      <Card>
        <View style={styles.head}>
          <View style={styles.flex}>
            <Text variant="heading">{params.name || "Report"}</Text>
            <Text variant="small" color="muted">
              {form.label} · {report.reportDate}
            </Text>
          </View>
          {report.amendments?.length ? <Badge label={`Edited ${report.amendments.length}×`} tone="neutral" /> : null}
        </View>
      </Card>

      <DailyReportFields form={form} value={value} onChange={setValue} errorField={problem?.field} disabled={!editing || saving} />

      {editing ? (
        <>
          <Field label="Reason for the correction" value={reason} onChangeText={setReason} error={problem?.field === "reason" ? " " : undefined} multiline maxLength={500} />
          <InlineError message={problem?.message} />
          <View style={styles.actions}>
            <Button
              label="Cancel"
              variant="secondary"
              style={styles.flex}
              onPress={() => {
                setEditing(false);
                setProblem(null);
                setValue(valueFromReport(form, report));
              }}
            />
            <Button label="Save correction" style={styles.flex} loading={saving} onPress={save} />
          </View>
        </>
      ) : (
        <Button label="Correct this report" icon="create-outline" variant="secondary" onPress={() => setEditing(true)} />
      )}

      {report.amendments?.length ? (
        <>
          <SectionTitle title="Corrections" />
          {report.amendments.map((a, i) => (
            <Text key={i} variant="small" color="muted">
              {formatWhen(a.at)} · {a.byName || "Someone"}
              {a.reason ? ` — ${a.reason}` : ""}
            </Text>
          ))}
        </>
      ) : null}
    </Body>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  actions: { flexDirection: "row", gap: 10 },
});
