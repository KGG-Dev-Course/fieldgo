import Ionicons from "@expo/vector-icons/Ionicons";
import { Tabs } from "expo-router";
import { useApp } from "@/lib/app-context";
import { colors } from "@/lib/theme";

export default function TabsLayout() {
  const { tasks, documents } = useApp();
  const open = tasks.filter((t) => t.displayState === "open").length;
  const queued = documents.filter((d) => d.state !== "submitted").length;
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.ink3,
        tabBarLabelStyle: { fontSize: 12, fontWeight: "600" },
        headerTitleStyle: { color: colors.ink, fontWeight: "700" },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Route",
          headerTitle: "Today's route",
          tabBarIcon: ({ color, size }) => <Ionicons name="navigate" color={color as string} size={size} />,
          ...(open ? { tabBarBadge: open } : {}),
        }}
      />
      <Tabs.Screen
        name="documents"
        options={{
          title: "Documents",
          tabBarIcon: ({ color, size }) => <Ionicons name="document-text" color={color as string} size={size} />,
          ...(queued ? { tabBarBadge: queued } : {}),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: "Account", tabBarIcon: ({ color, size }) => <Ionicons name="person-circle" color={color as string} size={size} /> }}
      />
    </Tabs>
  );
}
