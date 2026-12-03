import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { canOpenPage } from "../../api/access";
import { listEnterpriseReminders, type Json } from "../../api/enterprise";
import { useAuth } from "../../auth/AuthProvider";
import { isManagement } from "../../lib/roles";
import { useQuery } from "../../lib/useQuery";
import { useTheme } from "../../theme/ThemeProvider";
import { radius } from "../../theme/tokens";
import { Icon, Text } from "../../ui";

/*
 * Open Enterprise Offices reminders (lease expiry, notice, escalation, money
 * due / overdue) with the other alerts, as the web's EnterpriseReminderBanner.
 */
export const EnterpriseReminderBanner = () => {
  const navigation = useNavigation();
  const { colors } = useTheme();
  const { user, access } = useAuth();
  const allowed = canOpenPage(user, access, "enterprise") && isManagement(user?.role);
  const { data } = useQuery(async () => (allowed ? (await listEnterpriseReminders().catch(() => null))?.reminders || [] : []), [allowed]);
  const rows: Json[] = data || [];
  if (!allowed || !rows.length) return null;
  const high = rows.filter((r) => r.severity === "high").length;
  return (
    <View style={[styles.box, { backgroundColor: colors.warningSoft, borderColor: colors.border }]}>
      <Pressable onPress={() => navigation.navigate("EnterpriseDashboard")} accessibilityRole="button" style={styles.head}>
        <Icon name="notifications" size={18} color={colors.warning} />
        <Text variant="bodyStrong" style={styles.flex}>
          Enterprise Leasing · {rows.length} open reminder{rows.length === 1 ? "" : "s"}
          {high ? ` (${high} urgent)` : ""}
        </Text>
        <Text variant="smallStrong" color="primary">
          Open
        </Text>
      </Pressable>
      {rows.slice(0, 4).map((r) => (
        <Pressable key={r._id} onPress={() => navigation.navigate("EnterpriseOffice", { officeId: String(r.officeId) })} accessibilityRole="link">
          <Text variant="small">
            <Text variant="smallStrong">{r.officeName}</Text>: {r.message}
            {r.dueDate ? ` · ${new Date(r.dueDate).toLocaleDateString("en-IN")}` : ""}
          </Text>
        </Pressable>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: radius.lg, padding: 12, gap: 6 },
  head: { flexDirection: "row", alignItems: "center", gap: 8 },
  flex: { flex: 1 },
});
