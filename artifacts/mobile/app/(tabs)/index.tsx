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
import { Feather } from "@expo/vector-icons";
import { router } from "expo-router";
import { useColors } from "@/hooks/useColors";
import { useAuth } from "@/contexts/AuthContext";
import { NutrientRing } from "@/components/NutrientRing";
import {
  useGetDailyLogs,
  useGetPreferences,
  getGetDailyLogsQueryKey,
  getGetPreferencesQueryKey,
} from "@workspace/api-client-react";

function useTodayData() {
  const { token } = useAuth();
  const today = new Date().toISOString().split("T")[0];

  const logsQuery = useGetDailyLogs(
    { date: today },
    {
      query: {
        queryKey: getGetDailyLogsQueryKey({ date: today }),
        enabled: !!token,
        staleTime: 30_000,
      },
    },
  );

  const prefsQuery = useGetPreferences({
    query: {
      queryKey: getGetPreferencesQueryKey(),
      enabled: !!token,
      staleTime: 60_000,
    },
  });

  return { logsQuery, prefsQuery };
}

export default function HomeScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const { user, logout } = useAuth();
  const { logsQuery, prefsQuery } = useTodayData();

  const todayLog = logsQuery.data?.logs[0] ?? null;
  const thresholds = prefsQuery.data?.thresholds ?? logsQuery.data?.thresholds ?? null;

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

  const isLoading = logsQuery.isLoading || prefsQuery.isLoading;
  const hasError = logsQuery.isError || prefsQuery.isError;
  const isRefetching = logsQuery.isRefetching || prefsQuery.isRefetching;

  const onRefresh = useCallback(() => {
    logsQuery.refetch();
    prefsQuery.refetch();
  }, [logsQuery, prefsQuery]);

  const topPad = isWeb ? 67 : insets.top;
  const bottomPad = isWeb ? 34 + 84 : insets.bottom + 84;

  const ckdLabel = user?.ckd_stage ? `Kidney disease stage ${user.ckd_stage}` : "Kidney disease";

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
        <View style={{ flex: 1 }}>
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
        <TouchableOpacity onPress={logout} style={styles.logoutBtn} testID="logout-button" accessibilityRole="button" accessibilityLabel="Sign out">
          <Feather name="log-out" size={20} color={colors.mutedForeground} />
        </TouchableOpacity>
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>What you have eaten today</Text>
          {isLoading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
        </View>

        {hasError ? (
          <View style={styles.errorState}>
            <Feather name="wifi-off" size={24} color={colors.mutedForeground} />
            <Text style={[styles.errorText, { color: colors.foreground }]}>We could not load today's food. Check your connection and try again.</Text>
            <TouchableOpacity onPress={onRefresh} style={[styles.retryBtn, { borderColor: colors.border }]} accessibilityRole="button" accessibilityLabel="Try loading today's food again">
              <Text style={[styles.retryBtnText, { color: colors.primary }]}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View>
            <Text style={[styles.helperText, { color: colors.foreground }]}>These numbers show how much you have logged. Your daily limits may be different from someone else's.</Text>
            <View style={styles.ringsGrid}>
              {ringData.map((r) => (
                <View key={r.label} style={styles.ringCell}>
                  <NutrientRing {...r} size={100} strokeWidth={9} />
                </View>
              ))}
            </View>
            {ringData.map((r) => (
              <View key={`${r.label}-readable`} style={[styles.readableRow, { borderColor: colors.border }]}>
                <Text style={[styles.limitLabel, { color: colors.foreground }]}>{r.label}</Text>
                <Text style={[styles.limitValue, { color: colors.foreground }]}>{Math.round(r.value).toLocaleString()} of {Math.round(r.max).toLocaleString()} {r.unit === "mg" ? "milligrams" : "grams"}</Text>
              </View>
            ))}
          </View>
        )}

        {!isLoading && !hasError && todayLog === null && (
          <View style={[styles.noLogBanner, { backgroundColor: colors.secondary }]}>
            <Feather name="info" size={20} color={colors.primary} accessibilityElementsHidden />
            <Text style={[styles.noLogText, { color: colors.primary }]}>
              No food added yet today. Choose Add food below to get started.
            </Text>
          </View>
        )}
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>What would you like to do?</Text>
        <View style={styles.quickActions}>
          <QuickActionBtn icon="search" label="Check a food" color={colors.primary} bgColor={colors.secondary} onPress={() => router.push("/(tabs)/food")} />
          <QuickActionBtn icon="plus-circle" label="Add food" color={colors.primary} bgColor={colors.secondary} onPress={() => router.push("/(tabs)/log")} />
          <QuickActionBtn icon="book-open" label="Meal ideas" color={colors.primary} bgColor={colors.secondary} onPress={() => router.push("/(tabs)/meals")} />
          <QuickActionBtn icon="activity" label="Lab results" color={colors.primary} bgColor={colors.secondary} onPress={() => router.push("/(tabs)/labs")} />
        </View>
      </View>

      {thresholds && (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Your daily limits</Text>
          <Text style={[styles.helperText, { color: colors.foreground }]}>Your care team sets these limits for you.</Text>
          <View style={styles.limitsList}>
            {thresholds.potassium_mg_max && <LimitRow label="Potassium" value={`${thresholds.potassium_mg_max.toLocaleString()} milligrams`} color={colors.potassium} />}
            {thresholds.sodium_mg_max && <LimitRow label="Sodium" value={`${thresholds.sodium_mg_max.toLocaleString()} milligrams`} color={colors.sodium} />}
            {thresholds.phosphorus_mg_max && <LimitRow label="Phosphorus" value={`${thresholds.phosphorus_mg_max.toLocaleString()} milligrams`} color={colors.phosphorus} />}
            {thresholds.protein_g_max && <LimitRow label="Protein" value={`${Math.round(thresholds.protein_g_max)} grams`} color={colors.protein} />}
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
    <TouchableOpacity style={styles.quickActionBtn} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <View style={[styles.quickActionIcon, { backgroundColor: bgColor }]}>
        <Feather name={icon} size={20} color={color} />
      </View>
      <Text style={[styles.quickActionLabel, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function LimitRow({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={styles.limitRow}>
      <View style={[styles.limitDot, { backgroundColor: color }]} />
      <Text style={[styles.limitLabel, { color }]}>{label}</Text>
      <Text style={[styles.limitValue, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", paddingHorizontal: 20, marginBottom: 20 },
  greeting: { fontSize: 16, fontFamily: "Rubik_400Regular", marginBottom: 4 },
  userName: { fontSize: 28, fontFamily: "Rubik_700Bold", marginBottom: 8 },
  stageBadge: { alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16 },
  stageBadgeText: { fontSize: 16, fontFamily: "Rubik_600SemiBold" },
  logoutBtn: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  card: {
    marginHorizontal: 20, marginBottom: 16, borderRadius: 20, borderWidth: 1, padding: 20,
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 6, elevation: 1,
  },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 20 },
  cardTitle: { fontSize: 22, fontFamily: "Rubik_600SemiBold", flexShrink: 1 },
  helperText: { fontSize: 16, lineHeight: 24, fontFamily: "Rubik_400Regular", marginTop: 10 },
  ringsGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", paddingVertical: 8, rowGap: 16 },
  ringCell: { width: "50%", alignItems: "center", minHeight: 122 },
  readableRow: { borderTopWidth: 1, paddingVertical: 12, gap: 4 },
  errorState: { alignItems: "center", paddingVertical: 24, gap: 10 },
  errorText: { fontSize: 16, lineHeight: 24, fontFamily: "Rubik_400Regular", textAlign: "center" },
  retryBtn: { paddingHorizontal: 20, minHeight: 48, justifyContent: "center", borderRadius: 20, borderWidth: 1 },
  retryBtnText: { fontSize: 17, fontFamily: "Rubik_500Medium" },
  noLogBanner: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12, padding: 12, borderRadius: 10 },
  noLogText: { fontSize: 16, lineHeight: 24, fontFamily: "Rubik_400Regular", flex: 1 },
  quickActions: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 16 },
  quickActionBtn: { width: "47%", minHeight: 84, alignItems: "center", justifyContent: "center", gap: 8 },
  quickActionIcon: { width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  quickActionLabel: { fontSize: 16, fontFamily: "Rubik_500Medium", textAlign: "center" },
  limitsList: { marginTop: 12, gap: 10 },
  limitRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, paddingVertical: 6 },
  limitDot: { width: 8, height: 8, borderRadius: 4 },
  limitLabel: { fontSize: 16, fontFamily: "Rubik_400Regular" },
  limitValue: { fontSize: 16, fontFamily: "Rubik_600SemiBold", flexShrink: 1 },
});
