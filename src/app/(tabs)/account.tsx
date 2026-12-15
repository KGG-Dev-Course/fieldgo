import { Alert, ScrollView, Text, View } from "react-native";
import { Button, Card, Row } from "@/components/ui";
import { useApp } from "@/lib/app-context";
import { formatAgo } from "@/lib/format";
import { API_URL } from "@/lib/platform";
import { space, type } from "@/lib/theme";

export default function Account() {
  const { session, sync, syncNow, signOut } = useApp();
  if (!session) return null;

  function confirmSignOut() {
    const unsent = sync.pending + sync.failed;
    Alert.alert(
      "Sign out?",
      unsent
        ? `${unsent} update${unsent === 1 ? " has" : "s have"} not reached the office yet and will be lost. Sync first if you can.`
        : "Your route and photos will be removed from this phone.",
      [{ text: "Cancel", style: "cancel" }, { text: "Sign out", style: "destructive", onPress: () => void signOut() }],
    );
  }

  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
      <View style={{ gap: 2, marginBottom: space.sm }}>
        <Text style={type.title}>{session.user.name}</Text>
        <Text style={type.small}>{session.user.depot}</Text>
      </View>
      <Card>
        <Text style={type.heading}>Sync</Text>
        <Row label="Connection" value={sync.online ? "Online" : "Offline"} />
        <Row label="Waiting to sync" value={String(sync.pending)} />
        <Row label="Not accepted" value={String(sync.failed)} />
        <Row label="Last synced" value={sync.lastSyncAt ? formatAgo(sync.lastSyncAt) : "Never"} />
        <Button label="Sync now" icon="sync" variant="secondary" onPress={() => void syncNow()} busy={sync.syncing} />
      </Card>
      <Card>
        <Text style={type.heading}>Session</Text>
        <Row label="Email" value={session.user.email} />
        <Row label="Signed in until" value={new Date(session.expiresAt).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })} />
        <Row label="Server" value={API_URL.replace(/^https?:\/\//, "")} />
      </Card>
      <Button label="Sign out" icon="log-out-outline" variant="danger" onPress={confirmSignOut} />
    </ScrollView>
  );
}
