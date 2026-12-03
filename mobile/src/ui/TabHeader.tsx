import React from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BottomTabHeaderProps } from "@react-navigation/bottom-tabs";
import { useTheme } from "../theme/ThemeProvider";
import { Text } from "./Text";
import { Wallpaper } from "./Wallpaper";

/* Header for screens that live in the tab bar (Team, Approvals, Bookings…): big title on the wallpaper, the screen's own action on the right, no back. */
export const TabHeader = ({ options, route }: BottomTabHeaderProps) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const title = typeof options.title === "string" ? options.title : route.name;
  const right = options.headerRight?.({ tintColor: colors.primary, canGoBack: false });
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 8 }]}>
      {/* Opaque: the tabs underneath stay mounted and must not show through. */}
      <Wallpaper />
      <Text variant="display" numberOfLines={1} style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.right}>{right}</View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 8, gap: 8, overflow: "hidden" },
  title: { flex: 1 },
  right: { flexDirection: "row", alignItems: "center", gap: 8 },
});
