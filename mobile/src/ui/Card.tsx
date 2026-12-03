import React from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { glassShadow, radius } from "../theme/tokens";
import { Platform } from "react-native";

type Props = {
  children: React.ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  /* A soft drop shadow, for cards that float over a hero band. */
  elevated?: boolean;
  accessibilityLabel?: string;
};

/* Glass card: see-through fill, white hairline, 22px corners and the web's soft shadow (glass.css cards). */
export const Card = ({ children, onPress, style, padded = true, elevated, accessibilityLabel }: Props) => {
  const { colors, scheme } = useTheme();
  const base = [
    styles.card,
    padded && styles.padded,
    { backgroundColor: colors.surface, borderColor: colors.border },
    Platform.OS === "ios" ? glassShadow(colors, scheme === "dark" ? 0.4 : elevated ? 0.14 : 0.1) : null,
    style,
  ];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [...base, pressed && { backgroundColor: colors.surfaceAlt }]}
    >
      {children}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, borderWidth: 1 },
  padded: { padding: 16 },
  elevated: {
    shadowColor: "#0e1630",
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 2,
  },
});
