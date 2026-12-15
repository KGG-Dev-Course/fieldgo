import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { FlatList, Image, StyleSheet, Text, View } from "react-native";
import { SyncBanner } from "@/components/sync-banner";
import { Button, Empty, type IconName } from "@/components/ui";
import { REQUEST_TYPE_LABELS } from "@/core/contracts";
import type { DocumentView } from "@/core/store";
import { useApp } from "@/lib/app-context";
import { formatAgo, formatMoney } from "@/lib/format";
import { colors, radius, space, type } from "@/lib/theme";

export default function Documents() {
  const { documents } = useApp();
  return (
    <View style={{ flex: 1 }}>
      <SyncBanner />
      <FlatList
        data={documents}
        keyExtractor={(d) => d.clientId}
        contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: 40 }}
        ListHeaderComponent={<View style={{ marginBottom: space.sm }}><Button label="Photograph a document" icon="camera" onPress={() => router.push("/capture")} /></View>}
        ListEmptyComponent={<Empty icon="document-text-outline" title="No documents yet" body="Photograph invoices or delivery notes and the office reads them for you." />}
        renderItem={({ item }) => <DocumentCard doc={item} />}
      />
    </View>
  );
}

const STATUS: Record<string, { icon: IconName; ink: string; bg: string; text: string }> = {
  queued: { icon: "cloud-upload-outline", ink: colors.ink2, bg: colors.muted, text: "Waiting to upload" },
  failed: { icon: "warning", ink: colors.bad, bg: colors.badSoft, text: "Not sent" },
  routed: { icon: "checkmark-circle", ink: colors.good, bg: colors.goodSoft, text: "Filed" },
  needs_review: { icon: "eye-outline", ink: colors.warn, bg: colors.warnSoft, text: "Being checked by the office" },
  rejected: { icon: "close-circle", ink: colors.bad, bg: colors.badSoft, text: "Rejected" },
};

function DocumentCard({ doc }: { doc: DocumentView }) {
  const { dismiss } = useApp();
  const s = doc.server;
  const status = STATUS[doc.state === "submitted" && s ? s.status : doc.state]!;
  return (
    <View style={styles.card}>
      <Image source={{ uri: doc.fileUri }} style={styles.thumb} accessibilityIgnoresInvertColors accessibilityLabel="Document photo" />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={[styles.pill, { backgroundColor: status.bg }]}>
          <Ionicons name={status.icon} size={14} color={status.ink} />
          <Text style={[styles.pillText, { color: status.ink }]}>{status.text}</Text>
        </View>
        {s ? (
          <>
            <Text style={type.heading} numberOfLines={1}>
              {REQUEST_TYPE_LABELS[s.requestType] ?? s.requestType}
              {s.amount != null ? ` · ${formatMoney(s.amount, s.currency)}` : ""}
            </Text>
            {s.vendor && <Text style={type.small} numberOfLines={1}>{s.vendor}</Text>}
            {s.team && s.status === "routed" && <Text style={type.small} numberOfLines={1}>Sent to {s.team}</Text>}
            {s.status !== "routed" && s.issues[0] && <Text style={type.small} numberOfLines={2}>{s.issues[0]}</Text>}
            <Text style={[type.small, { color: colors.ink3 }]}>{s.ticketId} · {formatAgo(doc.createdAt)}</Text>
          </>
        ) : (
          <>
            <Text style={type.body} numberOfLines={2}>{doc.note ?? "Document photo"}</Text>
            <Text style={[type.small, { color: colors.ink3 }]}>
              Taken {formatAgo(doc.createdAt)}
              {doc.attempts > 0 && doc.state === "queued" ? ` · tried ${doc.attempts}×` : ""}
            </Text>
            {doc.state === "failed" && (
              <>
                <Text style={[type.small, { color: colors.bad }]}>{doc.error}</Text>
                <Button label="Remove" variant="quiet" icon="trash-outline" onPress={() => void dismiss(doc.clientId)} />
              </>
            )}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", gap: space.md, padding: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, marginBottom: space.sm },
  thumb: { width: 72, height: 96, borderRadius: radius.sm, backgroundColor: colors.muted },
  pill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, alignSelf: "flex-start" },
  pillText: { fontSize: 13, fontWeight: "600" },
});
