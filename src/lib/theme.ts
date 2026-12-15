/** One small palette. Status colours always come with an icon and words, never colour alone. */
export const colors = {
  bg: "#F4F6F9",
  surface: "#FFFFFF",
  ink: "#141A22",
  ink2: "#4A5563",
  ink3: "#6B7685",
  line: "#E1E6ED",
  primary: "#1F5FBF",
  primaryInk: "#FFFFFF",
  primarySoft: "#E7EFFB",
  good: "#167A3E",
  goodSoft: "#E3F4EA",
  warn: "#8A5A00",
  warnSoft: "#FDF1D8",
  bad: "#B42318",
  badSoft: "#FDE8E6",
  muted: "#EEF1F5",
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;
export const radius = { sm: 8, md: 12, lg: 16 } as const;

export const type = {
  title: { fontSize: 24, fontWeight: "700" as const, color: colors.ink },
  heading: { fontSize: 18, fontWeight: "700" as const, color: colors.ink },
  body: { fontSize: 16, color: colors.ink },
  small: { fontSize: 14, color: colors.ink2 },
  label: { fontSize: 13, fontWeight: "600" as const, color: colors.ink3, letterSpacing: 0.3 },
};
