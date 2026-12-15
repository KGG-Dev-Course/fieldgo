import Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import type { TaskView } from "@/core/store";
import { colors, radius, space, type } from "@/lib/theme";

export type IconName = ComponentProps<typeof Ionicons>["name"];

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  icon?: IconName;
  variant?: "primary" | "secondary" | "danger" | "quiet";
  disabled?: boolean;
  busy?: boolean;
  accessibilityHint?: string;
};

/** At least 52 px tall: used with gloves, in the rain, one-handed. */
export function Button({ label, onPress, icon, variant = "primary", disabled, busy, accessibilityHint }: ButtonProps) {
  const v = BUTTON[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: v.bg, borderColor: v.border, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 }]}
    >
      {busy ? <ActivityIndicator color={v.ink} /> : icon ? <Ionicons name={icon} size={20} color={v.ink} /> : null}
      <Text style={[styles.buttonText, { color: v.ink }]}>{label}</Text>
    </Pressable>
  );
}

const BUTTON = {
  primary: { bg: colors.primary, border: colors.primary, ink: colors.primaryInk },
  secondary: { bg: colors.surface, border: colors.line, ink: colors.ink },
  danger: { bg: colors.surface, border: "#F1B5AE", ink: colors.bad },
  quiet: { bg: "transparent", border: "transparent", ink: colors.primary },
};

const PILL = {
  open: { bg: colors.primarySoft, ink: colors.primary, icon: "ellipse-outline" as IconName, text: "To do" },
  done: { bg: colors.goodSoft, ink: colors.good, icon: "checkmark-circle" as IconName, text: "Done" },
  attempted: { bg: colors.warnSoft, ink: colors.warn, icon: "alert-circle" as IconName, text: "Attempted" },
  cancelled: { bg: colors.muted, ink: colors.ink2, icon: "close-circle" as IconName, text: "Cancelled" },
};

export function StatePill({ state }: { state: TaskView["displayState"] }) {
  const p = PILL[state];
  return (
    <View style={[styles.pill, { backgroundColor: p.bg }]} accessibilityLabel={`Status: ${p.text}`}>
      <Ionicons name={p.icon} size={14} color={p.ink} />
      <Text style={[styles.pillText, { color: p.ink }]}>{p.text}</Text>
    </View>
  );
}

export function SyncTag({ sync }: { sync: TaskView["sync"] }) {
  if (sync === "synced") return null;
  const pending = sync === "pending";
  return (
    <View style={[styles.pill, { backgroundColor: pending ? colors.muted : colors.badSoft }]}>
      <Ionicons name={pending ? "cloud-upload-outline" : "warning"} size={14} color={pending ? colors.ink2 : colors.bad} />
      <Text style={[styles.pillText, { color: pending ? colors.ink2 : colors.bad }]}>{pending ? "Waiting to sync" : "Not synced"}</Text>
    </View>
  );
}

export function Notice({ tone, icon, children }: { tone: "info" | "warn" | "bad" | "good"; icon: IconName; children: ReactNode }) {
  const t = { info: [colors.primarySoft, colors.primary], warn: [colors.warnSoft, colors.warn], bad: [colors.badSoft, colors.bad], good: [colors.goodSoft, colors.good] }[tone];
  return (
    <View style={[styles.notice, { backgroundColor: t[0] }]} accessibilityRole="alert">
      <Ionicons name={icon} size={18} color={t[1]} />
      <Text style={[type.small, { color: colors.ink, flex: 1 }]}>{children}</Text>
    </View>
  );
}

export function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={type.label}>{label.toUpperCase()}</Text>
      <Text style={[type.body, { flexShrink: 1, textAlign: "right" }]}>{value}</Text>
    </View>
  );
}

export function Empty({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  return (
    <View style={styles.empty}>
      <Ionicons name={icon} size={40} color={colors.ink3} />
      <Text style={type.heading}>{title}</Text>
      <Text style={[type.small, { textAlign: "center" }]}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, gap: space.sm },
  button: { minHeight: 52, borderRadius: radius.md, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.lg },
  buttonText: { fontSize: 17, fontWeight: "700" },
  pill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, alignSelf: "flex-start" },
  pillText: { fontSize: 13, fontWeight: "600" },
  notice: { flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.md },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md, paddingVertical: 6 },
  empty: { alignItems: "center", gap: space.sm, padding: space.xl, marginTop: space.xl },
});
