import React from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { NativeStackHeaderProps } from "@react-navigation/native-stack";
import { useTheme } from "../theme/ThemeProvider";
import { glassShadow, radius } from "../theme/tokens";
import { Icon } from "./Icon";
import { Text } from "./Text";
import { Wallpaper } from "./Wallpaper";

/*
 * Pushed-screen header in the web's glass style (glass.css .app-context-header):
 * a floating glass bar with 24px corners over the wallpaper, a 42px glass
 * square for Back (or "Cancel" on a modal), the bold title on the left and
 * the screen's own action on the right.
 */
export const AppHeader = ({ navigation, options, route, back }: NativeStackHeaderProps) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const title = typeof options.title === "string" ? options.title : route.name;
  const modal = options.presentation === "modal";
  const goBack = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate("Tabs"));
  const right = options.headerRight?.({ tintColor: colors.primary, canGoBack: Boolean(back) });
  // An iOS page-sheet modal starts below the top of the window, so it doesn't share the screen's wallpaper slice.
  const inSheet = modal && Platform.OS === "ios";
  return (
    <View style={[styles.wrap, { paddingTop: inSheet ? 10 : insets.top + 6 }]}>
      <Wallpaper />
      <View style={[styles.bar, { backgroundColor: colors.surface, borderColor: colors.border }, glassShadow(colors)]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={modal ? "Cancel" : "Back"}
          onPress={goBack}
          hitSlop={8}
          style={({ pressed }) => [modal ? styles.cancelBox : styles.iconBox, { backgroundColor: pressed ? colors.glassHi : colors.surfaceAlt, borderColor: colors.border }]}
        >
          {modal ? (
            <Text variant="smallStrong" color="muted">
              Cancel
            </Text>
          ) : (
            <Icon name="chevron-back" size={19} color={colors.text} />
          )}
        </Pressable>
        <Text variant="heading" numberOfLines={1} style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <View style={styles.right}>{right}</View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 10, paddingBottom: 8, overflow: "hidden" },
  bar: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 8,
    paddingRight: 12,
    borderRadius: radius.sheet,
    borderWidth: 1,
  },
  iconBox: { width: 42, height: 42, borderRadius: radius.md, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  cancelBox: { height: 42, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 17, letterSpacing: -0.2 },
  right: { flexDirection: "row", alignItems: "center", gap: 8 },
});
