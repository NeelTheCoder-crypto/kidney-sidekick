import React, { useState, useCallback, useRef, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  RefreshControl,
  Platform,
  Alert,
  Animated as RNAnimated,
  Pressable,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, router } from "expo-router";
import { useColors } from "@/hooks/useColors";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch } from "@/lib/apiClient";
import { NutrientBar } from "@/components/NutrientBar";
import { NutrientRing } from "@/components/NutrientRing";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { formatServingDisplay } from "@/lib/servingLabel";

type MealType = "breakfast" | "lunch" | "dinner" | "snack";

const MEAL_TYPES: {
  value: MealType;
  label: string;
  icon: keyof typeof Feather.glyphMap;
  color: string;
}[] = [
  { value: "breakfast", label: "Breakfast", icon: "sunrise", color: "#f59e0b" },
  { value: "lunch", label: "Lunch", icon: "sun", color: "#10b981" },
  { value: "dinner", label: "Dinner", icon: "sunset", color: "#8b5cf6" },
  { value: "snack", label: "Snack", icon: "coffee", color: "#0891b2" },
];

interface LoggedFood {
  logged_food_id: string;
  log_id: string;
  food_name: string;
  meal_type: MealType;
  servings?: number | null;
  serving_label?: string | null;
  calories?: number | null;
  protein_g?: number | null;
  potassium_mg?: number | null;
  sodium_mg?: number | null;
  phosphorus_mg?: number | null;
  fluid_ml?: number | null;
}

interface DailyLog {
  log_id: string;
  log_date: string;
  total_calories?: number | null;
  total_protein_g?: number | null;
  total_potassium_mg?: number | null;
  total_sodium_mg?: number | null;
  total_phosphorus_mg?: number | null;
  total_fluid_ml?: number | null;
  foods: LoggedFood[];
}

interface Thresholds {
  protein_g_max?: number | null;
  potassium_mg_max?: number | null;
  sodium_mg_max?: number | null;
  phosphorus_mg_max?: number | null;
  fluid_ml_max?: number | null;
  calories_max?: number | null;
}

interface QueryData {
  logs: DailyLog[];
  thresholds: Thresholds | null;
}

function parseVoicePhrase(text: string): Partial<{ food_name: string; servings: string; meal_type: MealType }> {
  const lower = text.toLowerCase();
  let meal_type: MealType | undefined;
  if (lower.includes("breakfast")) meal_type = "breakfast";
  else if (lower.includes("lunch")) meal_type = "lunch";
  else if (lower.includes("dinner")) meal_type = "dinner";
  else if (lower.includes("snack")) meal_type = "snack";

  const servingsMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:serving|servings|portion|portions)\b/);
  const halfMatch = lower.match(/\bhalf\s+(?:a\s+)?serving\b/);
  let servings: string | undefined;
  if (servingsMatch) {
    servings = servingsMatch[1];
  } else if (halfMatch) {
    servings = "0.5";
  }

  const forMatch = text.match(/(?:of|had|ate|eating|eaten)\s+(?:some\s+)?(?:\d+(?:\.\d+)?\s+(?:serving|servings|portion|portions)\s+of\s+)?(.+?)(?:\s+for\s+|\s+at\s+|$)/i);
  let food_name = forMatch ? forMatch[1].trim() : undefined;
  if (food_name) {
    food_name = food_name.replace(/\s*for\s+(breakfast|lunch|dinner|snack).*$/i, "").trim();
    food_name = food_name.replace(/\s*at\s+(breakfast|lunch|dinner|snack).*$/i, "").trim();
    food_name = food_name.replace(/^\d+(?:\.\d+)?\s+(?:serving|servings|portion|portions)\s+of\s+/i, "").trim();
    food_name = food_name.replace(/^(?:half\s+(?:a\s+)?|a\s+)(?:serving|portion)\s+of\s+/i, "").trim();
    if (!food_name) food_name = undefined;
  }

  return { food_name, servings, meal_type };
}

