import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from "react-native";
import { SyncBanner } from "@/components/sync-banner";
import { Empty, StatePill, SyncTag } from "@/components/ui";
import type { TaskView } from "@/core/store";
import { useApp } from "@/lib/app-context";
import { colors, radius, space, type } from "@/lib/theme";

export default function Route() {
  const { tasks, syncNow } = useApp();
  const [refreshing, setRefreshing] = useState(false);

  const todo = tasks.filter((t) => t.displayState === "open");
  const finished = tasks.filter((t) => t.displayState !== "open");
  const sections = [
    { title: todo.length ? `Next up · ${todo.length}` : "Next up", data: todo },
    ...(finished.length ? [{ title: `Finished · ${finished.length}`, data: finished }] : []),
  ];

  return (
    <View style={{ flex: 1 }}>
      <SyncBanner />
      <SectionList
        sections={sections}
        keyExtractor={(t) => t.id}
        contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await syncNow();
              setRefreshing(false);
            }}
          />
        }
        renderSectionHeader={({ section }) => <Text style={[type.label, styles.section]}>{section.title.toUpperCase()}</Text>}
        renderItem={({ item, index, section }) => <StopCard task={item} next={section.data === todo && index === 0} />}
        ListEmptyComponent={<Empty icon="map-outline" title="No stops yet" body="Your route appears here when the office dispatches it. Pull down to check." />}
        renderSectionFooter={({ section }) =>
          section.data === todo && todo.length === 0 && tasks.length > 0 ? (
            <Text style={[type.small, { paddingVertical: space.sm }]}>All stops done. Nice work.</Text>
          ) : null
        }
        stickySectionHeadersEnabled={false}
      />
    </View>
  );
}

function StopCard({ task, next }: { task: TaskView; next: boolean }) {
  const pickup = task.kind === "pickup";
  const done = task.displayState !== "open";
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/task/[id]", params: { id: task.id } })}
      accessibilityRole="button"
      accessibilityLabel={`Stop ${task.sequence}, ${pickup ? "pickup" : "delivery"} in ${task.place} for ${task.customerName}`}
      style={({ pressed }) => [styles.card, next && styles.next, done && { opacity: 0.8 }, pressed && { opacity: 0.7 }]}
    >
      <View style={[styles.seq, { backgroundColor: pickup ? colors.warnSoft : colors.primarySoft }]}>
        <Ionicons name={pickup ? "arrow-up-circle" : "arrow-down-circle"} size={20} color={pickup ? colors.warn : colors.primary} />
        <Text style={[styles.seqText, { color: pickup ? colors.warn : colors.primary }]}>{task.sequence}</Text>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={type.label}>{pickup ? "PICKUP" : "DELIVERY"}{next ? " · NEXT" : ""}</Text>
        <Text style={[type.heading, done && { color: colors.ink2 }]} numberOfLines={1}>{task.place}</Text>
        <Text style={type.small} numberOfLines={1}>{task.customerName} · {task.trackingNumber}</Text>
        <View style={styles.tags}>
          <StatePill state={task.displayState} />
          <SyncTag sync={task.sync} />
        </View>
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.ink3} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: space.md, marginBottom: space.xs },
  card: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, marginBottom: space.sm },
  next: { borderColor: colors.primary, borderWidth: 2 },
  seq: { width: 48, height: 56, borderRadius: radius.md, alignItems: "center", justifyContent: "center", gap: 2 },
  seqText: { fontSize: 14, fontWeight: "800" },
  tags: { flexDirection: "row", gap: space.sm, marginTop: 4, flexWrap: "wrap" },
});
