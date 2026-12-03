import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { getMyToday } from "../api/dailyReports";
import { useQuery } from "../lib/useQuery";
import { useTheme } from "../theme/ThemeProvider";
import { Icon, Text } from "../ui";

/*
 * Home's daily report line (web: HomeStatusStrip). Shows only for roles that
 * file a report and only until today's is sent; a failed load shows nothing.
 */
export const DailyReportNudge = () => {
  const navigation = useNavigation();
  const { colors } = useTheme();
  const { data } = useQuery(() => getMyToday().catch(() => null));
  if (!data?.required || data.submitted) return null;
  return (
    <Pressable
      onPress={() => navigation.navigate("DailyReport")}
      accessibilityRole="button"
      accessibilityLabel="Today's daily report is not submitted. Open it."
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? colors.warningSoft : colors.surface, borderColor: colors.border }]}
    >
      <View style={[styles.icon, { backgroundColor: colors.warningSoft }]}>
        <Icon name="document-text" size={18} color={colors.warning} />
      </View>
      <View style={styles.flex}>
        <Text variant="small" color="muted">
          Daily report
        </Text>
        <Text variant="bodyStrong" color={colors.warning}>
          Not submitted yet
        </Text>
      </View>
      <Icon name="chevron-forward" size={16} color={colors.textFaint} />
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12 },
  icon: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1 },
});
