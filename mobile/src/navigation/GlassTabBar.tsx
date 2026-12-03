import React, { useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { useAuth } from "../auth/AuthProvider";
import { canDoPageAction, canOpenPage } from "../api/access";
import { SitePhotoFlow, openSitePhoto } from "../components/SitePhotoFlow";
import { homeKindFor, ROLE_FAB, tabsFor, type TabName } from "../lib/roleHome";
import { useTabBadges } from "../lib/tabBadges";
import { useTheme } from "../theme/ThemeProvider";
import { ActionSheet, Icon, Text, type IconName, type SheetAction } from "../ui";

/*
 * "Home by Role" tab bar: a floating, translucent pill with the role's tabs
 * (up to five) (active one in a soft blue capsule, red count badges) and a round
 * button beside it for the role's main action.
 */
export const GlassTabBar = ({ state, navigation }: BottomTabBarProps) => {
  const { user, access } = useAuth();
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const badges = useTabBadges();
  const [createOpen, setCreateOpen] = useState(false);
  const kind = homeKindFor(user?.role);
  const routeNames = state.routes.map((route) => route.name);
  const tabs = tabsFor(kind, user, access).filter((tab) => routeNames.includes(tab.name));
  const current = state.routes[state.index]?.name as TabName;
  const fab = ROLE_FAB[kind];
  const createLead = canDoPageAction(user, access, "leads", "create") || canDoPageAction(user, access, "my_leads", "create");
  const createTask = canDoPageAction(user, access, "tasks", "create");
  const createChat = canDoPageAction(user, access, "chat", "create");
  const fabAllowed = ({
    admin: user?.role === "ADMIN",
    manager: createLead || createTask || createChat,
    sales: createLead || createTask || createChat,
    partner: createLead,
    field: canDoPageAction(user, access, "field_ops", "edit"),
    community: canDoPageAction(user, access, "coworking_booking", "create"),
    production: createTask,
  })[kind];
  // Admins and managers run the team, so their Create sheet carries the team actions.
  const runsTeam = kind === "manager" || kind === "admin";
  const createActions: SheetAction[] = [
    createLead ? { key: "lead", icon: "person-add-outline", label: "New lead", onPress: () => navigation.navigate("AddLead" as never) } : null,
    createTask ? { key: "task", icon: "checkbox-outline", label: "New task", onPress: () => navigation.navigate("NewTask" as never) } : null,
    runsTeam && canOpenPage(user, access, "leads") ? { key: "pool", icon: "file-tray-full-outline", label: "Assign from lead pool", onPress: () => navigation.navigate("LeadPool" as never) } : null,
    runsTeam && createChat ? { key: "broadcast", icon: "megaphone-outline", label: "Broadcast to the team", onPress: () => navigation.navigate("Broadcast" as never) } : null,
    !runsTeam && createChat ? { key: "chat", icon: "chatbubble-outline", label: "New chat", onPress: () => navigation.navigate("NewChat" as never) } : null,
    kind === "admin" && canOpenPage(user, access, "admin_team") ? { key: "user", icon: "person-add-outline", label: "Add a teammate", onPress: () => navigation.navigate("AddUser" as never) } : null,
  ].filter(Boolean) as SheetAction[];
  // The web's floating glass, a little more opaque here because nothing behind it is blurred.
  const glass = scheme === "dark" ? "rgba(22,28,48,0.9)" : "rgba(255,255,255,0.86)";
  const glassLine = colors.border;

  const go = (name: TabName) => {
    const route = state.routes.find((item) => item.name === name);
    if (!route) return;
    const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
    if (current !== name && !event.defaultPrevented) navigation.navigate(name);
  };

  const onFab = () => {
    switch (kind) {
      case "admin":
      case "manager":
      case "sales":
        return setCreateOpen(true);
      case "partner":
        return navigation.navigate("AddLead" as never);
      case "field":
        return openSitePhoto();
      case "community":
        return (navigation as unknown as { navigate: (name: string, params: object) => void }).navigate("Bookings", { select: true });
      case "production":
        return navigation.navigate("NewTask" as never);
    }
  };

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 10) + 6 }]}>
      <View style={styles.row}>
        <View style={[styles.bar, { backgroundColor: glass, borderColor: glassLine }]}>
          {tabs.map((tab) => {
            const active = current === tab.name;
            const badge = badges[tab.name] || 0;
            return (
              <Pressable
                key={tab.name}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={badge ? `${tab.label}, ${badge}` : tab.label}
                onPress={() => go(tab.name)}
                style={styles.tab}
              >
                {/* The selected icon gets the same round highlight on every tab. */}
                <View style={[styles.iconPill, active && { backgroundColor: colors.primarySoft }]}>
                  <Icon name={(active ? tab.icon : `${tab.icon}-outline`) as IconName} size={20} color={active ? colors.primary : colors.textMuted} />
                  {badge ? (
                    <View style={[styles.badge, { backgroundColor: colors.danger, borderColor: glass }]}>
                      <Text variant="tiny" color="#fff" style={styles.badgeText} allowFontScaling={false}>
                        {badge > 99 ? "99+" : badge}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text
                  variant="tiny"
                  color={active ? colors.primary : colors.textMuted}
                  style={[styles.label, active && styles.labelActive]}
                  numberOfLines={1}
                  allowFontScaling={false}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {fabAllowed ? <Pressable
          accessibilityRole="button"
          accessibilityLabel={fab.label}
          onPress={onFab}
          style={({ pressed }) => [styles.fab, { backgroundColor: pressed ? colors.primaryPressed : colors.primary, shadowColor: colors.primary }, pressed && { transform: [{ scale: 0.94 }] }]}
        >
          <Icon name={fab.icon} size={24} color={colors.onPrimary} />
        </Pressable> : null}
      </View>

      <ActionSheet
        visible={createOpen}
        title="Create"
        onClose={() => setCreateOpen(false)}
        actions={createActions}
      />
      {kind === "field" && fabAllowed ? <SitePhotoFlow /> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 14, paddingTop: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  bar: {
    flex: 1,
    height: 62,
    borderRadius: 24,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 4,
    ...Platform.select({
      ios: { shadowColor: "#1e2d6e", shadowOpacity: 0.14, shadowRadius: 15, shadowOffset: { width: 0, height: 10 } },
      android: { elevation: 6 },
      default: { boxShadow: "0 10px 30px rgba(30,45,110,0.14)" } as object,
    }),
  },
  tab: { flex: 1, height: 56, alignItems: "center", justifyContent: "center", gap: 3, minWidth: 0 },
  iconPill: { width: 38, height: 38, borderRadius: 19, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  label: { fontSize: 10, lineHeight: 13, fontFamily: "PlusJakartaSans_600SemiBold" },
  labelActive: { fontFamily: "PlusJakartaSans_800ExtraBold" },
  badge: {
    position: "absolute",
    top: -3,
    left: 27,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 9, lineHeight: 11, fontFamily: "PlusJakartaSans_800ExtraBold" },
  fab: {
    width: 56,
    height: 56,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    ...Platform.select({
      ios: { shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 6 } },
      android: { elevation: 6 },
      default: { boxShadow: "0 8px 22px rgba(37,73,214,0.35)" } as object,
    }),
  },
});
