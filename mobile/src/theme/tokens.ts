/*
 * The whole visual language in one place. Screens read colours through
 * useTheme() and everything else (spacing, radii, type) straight from here,
 * so a palette change never means hunting through screens.
 *
 * v4 (Dec 2026): the web's "CRM Web Glass" look (frontend/src/styles/glass.css)
 * on the phone - a soft blue wallpaper, see-through glass cards with a white
 * hairline, #2549d6, Plus Jakarta Sans, JetBrains Mono for times and money.
 * The glass values are the web's --g-* tokens, one for one.
 */

/* One soft radial patch of the wallpaper: centre (fractions of the screen), radius (fraction of its diagonal). */
export type WallBlob = { x: number; y: number; r: number; color: string };

export type Palette = {
  /* Screen background: transparent, the wallpaper shows through (ui/Wallpaper). */
  bg: string;
  /* The wallpaper's solid base colour and its radial patches (web --g-wall). */
  wallBase: string;
  wallBlobs: WallBlob[];
  /* A glass card (web --g-glass). */
  surface: string;
  /* Lighter glass: pressed rows, secondary fills (web --g-glass2). */
  surfaceAlt: string;
  /* Brighter glass: the active segment, floating bars (web --g-glassHi). */
  glassHi: string;
  /* Text inputs and dropdown boxes (web inputs: --g-glass2). */
  field: string;
  /* Sheets, dialogs and pinned footers, nearly opaque (web --g-modal). */
  modal: string;
  /* Hairlines between rows inside a card (web --g-div). */
  divider: string;
  /* Card and button shadow tint (web --g-shadow / --g-bglow). */
  shadow: string;
  /* Unfilled bars, rings and segmented-control tracks. */
  track: string;
  border: string;
  text: string;
  textMuted: string;
  textFaint: string;
  primary: string;
  primaryPressed: string;
  primarySoft: string;
  onPrimary: string;
  /* Light text on a primary/hero background. */
  onPrimaryMuted: string;
  /* The big coloured header band on Home, Salary, Finance, More. */
  hero: string;
  /* Near-black "selected" chips and banners. */
  ink: string;
  onInk: string;
  danger: string;
  dangerSoft: string;
  warning: string;
  warningSoft: string;
  info: string;
  infoSoft: string;
  success: string;
  successSoft: string;
  violet: string;
  violetSoft: string;
  overlay: string;
};

export const light: Palette = {
  bg: "transparent",
  wallBase: "#e7edfd",
  wallBlobs: [],
  surface: "rgba(255, 255, 255, 0.52)",
  surfaceAlt: "rgba(255, 255, 255, 0.38)",
  glassHi: "rgba(255, 255, 255, 0.78)",
  field: "rgba(255, 255, 255, 0.45)",
  modal: "rgba(249, 251, 255, 0.97)",
  divider: "rgba(14, 22, 48, 0.08)",
  shadow: "rgba(30, 45, 110, 1)",
  track: "rgba(14, 22, 48, 0.07)",
  border: "rgba(255, 255, 255, 0.75)",
  text: "#0e1630",
  textMuted: "#55607e",
  textFaint: "#8c95b0",
  primary: "#2549d6",
  primaryPressed: "#1c37ab",
  primarySoft: "rgba(37, 73, 214, 0.12)",
  onPrimary: "#ffffff",
  onPrimaryMuted: "#c9d4fb",
  hero: "#2549d6",
  ink: "#0e1630",
  onInk: "#ffffff",
  danger: "#c9352a",
  dangerSoft: "rgba(208, 57, 43, 0.12)",
  warning: "#a96400",
  warningSoft: "rgba(220, 140, 20, 0.16)",
  info: "#2549d6",
  infoSoft: "rgba(37, 73, 214, 0.12)",
  success: "#0f8a59",
  successSoft: "rgba(18, 146, 95, 0.13)",
  violet: "#7044d6",
  violetSoft: "rgba(122, 79, 216, 0.13)",
  overlay: "rgba(14, 22, 48, 0.40)",
};

