import React, { useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { Feather } from "@expo/vector-icons";
import { router } from "expo-router";
import { useColors } from "@/hooks/useColors";
import { useAuth } from "@/contexts/AuthContext";
import { NutrientRing } from "@/components/NutrientRing";

interface DailyLog {
  log_id: string;
  log_date: string;
  total_calories?: number;
  total_protein_g?: number;
  total_potassium_mg?: number;
  total_sodium_mg?: number;
  total_phosphorus_mg?: number;
  total_fluid_ml?: number;
}

interface Thresholds {
  protein_g_max?: number;
  potassium_mg_max?: number;
  sodium_mg_max?: number;
  phosphorus_mg_max?: number;
  fluid_ml_max?: number;
  calories_max?: number;
}

function useDailyLog() {
  const { token } = useAuth();
  const today = new Date().toISOString().split("T")[0];
  const baseUrl = `https://${process.env.EXPO_PUBLIC_DOMAIN}`;

  return useQuery<{ logs: DailyLog[]; thresholds: Thresholds | null }>({
    queryKey: ["daily-log", today],
    queryFn: async () => {
      const res = await fetch(`${baseUrl}/api/logs/daily?date=${today}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to fetch logs");
      return res.json();
    },
    enabled: !!token,
    staleTime: 30_000,
  });
}

export default function HomeScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const { user, logout } = useAuth();
  const { data, isLoading, error, refetch, isRefetching } = useDailyLog();

  const todayLog = data?.logs[0] ?? null;
  const thresholds = data?.thresholds ?? null;

  const today = new Date();
  const dayName = today.toLocaleDateString("en-US", { weekday: "long" });
  const dateStr = today.toLocaleDateString("en-US", { month: "long", day: "numeric" });

  const ringData = [
    {
      label: "Potassium",
      value: todayLog?.total_potassium_mg ?? 0,
      max: thresholds?.potassium_mg_max ?? 2500,
      unit: "mg",
      color: colors.potassium,
    },
    {
      label: "Sodium",
      value: todayLog?.total_sodium_mg ?? 0,
      max: thresholds?.sodium_mg_max ?? 2300,
      unit: "mg",
      color: colors.sodium,
    },
    {
      label: "Phosphorus",
      value: todayLog?.total_phosphorus_mg ?? 0,
      max: thresholds?.phosphorus_mg_max ?? 900,
      unit: "mg",
      color: colors.phosphorus,
    },
    {
      label: "Protein",
      value: todayLog?.total_protein_g ?? 0,
      max: thresholds?.protein_g_max ?? 50,
      unit: "g",
      color: colors.protein,
    },
  ];

  const onRefresh = useCallback(() => { refetch(); }, [refetch]);

  const topPad = isWeb ? 67 : insets.top;
  const bottomPad = isWeb ? 34 + 84 : insets.bottom + 84;

  const ckdLabel = user?.ckd_stage ? `CKD Stage ${user.ckd_stage}` : "CKD";

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingTop: topPad + 16, paddingBottom: bottomPad }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={isRefetching}
          onRefresh={onRefresh}
          tintColor={colors.primary}
        />
      }
    >
      <View style={styles.header}>
        <View>
          <Text style={[styles.greeting, { color: colors.mutedForeground }]}>
            {dayName}, {dateStr}
          </Text>
          <Text style={[styles.userName, { color: colors.foreground }]}>
            Hi, {user?.username?.split(" ")[0] ?? "there"}
          </Text>
          <View style={[styles.stageBadge, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.stageBadgeText, { color: colors.primary }]}>{ckdLabel}</Text>
          </View>
        </View>
        <TouchableOpacity onPress={logout} style={styles.logoutBtn} testID="logout-button">
          <Feather name="log-out" size={20} color={colors.mutedForeground} />
        </TouchableOpacity>
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Today's Nutrients</Text>
          {isLoading ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : null}
        </View>

        {error ? (
          <View style={styles.errorState}>
            <Feather name="wifi-off" size={24} color={colors.mutedForeground} />
            <Text style={[styles.errorText, { color: colors.mutedForeground }]}>Could not load data</Text>
            <TouchableOpacity onPress={() => refetch()} style={[styles.retryBtn, { borderColor: colors.border }]}>
              <Text style={[styles.retryBtnText, { color: colors.primary }]}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.ringsGrid}>
            {ringData.map((r) => (
              <NutrientRing key={r.label} {...r} size={90} strokeWidth={9} />
            ))}
          </View>
        )}

        {!isLoading && !error && todayLog === null && (
          <View style={[styles.noLogBanner, { backgroundColor: colors.secondary }]}>
            <Feather name="info" size={14} color={colors.primary} />
            <Text style={[styles.noLogText, { color: colors.primary }]}>
              No food logged today. Tap Log to add meals.
            </Text>
          </View>
        )}
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>Quick Actions</Text>
        <View style={styles.quickActions}>
          <QuickActionBtn
            icon="search"
            label="Check Food"
            color={colors.primary}
            bgColor={colors.secondary}
            onPress={() => router.push("/(tabs)/food")}
          />
          <QuickActionBtn
            icon="plus-circle"
            label="Log Meal"
            color={colors.success}
            bgColor="#d1fae5"
            onPress={() => router.push("/(tabs)/log")}
          />
          <QuickActionBtn
            icon="book-open"
            label="Meal Ideas"
            color={colors.warning}
            bgColor="#fef3c7"
            onPress={() => router.push("/(tabs)/meals")}
          />
          <QuickActionBtn
            icon="activity"
            label="Lab Results"
            color={colors.phosphorus}
            bgColor="#fee2e2"
            onPress={() => router.push("/(tabs)/labs")}
          />
        </View>
      </View>

      {thresholds && (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Your Daily Limits</Text>
          <View style={styles.limitsList}>
            {thresholds.potassium_mg_max && (
              <LimitRow label="Potassium" value={`${thresholds.potassium_mg_max} mg`} color={colors.potassium} />
            )}
            {thresholds.sodium_mg_max && (
              <LimitRow label="Sodium" value={`${thresholds.sodium_mg_max} mg`} color={colors.sodium} />
            )}
            {thresholds.phosphorus_mg_max && (
              <LimitRow label="Phosphorus" value={`${thresholds.phosphorus_mg_max} mg`} color={colors.phosphorus} />
            )}
            {thresholds.protein_g_max && (
              <LimitRow label="Protein" value={`${Math.round(thresholds.protein_g_max)} g`} color={colors.protein} />
            )}
          </View>
        </View>
      )}
    </ScrollView>
  );
}

function QuickActionBtn({
  icon, label, color, bgColor, onPress,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  color: string;
  bgColor: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.quickActionBtn} onPress={onPress}>
      <View style={[styles.quickActionIcon, { backgroundColor: bgColor }]}>
        <Feather name={icon} size={20} color={color} />
      </View>
      <Text style={[styles.quickActionLabel, { color: "#64748b" }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function LimitRow({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={styles.limitRow}>
      <View style={[styles.limitDot, { backgroundColor: color }]} />
      <Text style={[styles.limitLabel, { color: "#64748b" }]}>{label}</Text>
      <Text style={[styles.limitValue, { color: "#0f2027" }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  greeting: { fontSize: 13, fontFamily: "Rubik_400Regular", marginBottom: 2 },
  userName: { fontSize: 24, fontFamily: "Rubik_700Bold", marginBottom: 6 },
  stageBadge: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 3, borderRadius: 20 },
  stageBadgeText: { fontSize: 12, fontFamily: "Rubik_600SemiBold" },
  logoutBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  card: {
    marginHorizontal: 20,
    marginBottom: 16,
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 20 },
  cardTitle: { fontSize: 17, fontFamily: "Rubik_600SemiBold" },
  ringsGrid: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingVertical: 8,
  },
  errorState: { alignItems: "center", paddingVertical: 24, gap: 10 },
  errorText: { fontSize: 14, fontFamily: "Rubik_400Regular" },
  retryBtn: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
  retryBtnText: { fontSize: 14, fontFamily: "Rubik_500Medium" },
  noLogBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
    padding: 12,
    borderRadius: 10,
  },
  noLogText: { fontSize: 13, fontFamily: "Rubik_400Regular", flex: 1 },
  quickActions: { flexDirection: "row", justifyContent: "space-around", marginTop: 12 },
  quickActionBtn: { alignItems: "center", gap: 8 },
  quickActionIcon: { width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  quickActionLabel: { fontSize: 11, fontFamily: "Rubik_500Medium", textAlign: "center" },
  limitsList: { marginTop: 12, gap: 10 },
  limitRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  limitDot: { width: 8, height: 8, borderRadius: 4 },
  limitLabel: { flex: 1, fontSize: 14, fontFamily: "Rubik_400Regular" },
  limitValue: { fontSize: 14, fontFamily: "Rubik_600SemiBold" },
});
