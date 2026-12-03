import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../../navigation/types";
import { getDayStatus, getSummary, type DayState } from "../../api/dailyReports";
import { DAY_STATE_LABEL, DAY_STATE_TONE, shiftDateKey } from "../../lib/dailyReport";
import { formatTime } from "../../lib/format";
import { roleLabel } from "../../lib/roles";
import { useQuery } from "../../lib/useQuery";
import { useTheme } from "../../theme/ThemeProvider";
import { Avatar, Badge, Body, EmptyState, ErrorState, Icon, ListCard, ListRow, Loading, MiniStat, Segmented, Text } from "../../ui";

type Nav = NativeStackNavigationProp<RootStackParamList>;
const STATES: DayState[] = ["SUBMITTED", "MISSING", "PENDING", "NOT_CHECKED_IN"];

/*
 * Managers and Admins: who has filed a daily report for one day, and how
 * each person did over the last 7 or 30 days. Same endpoints as the web's
 * Daily Reports hub (status and summary).
 */
export const TeamReportsScreen = () => {
  const navigation = useNavigation<Nav>();
  const { colors } = useTheme();
  const [view, setView] = useState<"day" | "period">("day");
  const [date, setDate] = useState<string | undefined>(undefined);
  const [state, setState] = useState<DayState | "ALL">("ALL");
  const [days, setDays] = useState<"7" | "30">("7");

  const day = useQuery(() => getDayStatus(date), [date]);
  const today = day.data?.today;
  const period = useQuery(
    async () => (today ? getSummary({ from: shiftDateKey(today, -(Number(days) - 1)), to: today }) : null),
    [today, days],
  );

  const rows = useMemo(() => (day.data?.rows || []).filter((row) => state === "ALL" || row.state === state), [day.data, state]);

  if (day.loading) return <Loading />;
  if (day.error || !day.data) return <ErrorState message={day.error || "Couldn't load reports"} onRetry={day.refresh} />;
  const shown = day.data.date;
  const atToday = shown === day.data.today;

  return (
    <Body onRefresh={view === "day" ? day.refresh : period.refresh} refreshing={view === "day" ? day.refreshing : period.refreshing}>
      <Segmented
        options={[
          { key: "day", label: "By day" },
          { key: "period", label: "By person" },
        ]}
        value={view}
        onChange={setView}
      />

      {view === "day" ? (
        <>
          <View style={[styles.dateBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Pressable onPress={() => setDate(shiftDateKey(shown, -1))} accessibilityRole="button" accessibilityLabel="Previous day" hitSlop={10}>
              <Icon name="chevron-back" size={20} color={colors.primary} />
            </Pressable>
            <Pressable onPress={() => setDate(undefined)} accessibilityRole="button" accessibilityLabel="Go to today" style={styles.flex}>
              <Text variant="bodyStrong" align="center">
                {atToday ? `Today · ${shown}` : shown}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => !atToday && setDate(shiftDateKey(shown, 1))}
              disabled={atToday}
              accessibilityRole="button"
              accessibilityLabel="Next day"
              hitSlop={10}
            >
              <Icon name="chevron-forward" size={20} color={atToday ? colors.textFaint : colors.primary} />
            </Pressable>
          </View>

          <View style={styles.stats}>
            {STATES.map((key) => (
              <Pressable key={key} style={styles.flex} onPress={() => setState(state === key ? "ALL" : key)} accessibilityRole="button" accessibilityLabel={`Show ${DAY_STATE_LABEL[key]}`}>
                <MiniStat value={day.data?.counts?.[key] || 0} label={DAY_STATE_LABEL[key]} tone={DAY_STATE_TONE[key]} tinted={state === key} />
              </Pressable>
            ))}
          </View>

          {rows.length ? (
            <ListCard>
              {rows.map((row) => (
                <ListRow
                  key={row.user._id}
                  title={row.user.name}
                  subtitle={[
                    roleLabel(row.user.role),
                    row.report?.submittedAt ? `sent ${formatTime(row.report.submittedAt)}` : row.checkInAt ? `in ${formatTime(row.checkInAt)}${row.checkOutAt ? ` · out ${formatTime(row.checkOutAt)}` : ""}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  left={<Avatar name={row.user.name} size={34} />}
                  right={<Badge label={DAY_STATE_LABEL[row.state]} tone={DAY_STATE_TONE[row.state]} />}
                  chevron={Boolean(row.report)}
                  onPress={row.report ? () => navigation.navigate("DailyReportDetail", { reportId: row.report!._id, name: row.user.name }) : undefined}
                />
              ))}
            </ListCard>
          ) : (
            <EmptyState icon="people-outline" title="Nobody here" message={state === "ALL" ? "No one in your team files a daily report." : `No one is "${DAY_STATE_LABEL[state as DayState]}" on this day.`} />
          )}
        </>
      ) : (
        <>
          <Segmented
            options={[
              { key: "7", label: "Last 7 days" },
              { key: "30", label: "Last 30 days" },
            ]}
            value={days}
            onChange={setDays}
          />
          {period.loading ? (
            <Loading />
          ) : period.error ? (
            <ErrorState message={period.error} onRetry={period.refresh} />
          ) : (
            <ListCard>
              {(period.data?.employees || [])
                .filter((row) => row.user)
                .map((row) => {
                  const achieved = Object.values(row.achievement || {}).filter((v): v is number => typeof v === "number");
                  const avg = achieved.length ? Math.round(achieved.reduce((a, b) => a + b, 0) / achieved.length) : null;
                  return (
                    <ListRow
                      key={row.user!._id}
                      title={row.user!.name}
                      subtitle={`${row.daysSubmitted} filed${row.missingDates.length ? ` · ${row.missingDates.length} missed` : ""}${avg !== null ? ` · ${avg}% of target` : ""}`}
                      left={<Avatar name={row.user!.name} size={34} />}
                      right={row.missingDates.length ? <Badge label={`${row.missingDates.length} missed`} tone="danger" /> : <Badge label="On track" tone="success" />}
                    />
                  );
                })}
            </ListCard>
          )}
        </>
      )}
    </Body>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dateBar: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  stats: { flexDirection: "row", gap: 6 },
});