export const dark: Palette = {
  bg: "transparent",
  wallBase: "#090e23",
  wallBlobs: [],
  surface: "rgba(22, 28, 48, 0.50)",
  surfaceAlt: "rgba(60, 72, 110, 0.30)",
  glassHi: "rgba(60, 72, 110, 0.55)",
  field: "rgba(22, 28, 48, 0.40)",
  modal: "rgba(18, 23, 40, 0.97)",
  divider: "rgba(255, 255, 255, 0.08)",
  shadow: "rgba(0, 0, 0, 1)",
  track: "rgba(255, 255, 255, 0.08)",
  border: "rgba(255, 255, 255, 0.10)",
  text: "#eef1fa",
  textMuted: "#a3acc8",
  textFaint: "#6c7593",
  primary: "#5c87fb",
  primaryPressed: "#3a63f0",
  primarySoft: "rgba(92, 135, 251, 0.18)",
  onPrimary: "#ffffff",
  onPrimaryMuted: "#c9d4fb",
  hero: "#2549d6",
  ink: "#eef1fa",
  onInk: "#0b1020",
  danger: "#ff7a6e",
  dangerSoft: "rgba(255, 107, 94, 0.15)",
  warning: "#f5b543",
  warningSoft: "rgba(245, 181, 67, 0.15)",
  info: "#5c87fb",
  infoSoft: "rgba(92, 135, 251, 0.18)",
  success: "#3ccf91",
  successSoft: "rgba(60, 207, 145, 0.15)",
  violet: "#b39bff",
  violetSoft: "rgba(169, 139, 240, 0.17)",
  overlay: "rgba(0, 0, 0, 0.6)",
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 } as const;

/* Gutter used by every screen in the design (14px). */
export const gutter = 14;

/* Web glass geometry: cards 22, inner boxes 18, fields 14, sheets 24. */
export const radius = { sm: 10, md: 14, lg: 18, xl: 22, sheet: 24, pill: 999 } as const;

/* The web's card shadow (0 10px 30px), tinted with the palette's shadow colour. iOS only: Android draws elevation through glass. */
export const glassShadow = (c: Palette, strength = 0.1) => ({
  shadowColor: c.shadow,
  shadowOpacity: strength,
  shadowRadius: 15,
  shadowOffset: { width: 0, height: 10 },
});

export const font = {
  regular: "PlusJakartaSans_400Regular",
  medium: "PlusJakartaSans_500Medium",
  semibold: "PlusJakartaSans_600SemiBold",
  bold: "PlusJakartaSans_700Bold",
  extrabold: "PlusJakartaSans_800ExtraBold",
  mono: "JetBrainsMono_500Medium",
} as const;

export const type = {
  /* Tab-root titles: "Leads", "Tasks", "My day". */
  display: { fontSize: 26, lineHeight: 32, fontFamily: font.extrabold, letterSpacing: -0.5 },
  title: { fontSize: 18, lineHeight: 24, fontFamily: font.extrabold },
  heading: { fontSize: 15, lineHeight: 20, fontFamily: font.extrabold },
  body: { fontSize: 14, lineHeight: 20, fontFamily: font.regular },
  bodyStrong: { fontSize: 14, lineHeight: 20, fontFamily: font.bold },
  small: { fontSize: 12, lineHeight: 16, fontFamily: font.regular },
  smallStrong: { fontSize: 12, lineHeight: 16, fontFamily: font.bold },
  tiny: { fontSize: 10.5, lineHeight: 14, fontFamily: font.bold },
  /* Uppercase group labels: "TODAY", "MY REQUESTS". */
  label: { fontSize: 11, lineHeight: 14, fontFamily: font.bold, letterSpacing: 0.66, textTransform: "uppercase" as const },
  /* Big numbers on stat tiles. */
  stat: { fontSize: 22, lineHeight: 28, fontFamily: font.extrabold, letterSpacing: -0.4 },
  mono: { fontSize: 13, lineHeight: 18, fontFamily: font.mono },
  monoLarge: { fontSize: 30, lineHeight: 36, fontFamily: font.mono },
} as const;

export type TypeVariant = keyof typeof type;

/* The tone set shared by badges, stat tiles and status pills. */
export type Tone = "neutral" | "primary" | "success" | "warning" | "danger" | "info" | "violet";

export const toneColors = (c: Palette, tone: Tone) => {
  switch (tone) {
    case "primary":
      return { fg: c.primary, bg: c.primarySoft };
    case "success":
      return { fg: c.success, bg: c.successSoft };
    case "warning":
      return { fg: c.warning, bg: c.warningSoft };
    case "danger":
      return { fg: c.danger, bg: c.dangerSoft };
    case "info":
      return { fg: c.info, bg: c.infoSoft };
    case "violet":
      return { fg: c.violet, bg: c.violetSoft };
    default:
      return { fg: c.textMuted, bg: c.track };
  }
};
