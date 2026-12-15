import Ionicons from "@expo/vector-icons/Ionicons";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Button, Card, Notice, Row, StatePill, SyncTag } from "@/components/ui";
import { ACTION_LABELS, type FieldEventType } from "@/core/contracts";
import { useApp } from "@/lib/app-context";
import { formatDate, formatTime, SERVICE_LABELS } from "@/lib/format";
import { colors, radius, space, type } from "@/lib/theme";

const FAILURE_REASONS = ["No one home", "Business closed", "Address not found", "Refused by recipient", "No safe place to leave"];

export default function Stop() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tasks, record, documents } = useApp();
  const task = tasks.find((t) => t.id === id);
  const [mode, setMode] = useState<"idle" | "deliver" | "fail">("idle");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!task) {
    return <View style={{ padding: space.xl }}><Notice tone="warn" icon="help-circle">This stop is no longer on your route.</Notice></View>;
  }
  const pickup = task.kind === "pickup";
  const open = task.displayState === "open" || (task.displayState === "attempted" && task.sync !== "pending");
  const docs = documents.filter((d) => d.taskId === task.id);

  async function send(type: FieldEventType, text?: string) {
    setBusy(true);
    try {
      await record(task!.id, type, text?.trim() || undefined);
      setMode("idle");
      setNote("");
      setReason(null);
      router.back();
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: `Stop ${task.sequence}` }} />
      <View style={{ gap: space.xs }}>
        <Text style={type.label}>{pickup ? "PICKUP FROM" : "DELIVER TO"}</Text>
        <Text style={type.title}>{task.place}</Text>
        <Text style={type.body}>{task.customerName}</Text>
        <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.xs, flexWrap: "wrap" }}>
          <StatePill state={task.displayState} />
          <SyncTag sync={task.sync} />
        </View>
      </View>

      {task.sync === "failed" && task.syncError && <Notice tone="bad" icon="warning">The office did not accept your last update: {task.syncError}</Notice>}
      {task.sync === "pending" && task.local && (
        <Notice tone="info" icon="cloud-upload-outline">
          {ACTION_LABELS[task.local.type]} at {formatTime(task.local.occurredAt)}. Saved on this phone and sent as soon as there is signal.
        </Notice>
      )}
      {task.displayState === "cancelled" && <Notice tone="warn" icon="close-circle">The shipment was cancelled. Nothing to do at this stop.</Notice>}

      <Card>
        <Row label="Tracking" value={task.trackingNumber} />
        {task.reference && <Row label="Reference" value={task.reference} />}
        <Row label={pickup ? "Going to" : "Coming from"} value={task.otherEnd} />
        <Row label="Service" value={SERVICE_LABELS[task.serviceLevel] ?? task.serviceLevel} />
        <Row label="Weight" value={`${task.weightKg} kg`} />
        <Row label="Promised by" value={formatDate(task.promisedBy)} />
      </Card>

      {open && mode === "idle" && (
        <View style={{ gap: space.sm }}>
          {pickup ? (
            <Button label="Picked up" icon="checkmark-circle" onPress={() => send("PICKED_UP")} busy={busy} />
          ) : (
            <>
              <Button label="Delivered" icon="checkmark-circle" onPress={() => setMode("deliver")} />
              <Button label="Couldn't deliver" icon="alert-circle" variant="danger" onPress={() => setMode("fail")} />
            </>
          )}
        </View>
      )}

      {mode === "deliver" && (
        <Card>
          <Text style={type.heading}>Who received it?</Text>
          <TextInput value={note} onChangeText={setNote} placeholder="Name, or where it was left" placeholderTextColor={colors.ink3} style={styles.input} accessibilityLabel="Received by" maxLength={200} autoFocus />
          <Button label="Confirm delivery" icon="checkmark-circle" onPress={() => send("DELIVERED", note ? `Received by ${note}` : undefined)} busy={busy} />
          <Button label="Back" variant="quiet" onPress={() => setMode("idle")} />
        </Card>
      )}

      {mode === "fail" && (
        <Card>
          <Text style={type.heading}>What happened?</Text>
          <View style={styles.chips}>
            {FAILURE_REASONS.map((r) => (
              <Pressable key={r} onPress={() => setReason(r)} accessibilityRole="radio" accessibilityState={{ selected: reason === r }} style={[styles.chip, reason === r && styles.chipOn]}>
                <Text style={[styles.chipText, reason === r && { color: colors.primaryInk }]}>{r}</Text>
              </Pressable>
            ))}
          </View>
          <Button label="Record failed attempt" variant="danger" icon="alert-circle" onPress={() => send("DELIVERY_ATTEMPT_FAILED", reason ?? undefined)} disabled={!reason} busy={busy} />
          <Button label="Back" variant="quiet" onPress={() => setMode("idle")} />
        </Card>
      )}

      <Button label="Photograph a document" icon="camera" variant="secondary" onPress={() => router.push({ pathname: "/capture", params: { taskId: task.id } })} />
      {docs.length > 0 && (
        <Text style={type.small}>
          <Ionicons name="document-text-outline" size={14} /> {docs.length} document{docs.length === 1 ? "" : "s"} from this stop
        </Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 52, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: space.lg, fontSize: 17, color: colors.ink },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: { paddingHorizontal: space.md, minHeight: 44, justifyContent: "center", borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 15, fontWeight: "600", color: colors.ink },
});
