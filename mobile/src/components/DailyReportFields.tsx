import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { DailyReportForm, DailyReportIssue } from "../api/dailyReports";
import { cleanCount, ISSUE_CATEGORY_OPTIONS, ISSUE_PRIORITY_OPTIONS, ISSUE_STATUS_OPTIONS, newIssue, type ReportValue } from "../lib/dailyReport";
import { useTheme } from "../theme/ThemeProvider";
import { Button, Field, Icon, Select, Text } from "../ui";

/*
 * The fields of one daily report form: counts, optional notes and, for
 * coworking forms, the issues handled. The same component files today's
 * report and a manager's correction, as on the web (DailyReportForm.jsx).
 */
export const DailyReportFields = ({
  form,
  value,
  onChange,
  errorField,
  disabled,
  targets = {},
}: {
  form: DailyReportForm;
  value: ReportValue;
  onChange: (next: ReportValue) => void;
  errorField?: string | null;
  disabled?: boolean;
  targets?: Record<string, number>;
}) => {
  const { colors } = useTheme();
  const counts = form.fields.filter((f) => f.kind === "count");
  const texts = form.fields.filter((f) => f.kind === "text");
  const setIssue = (index: number, patch: Partial<DailyReportIssue>) =>
    onChange({ ...value, issues: value.issues.map((issue, n) => (n === index ? { ...issue, ...patch } : issue)) });

  return (
    <View style={styles.wrap}>
      <View style={styles.grid}>
        {counts.map((f) => (
          <View key={f.key} style={styles.cell}>
            <Field
              label={f.label}
              value={value.counts[f.key] ?? ""}
              onChangeText={(text) => onChange({ ...value, counts: { ...value.counts, [f.key]: cleanCount(text) } })}
              keyboardType="number-pad"
              placeholder="0"
              editable={!disabled}
              error={errorField === f.key ? " " : undefined}
              hint={[targets[f.key] !== undefined ? `Target ${targets[f.key]}/day` : "", f.help || ""].filter(Boolean).join(" · ") || undefined}
            />
          </View>
        ))}
      </View>

      {texts.map((f) => (
        <Field
          key={f.key}
          label={`${f.label} (optional)`}
          value={value.notes[f.key] ?? ""}
          onChangeText={(text) => onChange({ ...value, notes: { ...value.notes, [f.key]: text } })}
          placeholder={f.help}
          multiline
          maxLength={1000}
          editable={!disabled}
        />
      ))}

      {form.hasIssues ? (
        <View style={[styles.issues, { borderColor: errorField === "issues" ? colors.danger : colors.border, backgroundColor: colors.surface }]}>
          <Text variant="bodyStrong">Issues handled today</Text>
          <Text variant="small" color="muted">
            Wi-Fi, AC, electricity, plumbing, cleaning complaints, pantry, member requests…
          </Text>
          {value.issues.length === 0 ? (
            <Text variant="small" color="muted" style={styles.none}>
              No issues added. That's fine if there were none.
            </Text>
          ) : null}
          {value.issues.map((issue, index) => (
            <View key={index} style={[styles.issue, { backgroundColor: colors.surfaceAlt }]}>
              <View style={styles.issueHead}>
                <Text variant="smallStrong" color="muted">
                  Issue {index + 1}
                </Text>
                {!disabled ? (
                  <Pressable
                    onPress={() => onChange({ ...value, issues: value.issues.filter((_, n) => n !== index) })}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove issue ${index + 1}`}
                    hitSlop={10}
                  >
                    <Icon name="trash-outline" size={17} color={colors.danger} />
                  </Pressable>
                ) : null}
              </View>
              <Select label="Category" options={ISSUE_CATEGORY_OPTIONS} value={issue.category} onChange={(category) => setIssue(index, { category })} disabled={disabled} />
              <Field label="What happened" value={issue.description} onChangeText={(description) => setIssue(index, { description })} editable={!disabled} />
              <Field label="Location" value={issue.location || ""} onChangeText={(location) => setIssue(index, { location })} placeholder="e.g. Cabin 12" editable={!disabled} />
              <Field label="Action taken" value={issue.actionTaken || ""} onChangeText={(actionTaken) => setIssue(index, { actionTaken })} editable={!disabled} />
              <View style={styles.row}>
                <View style={styles.flex}>
                  <Select label="Status" options={[...ISSUE_STATUS_OPTIONS]} value={issue.status} onChange={(status) => setIssue(index, { status })} disabled={disabled} />
                </View>
                <View style={styles.flex}>
                  <Select label="Priority" options={[...ISSUE_PRIORITY_OPTIONS]} value={issue.priority} onChange={(priority) => setIssue(index, { priority })} disabled={disabled} />
                </View>
              </View>
            </View>
          ))}
          {!disabled ? (
            <Button label="Add issue" icon="add" variant="soft" size="sm" onPress={() => onChange({ ...value, issues: [...value.issues, newIssue()] })} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  cell: { flexBasis: "46%", flexGrow: 1 },
  issues: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 10 },
  none: { marginVertical: 4 },
  issue: { borderRadius: 12, padding: 12, gap: 10 },
  issueHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  row: { flexDirection: "row", gap: 10 },
  flex: { flex: 1 },
});