interface AddFoodFormProps {
  onClose: () => void;
  onSubmit: (data: AddFoodData) => void;
  isLoading: boolean;
  prefill?: Partial<{ food_name: string; servings: string; meal_type: MealType; checkedNutrients: Partial<AddFoodData> }>;
  colors: ReturnType<typeof useColors>;
}

interface AddFoodData {
  food_name: string;
  servings: number;
  meal_type: MealType;
  calories?: number;
  protein_g?: number;
  potassium_mg?: number;
  sodium_mg?: number;
  phosphorus_mg?: number;
  fluid_ml?: number;
}

function AddFoodForm({ onClose, onSubmit, isLoading, prefill, colors }: AddFoodFormProps) {
  const [foodName, setFoodName] = useState(prefill?.food_name ?? "");
  const [servings, setServings] = useState(Number(prefill?.servings) || 1);
  const [mealType, setMealType] = useState<MealType>(prefill?.meal_type ?? "lunch");
  const [checking, setChecking] = useState(false);
  const [checkedNutrients, setCheckedNutrients] = useState<Partial<AddFoodData> | null>(
    prefill?.checkedNutrients ?? null
  );
  const [checkError, setCheckError] = useState<string | null>(null);

  async function lookupNutrients() {
    if (!foodName.trim()) return;
    setChecking(true);
    setCheckError(null);
    try {
      const result = await apiFetch<{
        nutrient_breakdown?: {
          calories?: number;
          protein_g?: number;
          potassium_mg?: number;
          sodium_mg?: number;
          phosphorus_mg?: number;
          fluid_ml?: number;
        } | null;
      }>("/api/food/check", {
        method: "POST",
        body: JSON.stringify({ food_name: foodName.trim(), servings }),
      });
      if (result.nutrient_breakdown) {
        setCheckedNutrients(result.nutrient_breakdown);
      } else {
        setCheckError("Nutrient data not available — you can still log it.");
      }
    } catch {
      setCheckError("Couldn't fetch nutrition data. You can still log the food.");
    } finally {
      setChecking(false);
    }
  }

  function handleSubmit() {
    if (!foodName.trim()) return;
    onSubmit({
      food_name: foodName.trim(),
      servings,
      meal_type: mealType,
      ...(checkedNutrients ?? {}),
    });
  }

  return (
    <View style={[addStyles.sheet, { backgroundColor: colors.background }]}>
      <View style={[addStyles.handle, { backgroundColor: colors.border }]} />
      <View style={addStyles.header}>
        <Text style={[addStyles.title, { color: colors.foreground }]}>Log Food</Text>
        <TouchableOpacity onPress={onClose} style={addStyles.closeBtn}>
          <Feather name="x" size={22} color={colors.mutedForeground} />
        </TouchableOpacity>
      </View>

      <View style={addStyles.mealRow}>
        {MEAL_TYPES.map((m) => (
          <TouchableOpacity
            key={m.value}
            style={[
              addStyles.mealBtn,
              {
                borderColor: mealType === m.value ? m.color : colors.border,
                backgroundColor: mealType === m.value ? `${m.color}20` : colors.background,
              },
            ]}
            onPress={() => setMealType(m.value)}
          >
            <Feather name={m.icon} size={16} color={mealType === m.value ? m.color : colors.mutedForeground} />
            <Text style={[addStyles.mealBtnText, { color: mealType === m.value ? m.color : colors.mutedForeground }]}>
              {m.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={[addStyles.inputWrap, { borderColor: colors.border }]}>
        <Feather name="package" size={15} color={colors.mutedForeground} style={{ marginRight: 8 }} />
        <TextInput
          style={[addStyles.input, { color: colors.foreground }]}
          value={foodName}
          onChangeText={(v) => {
            setFoodName(v);
            setCheckedNutrients(null);
            setCheckError(null);
          }}
          placeholder="Food name (e.g. chicken)"
          placeholderTextColor={colors.mutedForeground}
          returnKeyType="next"
        />
      </View>

      <View style={addStyles.qtyRow}>
        <View style={[addStyles.stepperWrap, { borderColor: colors.border }]}>
          <Text style={[addStyles.stepperLabel, { color: colors.mutedForeground }]}>Servings</Text>
          <TouchableOpacity
            onPress={() => {
              setServings((s) => Math.max(0.5, Math.round((s - 0.5) * 10) / 10));
              setCheckedNutrients(null);
            }}
            disabled={servings <= 0.5}
            style={addStyles.stepBtn}
          >
            <Feather name="minus" size={15} color={servings <= 0.5 ? colors.border : colors.primary} />
          </TouchableOpacity>
          <Text style={[addStyles.stepperVal, { color: colors.foreground }]}>{servings}</Text>
          <TouchableOpacity
            onPress={() => {
              setServings((s) => Math.round((s + 0.5) * 10) / 10);
              setCheckedNutrients(null);
            }}
            style={addStyles.stepBtn}
          >
            <Feather name="plus" size={15} color={colors.primary} />
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          style={[addStyles.lookupBtn, { borderColor: colors.primary, backgroundColor: colors.secondary }]}
          onPress={lookupNutrients}
          disabled={checking || !foodName.trim()}
        >
          {checking ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={[addStyles.lookupBtnText, { color: colors.primary }]}>Look up nutrients</Text>
          )}
        </TouchableOpacity>
      </View>

      {checkError != null && (
        <Text style={[addStyles.lookupError, { color: colors.mutedForeground }]}>{checkError}</Text>
      )}

      {checkedNutrients != null && (
        <View style={[addStyles.nutrientPreview, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <Text style={[addStyles.nutrientPreviewTitle, { color: colors.foreground }]}>Nutrients found</Text>
          <View style={addStyles.nutrientGrid}>
            {checkedNutrients.potassium_mg != null && (
              <Text style={addStyles.nutrientChip}>K: {checkedNutrients.potassium_mg}mg</Text>
            )}
            {checkedNutrients.sodium_mg != null && (
              <Text style={addStyles.nutrientChip}>Na: {checkedNutrients.sodium_mg}mg</Text>
            )}
            {checkedNutrients.phosphorus_mg != null && (
              <Text style={addStyles.nutrientChip}>P: {checkedNutrients.phosphorus_mg}mg</Text>
            )}
            {checkedNutrients.protein_g != null && (
              <Text style={addStyles.nutrientChip}>Protein: {checkedNutrients.protein_g}g</Text>
            )}
            {checkedNutrients.calories != null && (
              <Text style={addStyles.nutrientChip}>{checkedNutrients.calories} kcal</Text>
            )}
          </View>
        </View>
      )}

      <TouchableOpacity
        style={[addStyles.submitBtn, { backgroundColor: colors.primary, opacity: isLoading ? 0.7 : 1 }]}
        onPress={handleSubmit}
        disabled={isLoading || !foodName.trim()}
        testID="add-food-submit"
      >
        {isLoading ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <>
            <Feather name="plus-circle" size={18} color="#ffffff" />
            <Text style={addStyles.submitBtnText}>Add to Log</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

const addStyles = StyleSheet.create({
  sheet: { flex: 1, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 40 },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 16 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 20 },
  title: { fontSize: 20, fontFamily: "Rubik_700Bold" },
  closeBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  mealRow: { flexDirection: "row", gap: 8, marginBottom: 16 },
  mealBtn: { flex: 1, paddingVertical: 10, borderRadius: 12, borderWidth: 1.5, alignItems: "center", gap: 4 },
  mealBtnText: { fontSize: 11, fontFamily: "Rubik_600SemiBold" },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 50,
    marginBottom: 12,
  },
  input: { flex: 1, fontSize: 15, fontFamily: "Rubik_400Regular" },
  qtyRow: { flexDirection: "row", gap: 10, alignItems: "center", marginBottom: 12 },
  stepperWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderRadius: 12,
    height: 50,
    paddingHorizontal: 4,
    gap: 2,
  },
  stepperLabel: { fontSize: 13, fontFamily: "Rubik_400Regular", paddingHorizontal: 6 },
  stepBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  stepperVal: { minWidth: 28, textAlign: "center", fontSize: 15, fontFamily: "Rubik_600SemiBold" },
  lookupBtn: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 50,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 120,
  },
  lookupBtnText: { fontSize: 13, fontFamily: "Rubik_600SemiBold" },
  lookupError: { fontSize: 12, fontFamily: "Rubik_400Regular", marginBottom: 10, fontStyle: "italic" },
  nutrientPreview: { borderRadius: 12, borderWidth: 1, padding: 12, marginBottom: 16 },
  nutrientPreviewTitle: { fontSize: 13, fontFamily: "Rubik_600SemiBold", marginBottom: 8 },
  nutrientGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  nutrientChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.5)",
    fontSize: 12,
    fontFamily: "Rubik_500Medium",
    color: "#334155",
  },
  submitBtn: {
    height: 52,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 8,
  },
  submitBtnText: { fontSize: 16, fontFamily: "Rubik_600SemiBold", color: "#ffffff" },
});

export default function LogScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const topPad = isWeb ? 67 : insets.top;
  const bottomPad = isWeb ? 34 + 84 : insets.bottom + 84;
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{
    prefill_food?: string;
    prefill_servings?: string;
    prefill_cal?: string;
    prefill_k?: string;
    prefill_na?: string;
    prefill_p?: string;
    prefill_protein?: string;
    prefill_fluid?: string;
  }>();

  const today = new Date().toISOString().split("T")[0];
  const [showAddForm, setShowAddForm] = useState(false);
  const [formOpenCount, setFormOpenCount] = useState(0);
  const [addPrefill, setAddPrefill] = useState<
    Partial<{ food_name: string; servings: string; meal_type: MealType; checkedNutrients: Partial<AddFoodData> }> | undefined
  >();
  const [dismissedWarnings, setDismissedWarnings] = useState<Set<string>>(new Set());

  const fabScale = useRef(new RNAnimated.Value(1)).current;
  const handledParamRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const key = params.prefill_food;
    if (key && key !== handledParamRef.current) {
      handledParamRef.current = key;
      const nutrients: Partial<AddFoodData> = {};
      if (params.prefill_cal) nutrients.calories = parseFloat(params.prefill_cal);
      if (params.prefill_k) nutrients.potassium_mg = parseFloat(params.prefill_k);
      if (params.prefill_na) nutrients.sodium_mg = parseFloat(params.prefill_na);
      if (params.prefill_p) nutrients.phosphorus_mg = parseFloat(params.prefill_p);
      if (params.prefill_protein) nutrients.protein_g = parseFloat(params.prefill_protein);
      if (params.prefill_fluid) nutrients.fluid_ml = parseFloat(params.prefill_fluid);
      openAddForm({
        food_name: params.prefill_food,
        servings: params.prefill_servings ?? "1",
        checkedNutrients: Object.keys(nutrients).length > 0 ? nutrients : undefined,
      });
    }
  }, [params.prefill_food]);

  const logsQuery = useQuery<QueryData>({
    queryKey: ["daily-log", today],
    queryFn: () => apiFetch(`/api/logs/daily?date=${today}`),
    enabled: !!token,
    staleTime: 30_000,
  });

  const prefsQuery = useQuery<{ thresholds: Thresholds | null }>({
    queryKey: ["preferences"],
    queryFn: () => apiFetch("/api/preferences"),
    enabled: !!token,
    staleTime: 60_000,
  });

  const todayLog = logsQuery.data?.logs[0] ?? null;
  const thresholds = prefsQuery.data?.thresholds ?? logsQuery.data?.thresholds ?? null;

  const addFoodMutation = useMutation({
    mutationFn: (data: AddFoodData) =>
      apiFetch<{ log: DailyLog; foods: LoggedFood[]; warnings: string[] }>("/api/logs/daily", {
        method: "POST",
        body: JSON.stringify({
          log_date: today,
          foods: [
            {
              meal_type: data.meal_type,
              food_name: data.food_name,
              servings: data.servings,
              calories: data.calories,
              protein_g: data.protein_g,
              potassium_mg: data.potassium_mg,
              sodium_mg: data.sodium_mg,
              phosphorus_mg: data.phosphorus_mg,
              fluid_ml: data.fluid_ml,
            },
          ],
        }),
      }),
    onMutate: async (data: AddFoodData) => {
      await queryClient.cancelQueries({ queryKey: ["daily-log", today] });
      const previous = queryClient.getQueryData<QueryData>(["daily-log", today]);

      queryClient.setQueryData<QueryData>(["daily-log", today], (old) => {
        const optimisticFood: LoggedFood = {
          logged_food_id: `optimistic-${Date.now()}`,
          log_id: old?.logs[0]?.log_id ?? "pending",
          food_name: data.food_name,
          meal_type: data.meal_type,
          servings: data.servings,
          calories: data.calories ?? null,
          protein_g: data.protein_g ?? null,
          potassium_mg: data.potassium_mg ?? null,
          sodium_mg: data.sodium_mg ?? null,
          phosphorus_mg: data.phosphorus_mg ?? null,
          fluid_ml: data.fluid_ml ?? null,
        };

        if (!old) {
          return {
            logs: [
              {
                log_id: "pending",
                log_date: today,
                total_calories: data.calories ?? 0,
                total_protein_g: data.protein_g ?? 0,
                total_potassium_mg: data.potassium_mg ?? 0,
                total_sodium_mg: data.sodium_mg ?? 0,
                total_phosphorus_mg: data.phosphorus_mg ?? 0,
                total_fluid_ml: data.fluid_ml ?? 0,
                foods: [optimisticFood],
              },
            ],
            thresholds: null,
          };
        }

        const existingLog = old.logs[0];
        if (!existingLog) {
          return {
            ...old,
            logs: [
              {
                log_id: "pending",
                log_date: today,
                total_calories: data.calories ?? 0,
                total_protein_g: data.protein_g ?? 0,
                total_potassium_mg: data.potassium_mg ?? 0,
                total_sodium_mg: data.sodium_mg ?? 0,
                total_phosphorus_mg: data.phosphorus_mg ?? 0,
                total_fluid_ml: data.fluid_ml ?? 0,
                foods: [optimisticFood],
              },
            ],
          };
        }

        return {
          ...old,
          logs: [
            {
              ...existingLog,
              total_calories: (existingLog.total_calories ?? 0) + (data.calories ?? 0),
              total_protein_g: (existingLog.total_protein_g ?? 0) + (data.protein_g ?? 0),
              total_potassium_mg: (existingLog.total_potassium_mg ?? 0) + (data.potassium_mg ?? 0),
              total_sodium_mg: (existingLog.total_sodium_mg ?? 0) + (data.sodium_mg ?? 0),
              total_phosphorus_mg: (existingLog.total_phosphorus_mg ?? 0) + (data.phosphorus_mg ?? 0),
              total_fluid_ml: (existingLog.total_fluid_ml ?? 0) + (data.fluid_ml ?? 0),
              foods: [...existingLog.foods, optimisticFood],
            },
          ],
        };
      });

      return { previous };
    },
    onError: (_err, _data, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["daily-log", today], context.previous);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert("Error", "Could not log food. Please try again.");
    },
    onSuccess: (response) => {
      setShowAddForm(false);
      setAddPrefill(undefined);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (response.warnings.length > 0) {
        Alert.alert("Nutrient Warning", response.warnings.join("\n"));
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["daily-log", today] });
      queryClient.invalidateQueries({ queryKey: ["daily-log"] });
    },
  });

  const deleteFoodMutation = useMutation({
    mutationFn: (logged_food_id: string) =>
      apiFetch(`/api/logs/daily/food/${logged_food_id}`, { method: "DELETE" }),
    onMutate: async (logged_food_id) => {
      await queryClient.cancelQueries({ queryKey: ["daily-log", today] });
      const previous = queryClient.getQueryData<QueryData>(["daily-log", today]);
      queryClient.setQueryData<QueryData>(["daily-log", today], (old) => {
        if (!old) return old;
        const removed = old.logs[0]?.foods.find((f) => f.logged_food_id === logged_food_id);
        return {
          ...old,
          logs: old.logs.map((log, i) =>
            i === 0
              ? {
                  ...log,
                  total_calories: Math.max(0, (log.total_calories ?? 0) - (removed?.calories ?? 0)),
                  total_protein_g: Math.max(0, (log.total_protein_g ?? 0) - (removed?.protein_g ?? 0)),
                  total_potassium_mg: Math.max(0, (log.total_potassium_mg ?? 0) - (removed?.potassium_mg ?? 0)),
                  total_sodium_mg: Math.max(0, (log.total_sodium_mg ?? 0) - (removed?.sodium_mg ?? 0)),
                  total_phosphorus_mg: Math.max(0, (log.total_phosphorus_mg ?? 0) - (removed?.phosphorus_mg ?? 0)),
                  total_fluid_ml: Math.max(0, (log.total_fluid_ml ?? 0) - (removed?.fluid_ml ?? 0)),
                  foods: log.foods.filter((f) => f.logged_food_id !== logged_food_id),
                }
              : log
          ),
        };
      });
      return { previous };
    },
    onError: (_err, _id, context) => {
      if (context?.previous) queryClient.setQueryData(["daily-log", today], context.previous);
      Alert.alert("Error", "Could not remove food entry.");
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["daily-log", today] });
    },
  });

  function confirmDelete(food: LoggedFood) {
    Alert.alert(
      "Remove Food",
      `Remove "${food.food_name}" from today's log?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            deleteFoodMutation.mutate(food.logged_food_id);
          },
        },
      ]
    );
  }

  const voiceLog = useVoiceInput((text) => {
    const parsed = parseVoicePhrase(text);
    setAddPrefill(parsed);
    setFormOpenCount((c) => c + 1);
    setShowAddForm(true);
  });

  const nutrientBars = [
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

  const warnings = nutrientBars
    .filter((n) => n.max > 0 && n.value / n.max >= 0.8)
    .map((n) => ({
      key: n.label,
      label: n.label,
      pct: Math.round((n.value / n.max) * 100),
      isOver: n.value > n.max,
    }))
    .filter((w) => !dismissedWarnings.has(w.key));

  const foodsByMeal = MEAL_TYPES.reduce(
    (acc, m) => {
      acc[m.value] = todayLog?.foods.filter((f) => f.meal_type === m.value) ?? [];
      return acc;
    },
    {} as Record<MealType, LoggedFood[]>
  );

  const dateStr = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const isRefreshing = logsQuery.isRefetching;

  const onRefresh = useCallback(() => {
    logsQuery.refetch();
    prefsQuery.refetch();
  }, [logsQuery, prefsQuery]);

  function openAddForm(prefill?: typeof addPrefill) {
    setAddPrefill(prefill);
    setFormOpenCount((c) => c + 1);
    setShowAddForm(true);
    RNAnimated.sequence([
      RNAnimated.timing(fabScale, { toValue: 0.9, duration: 80, useNativeDriver: true }),
      RNAnimated.timing(fabScale, { toValue: 1, duration: 80, useNativeDriver: true }),
    ]).start();
  }

  return (
    <View style={[styles.outer, { backgroundColor: colors.background }]}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: topPad + 16,
          paddingBottom: bottomPad + 80,
          paddingHorizontal: 20,
        }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
      >
        <View style={styles.headerRow}>
          <View>
            <Text style={[styles.title, { color: colors.foreground }]}>Food Log</Text>
            <Text style={[styles.dateStr, { color: colors.mutedForeground }]}>{dateStr}</Text>
          </View>
          {voiceLog.isSupported && (
            <TouchableOpacity
              style={[
                styles.voiceBtn,
                {
                  backgroundColor:
                    voiceLog.state === "listening" ? "#ef4444" : colors.secondary,
                  borderColor:
                    voiceLog.state === "listening" ? "#ef4444" : colors.border,
                },
              ]}
              onPress={async () => {
                if (voiceLog.state === "listening") {
                  await voiceLog.stop();
                } else {
                  await voiceLog.start();
                }
              }}
            >
              <Feather
                name="mic"
                size={18}
                color={voiceLog.state === "listening" ? "#ffffff" : colors.primary}
              />
            </TouchableOpacity>
          )}
        </View>

        {voiceLog.state === "listening" && (
          <View style={[styles.listeningBanner, { backgroundColor: "#fef2f2" }]}>
            <Feather name="mic" size={14} color="#ef4444" />
            <Text style={[styles.listeningText, { color: "#dc2626" }]}>
              Listening… say "I had 2 servings of chicken for lunch"
            </Text>
          </View>
        )}

        {warnings.map((w) => (
          <View
            key={w.key}
            style={[
              styles.warningBanner,
              {
                backgroundColor: w.isOver ? "#fef2f2" : "#fef3c7",
                borderColor: w.isOver ? "#fecaca" : "#fde68a",
              },
            ]}
          >
            <Feather name="alert-triangle" size={14} color={w.isOver ? "#dc2626" : "#92400e"} />
            <Text
              style={[styles.warningText, { color: w.isOver ? "#dc2626" : "#92400e", flex: 1 }]}
            >
              {w.label} is at{" "}
              <Text style={{ fontFamily: "Rubik_700Bold" }}>{w.pct}%</Text> of your daily limit
              {w.isOver ? " — exceeded!" : " — approaching limit"}
            </Text>
            <TouchableOpacity
              onPress={() => setDismissedWarnings((s) => new Set([...s, w.key]))}
              style={{ padding: 4 }}
            >
              <Feather name="x" size={16} color={w.isOver ? "#dc2626" : "#92400e"} />
            </TouchableOpacity>
          </View>
        ))}

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>Today's Intake</Text>
            {(logsQuery.isLoading || prefsQuery.isLoading) && (
              <ActivityIndicator size="small" color={colors.primary} />
            )}
          </View>
          {nutrientBars.map((n) => (
            <NutrientBar key={n.label} {...n} />
          ))}
          {thresholds?.fluid_ml_max != null && (
            <View style={styles.fluidRingRow}>
              <Text style={[styles.fluidRingLabel, { color: colors.mutedForeground }]}>Fluid Intake</Text>
              <NutrientRing
                label="Fluid"
                value={todayLog?.total_fluid_ml ?? 0}
                max={thresholds.fluid_ml_max}
                unit="ml"
                color={colors.primary}
                size={80}
                strokeWidth={8}
              />
            </View>
          )}
          {todayLog?.total_calories != null && thresholds?.calories_max != null && (
            <NutrientBar
              label="Calories"
              value={todayLog.total_calories}
              max={thresholds.calories_max}
              unit="kcal"
              color="#6366f1"
            />
          )}
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Foods Today</Text>
          {MEAL_TYPES.every((m) => foodsByMeal[m.value].length === 0) ? (
            <View style={styles.emptyState}>
              <Feather name="clipboard" size={28} color={colors.mutedForeground} />
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                No foods logged today.
              </Text>
              <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>
                Tap the + button to start logging.
              </Text>
            </View>
          ) : (
            MEAL_TYPES.map((m) => {
              const foods = foodsByMeal[m.value];
              if (foods.length === 0) return null;
              return (
                <View key={m.value} style={styles.mealGroup}>
                  <View style={[styles.mealGroupHeader, { backgroundColor: `${m.color}18` }]}>
                    <Feather name={m.icon} size={14} color={m.color} />
                    <Text style={[styles.mealGroupLabel, { color: m.color }]}>{m.label}</Text>
                  </View>
                  {foods.map((food, i) => (
                    <View
                      key={food.logged_food_id ?? i}
                      style={[styles.foodRow, { borderBottomColor: colors.border }]}
                    >
                      <Text style={[styles.foodName, { color: colors.foreground }]}>
                        {food.food_name}
                      </Text>
                      <View style={styles.foodMeta}>
                        {food.servings != null && (
                          <Text style={[styles.foodQty, { color: colors.mutedForeground }]}>
                            {food.serving_label
                              ? formatServingDisplay(food.servings, food.serving_label)
                              : `${food.servings} ${food.servings === 1 ? "serving" : "servings"}`}
                          </Text>
                        )}
                        {food.potassium_mg != null && food.potassium_mg > 0 && (
                          <Text style={[styles.foodNutrient, { color: colors.potassium }]}>
                            K:{food.potassium_mg}mg
                          </Text>
                        )}
                        {food.sodium_mg != null && food.sodium_mg > 0 && (
                          <Text style={[styles.foodNutrient, { color: colors.sodium }]}>
                            Na:{food.sodium_mg}mg
                          </Text>
                        )}
                        <TouchableOpacity
                          onPress={() => confirmDelete(food)}
                          style={styles.deleteFoodBtn}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Feather name="trash-2" size={14} color="#ef4444" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      <RNAnimated.View
        style={[
          styles.fab,
          {
            bottom: bottomPad + 16,
            right: 20,
            backgroundColor: colors.primary,
            transform: [{ scale: fabScale }],
            shadowColor: colors.primary,
          },
        ]}
      >
        <Pressable
          style={styles.fabInner}
          onPress={() => openAddForm()}
          testID="open-add-food"
        >
          <Feather name="plus" size={26} color="#ffffff" />
        </Pressable>
      </RNAnimated.View>

      <Modal
        visible={showAddForm}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowAddForm(false)}
      >
        <AddFoodForm
          key={formOpenCount}
          onClose={() => {
            setShowAddForm(false);
            setAddPrefill(undefined);
          }}
          onSubmit={(data) => addFoodMutation.mutate(data)}
          isLoading={addFoodMutation.isPending}
          prefill={addPrefill}
          colors={colors}
        />
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 12,
  },
  title: { fontSize: 26, fontFamily: "Rubik_700Bold" },
  dateStr: { fontSize: 13, fontFamily: "Rubik_400Regular", marginTop: 2 },
  voiceBtn: {
    width: 44,
    height: 44,
    borderRadius: 13,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  listeningBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
  },
  listeningText: { fontSize: 13, fontFamily: "Rubik_400Regular", flex: 1 },
  warningBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  warningText: { fontSize: 13, fontFamily: "Rubik_400Regular", lineHeight: 18 },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    marginBottom: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  cardTitle: { fontSize: 17, fontFamily: "Rubik_600SemiBold" },
  mealGroup: { marginBottom: 8 },
  mealGroupHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    marginBottom: 4,
  },
  mealGroupLabel: { fontSize: 13, fontFamily: "Rubik_600SemiBold" },
  foodRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  foodName: { fontSize: 14, fontFamily: "Rubik_400Regular", flex: 1 },
  foodMeta: { flexDirection: "row", gap: 6, alignItems: "center" },
  foodQty: { fontSize: 12, fontFamily: "Rubik_400Regular" },
  foodNutrient: { fontSize: 11, fontFamily: "Rubik_500Medium" },
  deleteFoodBtn: { padding: 4, borderRadius: 6 },
  emptyState: { alignItems: "center", paddingVertical: 32, gap: 8 },
  emptyText: { fontSize: 16, fontFamily: "Rubik_500Medium" },
  emptySubtext: { fontSize: 13, fontFamily: "Rubik_400Regular" },
  fluidRingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 },
  fluidRingLabel: { fontSize: 14, fontFamily: "Rubik_500Medium" },
  fab: {
    position: "absolute",
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
  },
  fabInner: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
});
