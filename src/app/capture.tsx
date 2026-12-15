import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Button, Notice } from "@/components/ui";
import { useApp } from "@/lib/app-context";
import { colors, radius, space, type } from "@/lib/theme";

export default function Capture() {
  const { taskId } = useLocalSearchParams<{ taskId?: string }>();
  const { capture, tasks } = useApp();
  const task = taskId ? tasks.find((t) => t.id === taskId) : undefined;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"camera" | "library" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function take(source: "camera" | "library") {
    setBusy(source);
    setError(null);
    try {
      if (await capture(source, task?.id ?? null, note.trim() || null)) router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }} keyboardShouldPersistTaps="handled">
      <View style={{ gap: space.xs }}>
        <Text style={type.heading}>{task ? `For stop ${task.sequence} · ${task.customerName}` : "Not linked to a stop"}</Text>
        <Text style={type.small}>
          Invoices, delivery notes, damage reports. The office reads the photo, files it with the right team, and you
          can see what it found under Documents.
        </Text>
      </View>

      <View style={styles.tips}>
        <Text style={type.label}>FOR A CLEAN READ</Text>
        <Text style={type.small}>• Lay the page flat, in good light{"\n"}• Fill the frame with the page{"\n"}• Hold steady until it focuses</Text>
      </View>

      <View style={{ gap: 6 }}>
        <Text style={type.label}>NOTE FOR THE OFFICE (OPTIONAL)</Text>
        <TextInput value={note} onChangeText={setNote} placeholder="e.g. handed over by the warehouse manager" placeholderTextColor={colors.ink3} style={styles.input} maxLength={1000} multiline accessibilityLabel="Note for the office" />
      </View>

      {error && <Notice tone="bad" icon="alert-circle">{error}</Notice>}
      <Button label="Take photo" icon="camera" onPress={() => take("camera")} busy={busy === "camera"} disabled={busy !== null} />
      <Button label="Choose from gallery" icon="images" variant="secondary" onPress={() => take("library")} busy={busy === "library"} disabled={busy !== null} />
      <Text style={[type.small, { textAlign: "center" }]}>No signal? The photo waits on this phone and uploads later.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  tips: { gap: 4, padding: space.md, backgroundColor: colors.muted, borderRadius: radius.md },
  input: { minHeight: 72, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: space.md, fontSize: 16, color: colors.ink, backgroundColor: colors.surface, textAlignVertical: "top" },
});
