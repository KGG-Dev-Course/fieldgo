import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Notice } from "@/components/ui";
import { useApp } from "@/lib/app-context";
import { colors, radius, space, type } from "@/lib/theme";

export default function Login() {
  const { signIn } = useApp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <View style={styles.logo}><Text style={styles.logoText}>FG</Text></View>
            <Text style={type.title}>FieldGo</Text>
            <Text style={type.small}>Your route, stop updates and documents. Works without signal.</Text>
          </View>

          <View style={{ gap: space.md }}>
            <View style={{ gap: 6 }}>
              <Text style={type.label}>EMAIL</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                textContentType="username"
                accessibilityLabel="Email"
                style={styles.input}
                placeholder="you@company.com"
                placeholderTextColor={colors.ink3}
              />
            </View>
            <View style={{ gap: 6 }}>
              <Text style={type.label}>PASSWORD</Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete="password"
                textContentType="password"
                accessibilityLabel="Password"
                style={styles.input}
                onSubmitEditing={submit}
                returnKeyType="go"
              />
            </View>
            {error && <Notice tone="bad" icon="alert-circle">{error}</Notice>}
            <Button label="Sign in" onPress={submit} busy={busy} disabled={!email || !password} />
          </View>

          <View style={styles.demo}>
            <Text style={type.label}>DEMO ACCOUNT (FICTIONAL DATA)</Text>
            <Text style={type.small} selectable>driver@clienthub.example / demo-driver</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.xl, gap: space.xl, flexGrow: 1, justifyContent: "center" },
  brand: { gap: space.sm },
  logo: { width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center", marginBottom: space.sm },
  logoText: { color: colors.primaryInk, fontSize: 20, fontWeight: "800" },
  input: { minHeight: 52, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: space.lg, fontSize: 17, backgroundColor: colors.surface, color: colors.ink },
  demo: { gap: 4, padding: space.md, borderRadius: radius.md, backgroundColor: colors.muted },
});
