import React, { useState, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Modal,
  Animated as RNAnimated,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useMutation } from "@tanstack/react-query";
import { useColors } from "@/hooks/useColors";
import { apiFetch } from "@/lib/apiClient";
import { FoodResultCard, type FoodCheckResult } from "@/components/FoodResultCard";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { router } from "expo-router";

const RECENT_SUGGESTIONS = [
  "Apple", "Chicken", "White rice", "Banana", "Spinach",
  "Salmon", "Egg white", "Potato", "Avocado",
];

function SkeletonBlock({ height, widthPct, color }: { height: number; widthPct?: number; color: string }) {
  const opacity = useRef(new RNAnimated.Value(0.4)).current;

  React.useEffect(() => {
    const anim = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        RNAnimated.timing(opacity, { toValue: 0.4, duration: 700, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, []);

  return (
    <RNAnimated.View
      style={{
        height,
        width: widthPct != null ? `${widthPct}%` : "100%",
        borderRadius: 8,
        backgroundColor: color,
        opacity,
        marginBottom: 10,
      }}
    />
  );
}

export default function FoodCheckerScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const topPad = isWeb ? 67 : insets.top;
  const bottomPad = isWeb ? 34 + 84 : insets.bottom + 84;

  const [foodInput, setFoodInput] = useState("");
  const [quantityInput, setQuantityInput] = useState("100");
  const [result, setResult] = useState<FoodCheckResult | null>(null);
  const [showResult, setShowResult] = useState(false);

  const voiceInput = useVoiceInput((text) => {
    setFoodInput(text);
    if (text.trim()) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      handleCheck(text, Number(quantityInput) || 100);
    }
  });

  const checkMutation = useMutation({
    mutationFn: (params: { food_name: string; quantity_g: number }) =>
      apiFetch<FoodCheckResult>("/api/food/check", {
        method: "POST",
        body: JSON.stringify(params),
      }),
    onSuccess: (data) => {
      setResult(data);
      setShowResult(true);
      Haptics.notificationAsync(
        data.safety_rating === "Green"
          ? Haptics.NotificationFeedbackType.Success
          : data.safety_rating === "Yellow"
          ? Haptics.NotificationFeedbackType.Warning
          : Haptics.NotificationFeedbackType.Error
      );
    },
  });

  function handleCheck(food?: string, qty?: number) {
    const name = (food ?? foodInput).trim();
    const quantity = qty ?? (Number(quantityInput) || 100);
    if (!name) return;
    checkMutation.mutate({ food_name: name, quantity_g: quantity });
  }

  function handleSuggestion(food: string) {
    setFoodInput(food);
    handleCheck(food, Number(quantityInput) || 100);
  }

  const isBusy = checkMutation.isPending;

  return (
    <KeyboardAvoidingView
      style={[styles.outer, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View style={[styles.container, { paddingTop: topPad + 16, paddingBottom: bottomPad }]}>
        <View style={styles.headerRow}>
          <View>
            <Text style={[styles.title, { color: colors.foreground }]}>Food Checker</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Is it safe for your CKD diet?</Text>
          </View>
          <View style={[styles.trafficBadge, { backgroundColor: colors.secondary }]}>
            <View style={[styles.dot, { backgroundColor: "#10b981" }]} />
            <View style={[styles.dot, { backgroundColor: "#f59e0b" }]} />
            <View style={[styles.dot, { backgroundColor: "#ef4444" }]} />
          </View>
        </View>

        <View style={[styles.searchCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.inputRow, { borderColor: colors.border }]}>
            <Feather name="search" size={18} color={colors.mutedForeground} style={{ marginRight: 8 }} />
            <TextInput
              style={[styles.input, { color: colors.foreground }]}
              value={foodInput}
              onChangeText={setFoodInput}
              placeholder="Enter a food name..."
              placeholderTextColor={colors.mutedForeground}
              returnKeyType="search"
              onSubmitEditing={() => handleCheck()}
              editable={!isBusy}
            />
            {foodInput.length > 0 && (
              <TouchableOpacity onPress={() => setFoodInput("")} style={{ padding: 4 }}>
                <Feather name="x" size={16} color={colors.mutedForeground} />
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.qtyRow}>
            <Text style={[styles.qtyLabel, { color: colors.mutedForeground }]}>Portion (g):</Text>
            <View style={[styles.qtyInput, { borderColor: colors.border }]}>
              <TextInput
                style={[styles.qtyText, { color: colors.foreground }]}
                value={quantityInput}
                onChangeText={setQuantityInput}
                keyboardType="numeric"
                selectTextOnFocus
                editable={!isBusy}
              />
            </View>

            {voiceInput.isSupported && (
              <TouchableOpacity
                style={[
                  styles.micBtn,
                  {
                    backgroundColor: voiceInput.state === "listening" ? "#ef4444" : colors.secondary,
                    borderColor: voiceInput.state === "listening" ? "#ef4444" : colors.border,
                  },
                ]}
                onPress={async () => {
                  if (voiceInput.state === "listening") {
                    await voiceInput.stop();
                  } else {
                    await voiceInput.start();
                  }
                }}
                disabled={isBusy}
              >
                <Feather
                  name="mic"
                  size={18}
                  color={voiceInput.state === "listening" ? "#ffffff" : colors.primary}
                />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.checkBtn, { backgroundColor: colors.primary, opacity: isBusy ? 0.7 : 1 }]}
              onPress={() => handleCheck()}
              disabled={isBusy || !foodInput.trim()}
              testID="food-check-button"
            >
              {isBusy ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.checkBtnText}>Check</Text>
              )}
            </TouchableOpacity>
          </View>

          {voiceInput.state === "listening" && (
            <View style={[styles.listeningBanner, { backgroundColor: "#fef2f2" }]}>
              <Feather name="mic" size={13} color="#ef4444" />
              <Text style={[styles.listeningText, { color: "#dc2626" }]}>Listening... speak clearly</Text>
            </View>
          )}
          {voiceInput.state === "error" && (
            <Text style={[styles.errorHint, { color: colors.mutedForeground }]}>
              Voice not supported on this browser. Type a food name instead.
            </Text>
          )}
        </View>

        {isBusy ? (
          <View style={[styles.skeletonCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <SkeletonBlock height={100} color={colors.border} />
            <SkeletonBlock height={16} widthPct={60} color={colors.border} />
            <SkeletonBlock height={12} color={colors.border} />
            <SkeletonBlock height={12} widthPct={80} color={colors.border} />
          </View>
        ) : checkMutation.isError ? (
          <View style={[styles.errorCard, { backgroundColor: "#fef2f2", borderColor: "#fecaca" }]}>
            <Feather name="alert-circle" size={20} color="#ef4444" />
            <Text style={styles.errorCardText}>
              {checkMutation.error instanceof Error ? checkMutation.error.message : "Could not check this food. Please try again."}
            </Text>
          </View>
        ) : (
          <View style={styles.suggestionsSection}>
            <Text style={[styles.suggestionsLabel, { color: colors.mutedForeground }]}>Try these foods:</Text>
            <View style={styles.suggestions}>
              {RECENT_SUGGESTIONS.map((s) => (
                <TouchableOpacity
                  key={s}
                  style={[styles.suggestionChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={() => handleSuggestion(s)}
                >
                  <Text style={[styles.suggestionText, { color: colors.foreground }]}>{s}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
      </View>

      <Modal visible={showResult} animationType="slide" presentationStyle="pageSheet">
        {result && (
          <FoodResultCard
            result={result}
            onDismiss={() => {
              setShowResult(false);
              setFoodInput("");
            }}
            onLogFood={() => {
              setShowResult(false);
              if (result) {
                const nb = result.nutrient_breakdown;
                router.push({
                  pathname: "/(tabs)/log",
                  params: {
                    prefill_food: result.food_name,
                    prefill_qty: String(result.quantity_g ?? 100),
                    prefill_cal: nb?.calories != null ? String(nb.calories) : "",
                    prefill_k: nb?.potassium_mg != null ? String(nb.potassium_mg) : "",
                    prefill_na: nb?.sodium_mg != null ? String(nb.sodium_mg) : "",
                    prefill_p: nb?.phosphorus_mg != null ? String(nb.phosphorus_mg) : "",
                    prefill_protein: nb?.protein_g != null ? String(nb.protein_g) : "",
                    prefill_fluid: nb?.fluid_ml != null ? String(nb.fluid_ml) : "",
                  },
                });
              } else {
                router.push("/(tabs)/log");
              }
            }}
          />
        )}
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  container: { flex: 1, paddingHorizontal: 20 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 },
  title: { fontSize: 26, fontFamily: "Rubik_700Bold" },
  subtitle: { fontSize: 14, fontFamily: "Rubik_400Regular", marginTop: 2 },
  trafficBadge: { flexDirection: "row", gap: 4, alignItems: "center", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  searchCard: {
    borderRadius: 20, borderWidth: 1, padding: 16, marginBottom: 20,
    shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2,
  },
  inputRow: { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 14, height: 52, marginBottom: 12 },
  input: { flex: 1, fontSize: 16, fontFamily: "Rubik_400Regular" },
  qtyRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  qtyLabel: { fontSize: 13, fontFamily: "Rubik_400Regular" },
  qtyInput: { borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 10, height: 40, minWidth: 64, alignItems: "center", justifyContent: "center" },
  qtyText: { fontSize: 14, fontFamily: "Rubik_500Medium", textAlign: "center" },
  micBtn: { width: 40, height: 40, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  checkBtn: { flex: 1, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  checkBtnText: { color: "#ffffff", fontSize: 15, fontFamily: "Rubik_600SemiBold" },
  listeningBanner: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10, padding: 8, borderRadius: 8 },
  listeningText: { fontSize: 13, fontFamily: "Rubik_500Medium" },
  errorHint: { fontSize: 12, fontFamily: "Rubik_400Regular", marginTop: 8, textAlign: "center" },
  skeletonCard: { borderRadius: 20, borderWidth: 1, padding: 20 },
  errorCard: { flexDirection: "row", gap: 10, alignItems: "center", borderRadius: 14, borderWidth: 1, padding: 16 },
  errorCardText: { flex: 1, fontSize: 14, fontFamily: "Rubik_400Regular", color: "#dc2626", lineHeight: 20 },
  suggestionsSection: { flex: 1 },
  suggestionsLabel: { fontSize: 13, fontFamily: "Rubik_500Medium", marginBottom: 10 },
  suggestions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  suggestionChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
  suggestionText: { fontSize: 13, fontFamily: "Rubik_500Medium" },
});
