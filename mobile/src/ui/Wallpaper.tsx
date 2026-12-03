import React, { useContext } from "react";
import { HeaderHeightContext } from "@react-navigation/elements";
import { Image, StyleSheet, View, useWindowDimensions } from "react-native";
import { usePrefs } from "../lib/prefs";
import { isAccentId, type AccentId } from "../theme/accents";
import { useTheme } from "../theme/ThemeProvider";

// Pre-rendered from the same radial stops as the web's --g-wall. Native views
// make visible rings at the stops; a bitmap gives the wallpaper a smooth fade.
const WALLPAPERS = {
  light: {
    classic: require("../../assets/wallpapers/light-classic.png"),
    emerald: require("../../assets/wallpapers/light-emerald.png"),
    violet: require("../../assets/wallpapers/light-violet.png"),
    ocean: require("../../assets/wallpapers/light-ocean.png"),
    sunset: require("../../assets/wallpapers/light-sunset.png"),
    berry: require("../../assets/wallpapers/light-berry.png"),
    graphite: require("../../assets/wallpapers/light-graphite.png"),
  },
  dark: {
    classic: require("../../assets/wallpapers/dark-classic.png"),
    emerald: require("../../assets/wallpapers/dark-emerald.png"),
    violet: require("../../assets/wallpapers/dark-violet.png"),
    ocean: require("../../assets/wallpapers/dark-ocean.png"),
    sunset: require("../../assets/wallpapers/dark-sunset.png"),
    berry: require("../../assets/wallpapers/dark-berry.png"),
    graphite: require("../../assets/wallpapers/dark-graphite.png"),
  },
} as const;

/* Match the wallpaper behind a stack header and the screen beneath it. */
export const Wallpaper = ({ top = 0 }: { top?: number }) => {
  const { colors, scheme } = useTheme();
  const { accent } = usePrefs();
  const { width, height } = useWindowDimensions();
  const selected: AccentId = isAccentId(accent) ? accent : "classic";
  return (
    <View pointerEvents="none" style={[styles.layer, { top: -top, width: Math.round(width), height: Math.round(height), backgroundColor: colors.wallBase }]}>
      <Image source={WALLPAPERS[scheme][selected]} resizeMode="stretch" style={styles.image} />
    </View>
  );
};

export const WallpaperView = ({ children }: { children: React.ReactNode }) => {
  const headerHeight = useContext(HeaderHeightContext) || 0;
  return (
    <View style={[styles.flex, styles.clip]}>
      <Wallpaper top={headerHeight} />
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  clip: { overflow: "hidden" },
  layer: { position: "absolute", left: 0 },
  image: { width: "100%", height: "100%" },
});
