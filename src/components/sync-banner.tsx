import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useApp } from "@/lib/app-context";
import { formatAgo } from "@/lib/format";
import { colors, space } from "@/lib/theme";

/** One line that always answers "is my work safe?": offline, waiting to sync, failed, or all synced. */
export function SyncBanner() {
  const { sync, syncNow } = useApp();
  const { online, syncing, pending, failed, lastSyncAt, pullError } = sync;

  let tone: "bad" | "warn" | "good" | "info" = "good";
  let icon: React.ComponentProps<typeof Ionicons>["name"] = "cloud-done-outline";
  let text = lastSyncAt ? `All synced · ${formatAgo(lastSyncAt)}` : "Not synced yet";
  if (!online) {
    tone = "warn";
    icon = "cloud-offline-outline";
    text = pending ? `Offline · ${pending} update${pending === 1 ? "" : "s"} saved on this phone` : "Offline · your work is saved on this phone";
  } else if (failed) {
    tone = "bad";
    icon = "warning-outline";
    text = `${failed} update${failed === 1 ? "" : "s"} could not be sent`;
  } else if (pending) {
    tone = "info";
    icon = "cloud-upload-outline";
    text = `${pending} waiting to sync`;
  } else if (pullError) {
    tone = "warn";
    icon = "refresh-outline";
    text = "Couldn't refresh the route. Showing the last copy.";
  }
  if (syncing) text = "Syncing…";

  const palette = { good: [colors.goodSoft, colors.good], info: [colors.primarySoft, colors.primary], warn: [colors.warnSoft, colors.warn], bad: [colors.badSoft, colors.bad] }[tone];
  return (
    <Pressable
      onPress={() => void syncNow()}
      accessibilityRole="button"
      accessibilityLabel={`${text}. Sync now`}
      style={[styles.bar, { backgroundColor: palette[0] }]}
    >
      <Ionicons name={icon} size={18} color={palette[1]} />
      <Text style={[styles.text, { color: colors.ink }]} numberOfLines={1}>{text}</Text>
      <View style={styles.action}>
        <Text style={[styles.actionText, { color: palette[1] }]}>Sync now</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, minHeight: 44 },
  text: { flex: 1, fontSize: 14, fontWeight: "500" },
  action: { paddingVertical: 6 },
  actionText: { fontSize: 14, fontWeight: "700" },
});
