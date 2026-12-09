import React, { useEffect, useState } from "react";
import { LayoutAnimation, Pressable, StyleSheet, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useNavigation } from "@react-navigation/native";
import { useAuth, useUser } from "../../auth/AuthProvider";
import { canOpenPage, canDoPageAction } from "../../api/access";
import { canMarkAttendance, isManagement, roleLabel } from "../../lib/roles";
import { initials } from "../../lib/format";
import { useTheme } from "../../theme/ThemeProvider";
import { glassShadow, radius } from "../../theme/tokens";
import { Avatar, CountBubble, Icon, Screen, Text, type IconName } from "../../ui";

type Item = { icon: IconName; label: string; onPress: () => void; badge?: number };
type Group = { key: string; label: string; items: Item[] };

const OPEN_KEY = "more_open_groups";

/*
 * More is the web's sidebar: the same groups and pages in the same order
 * (workbenchNavigation SIDEBAR_GROUPS), each group a dropdown. Pages the web
 * keeps inside another page (Leave, Team reports, Revenue, Roles…) are
 * opened from inside that page here too. Which groups are open is remembered.
 */
export const MoreScreen = () => {
  const user = useUser();
  const { access, refreshAccess } = useAuth();
  const navigation = useNavigation();
  const { colors, reduceMotion } = useTheme();
  const [open, setOpen] = useState<string[]>(["WORK", "SALES", "PERFORMANCE"]);

  useEffect(() => {
    AsyncStorage.getItem(OPEN_KEY)
      .then((stored) => {
        const parsed = stored ? JSON.parse(stored) : null;
        if (Array.isArray(parsed)) setOpen(parsed.filter((key) => typeof key === "string"));
      })
      .catch(() => {});
  }, []);

  const toggle = (key: string) => {
    if (!reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.create(220, "easeInEaseOut", "opacity"));
    setOpen((list) => {
      const next = list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
      AsyncStorage.setItem(OPEN_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const role = user.role;
  const allowed = (page: string) => canOpenPage(user, access, page);
  const can = (page: string, action: string) => canDoPageAction(user, access, page, action);
  const goTab = (screen: "Leads" | "Tasks" | "Attendance") => navigation.navigate("Tabs", { screen });
  const go = (screen: string) => () => (navigation as unknown as { navigate: (name: string) => void }).navigate(screen);

  const pick = (items: (Item | null | false)[]) => items.filter(Boolean) as Item[];
  const management = isManagement(role);
  const partner = role === "CHANNEL_PARTNER";
  /*
   * Same headings and order as the web sidebar (workbenchNavigation SIDEBAR_GROUPS,
   * navigation change request 9 Dec 2026, Work moved first): Work, Sales, Performance, All
   * Databases, Finance, then Enterprise Offices, Coworking and Admin. Home is the
   * first tab. Each page appears once; the general Database joins All Databases
   * when that module reaches the app.
   */
  const groups: Group[] = [
    {
      key: "WORK",
      label: "Work",
      items: pick([
        allowed("tasks") && !partner && { icon: "checkbox-outline", label: "Tasks", onPress: () => goTab("Tasks") },
        allowed("calendar") && { icon: "calendar-outline", label: "Calendar", onPress: go("Schedule") },
        allowed("attendance") && { icon: "finger-print-outline", label: "Attendance", onPress: canMarkAttendance(role) ? () => goTab("Attendance") : go("TeamAttendance") },
        allowed("salary") && { icon: "wallet-outline", label: "Salary", onPress: role === "ADMIN" ? go("TeamSalary") : go("Salary") },
      ]),
    },
    {
      key: "SALES",
      label: "Sales",
      items: pick([
        management && allowed("leads") && { icon: "people-outline", label: "Pipeline", onPress: () => goTab("Leads") },
        !management && (allowed("my_leads") || allowed("leads")) && { icon: "briefcase-outline", label: "My Leads", onPress: () => goTab("Leads") },
        allowed("inventory") && { icon: "business-outline", label: "Inventory", onPress: go("Inventory") },
        allowed("projects") && { icon: "layers-outline", label: "Projects", onPress: go("Projects") },
        allowed("field_ops") && (management || role === "FIELD_EXECUTIVE") && { icon: "map-outline", label: "Field Ops", onPress: go("FieldOps") },
      ]),
    },
    {
      key: "PERFORMANCE",
      label: "Performance",
      items: pick([
        // Own score; admins have none and read the team's in Reports.
        allowed("performance") && role !== "ADMIN" && { icon: "speedometer-outline", label: "My Performance", onPress: go("Performance") },
        allowed("reports") && management && { icon: "stats-chart-outline", label: "Reports", onPress: go("Reports") },
        !partner && { icon: "document-text-outline", label: "Daily Reports", onPress: go("DailyReport") },
        allowed("leaderboard") && { icon: "trophy-outline", label: "Leaderboard", onPress: go("Leaderboard") },
        allowed("targets") && { icon: "flag-outline", label: "Targets", onPress: go("Targets") },
      ]),
    },
    {
      key: "DATABASES",
      label: "All Databases",
      items: pick([
        allowed("inventory") && !partner && { icon: "book-outline", label: "Owner Database", onPress: () => navigation.navigate("Contacts", { kind: "OWNER" }) },
        allowed("inventory") && !partner && { icon: "people-circle-outline", label: "Broker Database", onPress: () => navigation.navigate("Contacts", { kind: "BROKER" }) },
      ]),
    },
    {
      key: "FINANCE",
      label: "Finance",
      items: pick([
        allowed("finance") && { icon: "pie-chart-outline", label: "Finance", onPress: go("Finance") },
      ]),
    },
    {
      key: "ENTERPRISE",
      label: "Enterprise Offices",
      items: pick([
        ...(allowed("enterprise") && management
          ? ([
              { icon: "pie-chart-outline", label: "Dashboard", onPress: go("EnterpriseDashboard") },
              { icon: "business-outline", label: "Offices", onPress: go("EnterpriseOffices") },
              { icon: "people-outline", label: "Tenants", onPress: go("EnterpriseTenants") },
              { icon: "key-outline", label: "Owners", onPress: go("EnterpriseOwners") },
              { icon: "wallet-outline", label: "Payments & dues", onPress: go("EnterprisePayments") },
              { icon: "bar-chart-outline", label: "Office reports", onPress: go("EnterpriseReports") },
            ] as Item[])
          : []),
      ]),
    },
    {
      key: "COWORKING",
      label: "Coworking",
      items: pick([
        allowed("coworking_booking") && { icon: "grid-outline", label: "Booking Board", onPress: go("Bookings") },
        allowed("coworking_clients") && { icon: "briefcase-outline", label: "Clients", onPress: go("Clients") },
      ]),
    },
    {
      key: "ADMIN",
      label: "Admin",
      items: pick([
        allowed("admin_team") && management && { icon: "people-outline", label: "Team", onPress: go("Users") },
        allowed("admin_console") && management && { icon: "shield-checkmark-outline", label: "Console", onPress: go("AdminConsole") },
        allowed("admin_meta_ads") && management && { icon: "megaphone-outline", label: "Meta Ads", onPress: go("MetaAds") },
        { icon: "settings-outline", label: "Settings", onPress: go("Settings") },
      ]),
    },
  ].filter((group) => group.items.length);

  return (
    <Screen title="More" onRefresh={refreshAccess}>
      {/* Profile, as the web sidebar's brand block: avatar, name and the role pill. */}
      <Pressable
        onPress={go("Profile")}
        accessibilityRole="button"
        accessibilityLabel="Open profile"
        style={({ pressed }) => [styles.card, styles.profile, { backgroundColor: pressed ? colors.glassHi : colors.surface, borderColor: colors.border }, glassShadow(colors)]}
      >
        <View style={[styles.me, { backgroundColor: colors.primary }]}>
          {user.profileImageUrl ? (
            <Avatar name={user.name} uri={user.profileImageUrl} size={46} />
          ) : (
            <Text variant="bodyStrong" color={colors.onPrimary}>
              {initials(user.name)}
            </Text>
          )}
        </View>
        <View style={styles.flex}>
          <Text variant="heading" numberOfLines={1}>
            {user.name}
          </Text>
          <View style={[styles.rolePill, { backgroundColor: colors.primarySoft }]}>
            <Text variant="tiny" color={colors.primary} numberOfLines={1}>
              {roleLabel(role)}
            </Text>
          </View>
        </View>
        <Icon name="chevron-forward" size={17} color={colors.textFaint} />
      </Pressable>


      {groups.map((group) => {
        const expanded = open.includes(group.key);
        const total = group.items.reduce((sum, item) => sum + (item.badge || 0), 0);
        return (
          <View key={group.key} style={styles.group}>
            <Pressable
              onPress={() => toggle(group.key)}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              accessibilityLabel={`${group.label}, ${group.items.length} items`}
              style={styles.groupHead}
              hitSlop={4}
            >
              <Text variant="label" color="faint" style={styles.flex}>
                {group.label}
              </Text>
              {!expanded && total ? <CountBubble count={total > 99 ? "99+" : total} tone="danger" /> : null}
              <Icon name={expanded ? "chevron-down" : "chevron-forward"} size={15} color={colors.textFaint} />
            </Pressable>
            {expanded ? (
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, glassShadow(colors, 0.08)]}>
                {group.items.map((item, index) => (
                  <Pressable
                    key={item.label}
                    onPress={item.onPress}
                    accessibilityRole="button"
                    accessibilityLabel={item.badge ? `${item.label}, ${item.badge}` : item.label}
                    style={({ pressed }) => [
                      styles.row,
                      index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
                      pressed && { backgroundColor: colors.surfaceAlt },
                    ]}
                  >
                    <View style={[styles.rowIcon, { backgroundColor: colors.primarySoft }]}>
                      <Icon name={item.icon} size={17} color={colors.primary} />
                    </View>
                    <Text variant="bodyStrong" numberOfLines={1} style={[styles.flex, styles.rowLabel]}>
                      {item.label}
                    </Text>
                    {item.badge ? <CountBubble count={item.badge > 99 ? "99+" : item.badge} tone="danger" /> : null}
                    <Icon name="chevron-forward" size={15} color={colors.textFaint} />
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}

    </Screen>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: { borderRadius: radius.xl, borderWidth: 1, overflow: "hidden" },
  profile: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  me: { width: 46, height: 46, borderRadius: radius.md, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  rolePill: { alignSelf: "flex-start", marginTop: 4, paddingHorizontal: 9, height: 20, borderRadius: 10, justifyContent: "center" },
  group: { gap: 6 },
  groupHead: { flexDirection: "row", alignItems: "center", gap: 8, height: 34, paddingHorizontal: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 12 },
  rowIcon: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rowLabel: { fontSize: 14 },
});
