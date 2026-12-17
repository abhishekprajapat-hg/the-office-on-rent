import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { errorMessage } from "../../api/client";
import { getAttendancePolicy, updateAttendancePolicy } from "../../api/admin";
import { DateTimeField } from "../../components/DateTimeField";
import { useQuery } from "../../lib/useQuery";
import { useTheme } from "../../theme/ThemeProvider";
import { Body, Button, Card, ErrorState, Field, Icon, InlineError, ListCard, Loading, Text, Toggle } from "../../ui";

type Holiday = { date: string; name: string };

const pad = (n: number) => String(n).padStart(2, "0");
const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const minutesToDate = (minutes: number) => {
  const d = new Date();
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d;
};

/*
 * Late check-in time, half-day cutoff and company holidays (requirements
 * 16 Oct 2026, 4.2/4.4), the web's WorkCalendarPanel. Saved on the attendance policy.
 */
export const WorkCalendarScreen = () => {
  const { colors } = useTheme();
  const { data, error, loading, refresh } = useQuery(() => getAttendancePolicy());
  const [lateCutoff, setLateCutoff] = useState<Date | null>(minutesToDate(630));
  const [cutoffOn, setCutoffOn] = useState(true);
  const [cutoff, setCutoff] = useState<Date | null>(minutesToDate(840));
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [draftDate, setDraftDate] = useState<Date | null>(null);
  const [draftName, setDraftName] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    const policy = data;
    const minutes = policy.halfDayCheckInCutoffMinutes;
    setLateCutoff(minutesToDate(typeof policy.lateCheckInCutoffMinutes === "number" ? policy.lateCheckInCutoffMinutes : 630));
    setCutoffOn(minutes !== null);
    setCutoff(minutesToDate(minutes ?? 840));
    setHolidays((policy.holidays || []).map((h) => ({ date: h.date, name: h.name || "Holiday" })));
  }, [data]);

  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={refresh} />;

  const add = () => {
    if (!draftDate) return;
    const date = dateKey(draftDate);
    setHolidays((list) => [...list.filter((h) => h.date !== date), { date, name: draftName.trim() || "Holiday" }].sort((a, b) => a.date.localeCompare(b.date)));
    setDraftDate(null);
    setDraftName("");
  };

  const save = async () => {
    setMessage(null);
    setProblem(null);
    if (!lateCutoff) {
      setProblem("Set the late check-in time.");
      return;
    }
    const lateMinutes = lateCutoff.getHours() * 60 + lateCutoff.getMinutes();
    const halfDayMinutes = cutoffOn && cutoff ? cutoff.getHours() * 60 + cutoff.getMinutes() : null;
    if (halfDayMinutes !== null && lateMinutes >= halfDayMinutes) {
      setProblem("Late check-in time must be earlier than the half-day cutoff.");
      return;
    }
    setSaving(true);
    try {
      // Send the whole policy back so saving here never resets the shift,
      // geofence or other settings to their defaults.
      await updateAttendancePolicy({
        ...(data || {}),
        lateCheckInCutoffMinutes: lateMinutes,
        halfDayCheckInCutoffMinutes: halfDayMinutes,
        holidays,
      });
      refresh();
      setMessage("Saved");
    } catch (err) {
      setProblem(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Body>
      <Card>
        <Text variant="heading">Late check-in</Text>
        <Text variant="small" color="muted" style={styles.help}>
          Anyone who checks in after this time is marked late. Checking in at exactly this time is on time.
        </Text>
        <DateTimeField label="Late after" mode="time" value={lateCutoff} onChange={setLateCutoff} icon="alarm-outline" />
      </Card>

      <Card>
        <Text variant="heading">Half-day cutoff</Text>
        <Text variant="small" color="muted" style={styles.help}>
          Checking in at or after this time makes the day a half day - and only a half day, never also a late check-in.
        </Text>
        <Toggle value={cutoffOn} onChange={setCutoffOn} label="Use a half-day cutoff" />
        {cutoffOn ? <DateTimeField label="Cutoff time" mode="time" value={cutoff} onChange={setCutoff} icon="time-outline" /> : null}
      </Card>

      <Card>
        <Text variant="heading">Company holidays</Text>
        <Text variant="small" color="muted" style={styles.help}>
          Paid days off for everyone: never counted as absent.
        </Text>
        <DateTimeField label="Date" mode="date" value={draftDate} onChange={setDraftDate} />
        <Field label="Name" value={draftName} onChangeText={setDraftName} placeholder="e.g. Diwali" maxLength={80} />
        <Button label="Add holiday" icon="add" variant="soft" size="sm" disabled={!draftDate} onPress={add} />
      </Card>

      {holidays.length ? (
        <ListCard>
          {holidays.map((h) => (
            <View key={h.date} style={styles.row}>
              <Text variant="mono">{h.date}</Text>
              <Text variant="body" style={styles.flex} numberOfLines={1}>
                {h.name}
              </Text>
              <Pressable onPress={() => setHolidays((list) => list.filter((x) => x.date !== h.date))} accessibilityRole="button" accessibilityLabel={`Remove ${h.name}`} hitSlop={10}>
                <Icon name="trash-outline" size={17} color={colors.danger} />
              </Pressable>
            </View>
          ))}
        </ListCard>
      ) : (
        <Text variant="small" color="faint">
          No holidays added.
        </Text>
      )}

      <InlineError message={problem} />
      {message ? (
        <Text variant="smallStrong" color={colors.success} align="center">
          {message}
        </Text>
      ) : null}
      <Button label="Save" icon="save-outline" loading={saving} onPress={save} />
    </Body>
  );
};

const styles = StyleSheet.create({
  help: { marginTop: 4, marginBottom: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  flex: { flex: 1 },
});
