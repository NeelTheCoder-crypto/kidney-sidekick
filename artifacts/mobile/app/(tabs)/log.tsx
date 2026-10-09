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
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, router } from "expo-router";
import { useColors } from "@/hooks/useColors";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch } from "@/lib/apiClient";
import { NutrientBar } from "@/components/NutrientBar";
import { NutrientRing } from "@/components/NutrientRing";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { scaleServingLabel } from "@/lib/servingLabel";
import {
  useGetDailyLogs,
  useGetPreferences,
  useCreateDailyLog,
  useDeleteLoggedFood,
  getGetDailyLogsQueryKey,
  getGetPreferencesQueryKey,
  type GetDailyLogsResponse,
  type DailyLog,
  type LoggedFood,
  type LoggedFoodMealType,
} from "@workspace/api-client-react";

type MealType = "breakfast" | "lunch" | "dinner" | "snack";

function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function abbreviateServingUnit(label: string): string {
  return label.replace(/\bteaspoons?\b/gi, "tsp");
}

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
  serving_label?: string | null;
  calories?: number;
  protein_g?: number;
  potassium_mg?: number;
  sodium_mg?: number;
  phosphorus_mg?: number;
  fluid_ml?: number;
  nutrition_source?: string | null;
  data_source?: string | null;
}

function AddFoodForm({ onClose, onSubmit, isLoading, prefill, colors }: AddFoodFormProps) {
  const [foodName, setFoodName] = useState(prefill?.food_name ?? "");
  const [servings, setServings] = useState(Number(prefill?.servings) || 1);
  const [mealType, setMealType] = useState<MealType>(prefill?.meal_type ?? "lunch");
  const [checking, setChecking] = useState(false);
  const [checkedNutrients, setCheckedNutrients] = useState<Partial<AddFoodData> | null>(
    prefill?.checkedNutrients ?? null
  );
  const [servingLabel, setServingLabel] = useState<string | null>(
    prefill?.checkedNutrients?.serving_label ?? null
  );
  const [checkError, setCheckError] = useState<string | null>(null);
  const [nutritionSource, setNutritionSource] = useState<string | null>(null);
  const [checkedPortion, setCheckedPortion] = useState(Number(prefill?.servings) || 1);

  function changeServings(next: number) {
    if (checkedNutrients) {
      const scaled = { ...checkedNutrients };
      const keys = ["calories", "protein_g", "potassium_mg", "sodium_mg", "phosphorus_mg", "fluid_ml"] as const;
      for (const key of keys) {
        const value = checkedNutrients[key];
        if (value != null) scaled[key] = Number((value * next / checkedPortion).toFixed(4));
      }
      setCheckedNutrients(scaled);
      setCheckedPortion(next);
    }
    setServings(next);
  }

  async function lookupNutrients() {
    if (!foodName.trim()) return;
    setChecking(true);
    setCheckError(null);
    try {
      const result = await apiFetch<{
        serving_label?: string | null;
        nutrition_source?: string | null;
        data_source?: string | null;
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
        setCheckedPortion(servings);
        setServingLabel(result.serving_label ?? null);
        setNutritionSource(result.nutrition_source ?? null);
      } else {
        setCheckError("Nutrition is unavailable. Try a more specific food before logging.");
      }
    } catch {
      setCheckError("Couldn't fetch nutrition data. Please try again before logging.");
    } finally {
      setChecking(false);
    }
  }

  async function handleSubmit() {
    if (!foodName.trim()) return;

    let nutrients = checkedNutrients;
    let label = servingLabel;

    if (!nutrients) {
      setChecking(true);
      setCheckError(null);
      try {
        const result = await apiFetch<{
          serving_label?: string | null;
          nutrition_source?: string | null;
          data_source?: string | null;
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
          nutrients = result.nutrient_breakdown;
          label = result.serving_label ?? null;
          setCheckedNutrients(nutrients);
          setServingLabel(label);
          setNutritionSource(result.nutrition_source ?? null);
        }
      } catch {
        setCheckError("Couldn't fetch nutrition data. Please try again before logging.");
      } finally {
        setChecking(false);
      }
    }
    if (!nutrients) {
      setCheckError("Nutrition is unavailable. Try a more specific food before logging.");
      return;
    }

    onSubmit({
      food_name: foodName.trim(),
      servings,
      meal_type: mealType,
      serving_label: label,
      ...(nutrients ?? {}),
    });
  }

  return (
    <KeyboardAwareScrollViewCompat
      style={[addStyles.sheet, { backgroundColor: colors.background }]}
       contentContainerStyle={addStyles.sheetContent}
      bottomOffset={20}
      keyboardShouldPersistTaps="handled"
    >
      <View style={[addStyles.handle, { backgroundColor: colors.border }]} />
      <View style={addStyles.header}>
         <Text style={[addStyles.title, { color: colors.foreground }]}>Add food to your log</Text>
         <TouchableOpacity onPress={onClose} style={addStyles.closeBtn} accessibilityRole="button" accessibilityLabel="Close add food form">
          <Feather name="x" size={22} color={colors.mutedForeground} />
        </TouchableOpacity>
      </View>

       <Text style={[addStyles.fieldLabel, { color: colors.foreground }]}>When did you eat it?</Text>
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
             accessibilityRole="radio"
             accessibilityLabel={m.label}
             accessibilityState={{ checked: mealType === m.value }}
          >
            <Feather name={m.icon} size={16} color={mealType === m.value ? m.color : colors.mutedForeground} />
            <Text style={[addStyles.mealBtnText, { color: mealType === m.value ? m.color : colors.mutedForeground }]}>
              {m.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

       <Text style={[addStyles.fieldLabel, { color: colors.foreground }]}>What did you eat?</Text>
       <View style={[addStyles.inputWrap, { borderColor: colors.border }]}>
        <Feather name="package" size={15} color={colors.mutedForeground} style={{ marginRight: 8 }} />
        <TextInput
          style={[addStyles.input, { color: colors.foreground }]}
          value={foodName}
          onChangeText={(v) => {
            setFoodName(v);
            setCheckedNutrients(null);
            setServingLabel(null);
            setNutritionSource(null);
            setCheckError(null);
          }}
          placeholder="Food name (e.g. chicken)"
           accessibilityLabel="Food name"
          placeholderTextColor={colors.mutedForeground}
          returnKeyType="next"
        />
      </View>

       <Text style={[addStyles.fieldLabel, { color: colors.foreground }]}>How many servings?</Text>
       <View style={addStyles.qtyRow}>
        <View style={[addStyles.stepperWrap, { borderColor: colors.border }]}>
          <TouchableOpacity
            onPress={() => {
              changeServings(Math.max(0.5, Math.round((servings - 0.5) * 10) / 10));
            }}
            disabled={servings <= 0.5}
            style={addStyles.stepBtn}
             accessibilityRole="button"
             accessibilityLabel="Remove half a serving"
             accessibilityState={{ disabled: servings <= 0.5 }}
          >
            <Feather name="minus" size={15} color={servings <= 0.5 ? colors.border : colors.primary} />
          </TouchableOpacity>
           <Text style={[addStyles.stepperVal, { color: colors.foreground }]} accessibilityLabel={`${servings} servings`}>{servings}</Text>
          <TouchableOpacity
            onPress={() => {
              changeServings(Math.round((servings + 0.5) * 10) / 10);
            }}
            style={addStyles.stepBtn}
             accessibilityRole="button"
             accessibilityLabel="Add half a serving"
          >
            <Feather name="plus" size={15} color={colors.primary} />
          </TouchableOpacity>
        </View>
        {!checkedNutrients && <TouchableOpacity
          style={[addStyles.lookupBtn, { borderColor: colors.primary, backgroundColor: colors.secondary }]}
          onPress={lookupNutrients}
          disabled={checking || !foodName.trim()}
           accessibilityRole="button"
           accessibilityLabel="Look up nutrition amounts"
           accessibilityState={{ disabled: checking || !foodName.trim() }}
        >
          {checking ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
             <Text style={[addStyles.lookupBtnText, { color: colors.primary }]}>Look up nutrition</Text>
          )}
        </TouchableOpacity>}
      </View>

      {checkError != null && (
        <Text style={[addStyles.lookupError, { color: colors.mutedForeground }]}>{checkError}</Text>
      )}

      {checkedNutrients != null && (
        <View style={[addStyles.nutrientPreview, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
           <Text style={[addStyles.nutrientPreviewTitle, { color: colors.foreground }]}>Nutrition found</Text>
          {nutritionSource != null && (
            <Text style={[addStyles.sourceLabel, { color: colors.primary }]}>
              {nutritionSource}
            </Text>
          )}
          {servingLabel != null && (
            <Text style={[addStyles.servingLabelChip, { color: colors.mutedForeground, borderColor: colors.border }]}>
              {abbreviateServingUnit(servingLabel)}
            </Text>
          )}
          <View style={addStyles.nutrientGrid}>
            {checkedNutrients.potassium_mg != null && (
               <Text style={[addStyles.nutrientChip, { color: colors.foreground, backgroundColor: colors.card }]}>Potassium: {checkedNutrients.potassium_mg} mg</Text>
            )}
            {checkedNutrients.sodium_mg != null && (
               <Text style={[addStyles.nutrientChip, { color: colors.foreground, backgroundColor: colors.card }]}>Sodium: {checkedNutrients.sodium_mg} mg</Text>
            )}
            {checkedNutrients.phosphorus_mg != null && (
               <Text style={[addStyles.nutrientChip, { color: colors.foreground, backgroundColor: colors.card }]}>Phosphorus: {checkedNutrients.phosphorus_mg} mg</Text>
            )}
            {checkedNutrients.protein_g != null && (
               <Text style={[addStyles.nutrientChip, { color: colors.foreground, backgroundColor: colors.card }]}>Protein: {checkedNutrients.protein_g} g</Text>
            )}
            {checkedNutrients.calories != null && (
               <Text style={[addStyles.nutrientChip, { color: colors.foreground, backgroundColor: colors.card }]}>Calories: {checkedNutrients.calories}</Text>
            )}
          </View>
        </View>
      )}

      <TouchableOpacity
        style={[addStyles.submitBtn, { backgroundColor: colors.primary, opacity: (isLoading || checking) ? 0.7 : 1 }]}
        onPress={handleSubmit}
        disabled={isLoading || checking || !foodName.trim()}
        testID="add-food-submit"
         accessibilityRole="button"
         accessibilityLabel="Add food to log"
         accessibilityState={{ disabled: isLoading || checking || !foodName.trim() }}
      >
        {(isLoading || checking) ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <>
            <Feather name="plus-circle" size={18} color="#ffffff" />
             <Text style={addStyles.submitBtnText}>Add food to log</Text>
          </>
        )}
      </TouchableOpacity>
    </KeyboardAwareScrollViewCompat>
  );
}

const addStyles = StyleSheet.create({
  sheet: { flex: 1, width: "100%", maxWidth: 680, alignSelf: "center" },
   sheetContent: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 80, flexGrow: 1 },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 16 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 20 },
   title: { fontSize: 22, fontFamily: "Rubik_700Bold", flex: 1 },
   closeBtn: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
   fieldLabel: { fontSize: 18, fontFamily: "Rubik_600SemiBold", marginBottom: 10 },
   mealRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 22 },
   mealBtn: { width: "48%", minHeight: 56, paddingVertical: 10, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center", gap: 4 },
   mealBtnText: { fontSize: 16, fontFamily: "Rubik_600SemiBold" },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
     minHeight: 56,
     marginBottom: 22,
  },
   input: { flex: 1, minHeight: 56, fontSize: 17, fontFamily: "Rubik_400Regular" },
   qtyRow: { flexDirection: "row", flexWrap: "wrap", gap: 10, alignItems: "center", marginBottom: 18 },
  stepperWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderRadius: 12,
     minHeight: 54,
    paddingHorizontal: 4,
    gap: 2,
  },
  stepperLabel: { fontSize: 16, fontFamily: "Rubik_400Regular", paddingHorizontal: 6 },
   stepBtn: { width: 48, minHeight: 54, alignItems: "center", justifyContent: "center" },
   stepperVal: { minWidth: 42, textAlign: "center", fontSize: 18, fontFamily: "Rubik_600SemiBold" },
  lookupBtn: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
     minHeight: 54,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 120,
  },
   lookupBtnText: { fontSize: 16, fontFamily: "Rubik_600SemiBold" },
   lookupError: { fontSize: 16, lineHeight: 24, fontFamily: "Rubik_400Regular", marginBottom: 10 },
  nutrientPreview: { borderRadius: 12, borderWidth: 1, padding: 12, marginBottom: 16 },
   nutrientPreviewTitle: { fontSize: 20, fontFamily: "Rubik_600SemiBold", marginBottom: 8 },
   sourceLabel: { fontSize: 16, fontFamily: "Rubik_500Medium", marginBottom: 8 },
  servingLabelChip: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
     fontSize: 16,
    fontFamily: "Rubik_400Regular",
    marginBottom: 8,
  },
  nutrientGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  nutrientChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.5)",
     fontSize: 16,
    fontFamily: "Rubik_500Medium",
  },
  submitBtn: {
     minHeight: 56,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 8,
  },
   submitBtnText: { fontSize: 17, fontFamily: "Rubik_600SemiBold", color: "#ffffff" },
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
    prefill_id?: string;
    prefill_meal_type?: string;
    prefill_servings?: string;
    prefill_serving_label?: string;
    prefill_cal?: string;
    prefill_k?: string;
    prefill_na?: string;
    prefill_p?: string;
    prefill_protein?: string;
    prefill_fluid?: string;
  }>();

  const actualToday = localDateString(new Date());
  const [selectedDate, setSelectedDate] = useState(actualToday);

  const [showAddForm, setShowAddForm] = useState(false);
  const [formOpenCount, setFormOpenCount] = useState(0);
  const [addPrefill, setAddPrefill] = useState<
    Partial<{ food_name: string; servings: string; meal_type: MealType; checkedNutrients: Partial<AddFoodData> }> | undefined
  >();
  const [dismissedWarnings, setDismissedWarnings] = useState<Set<string>>(new Set());

  const fabScale = useRef(new RNAnimated.Value(1)).current;
  const handledParamRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const key = params.prefill_id ?? params.prefill_food;
    if (key && key !== handledParamRef.current) {
      handledParamRef.current = key;
      const nutrients: Partial<AddFoodData> = {};
      if (params.prefill_serving_label) nutrients.serving_label = params.prefill_serving_label;
      if (params.prefill_cal) nutrients.calories = parseFloat(params.prefill_cal);
      if (params.prefill_k) nutrients.potassium_mg = parseFloat(params.prefill_k);
      if (params.prefill_na) nutrients.sodium_mg = parseFloat(params.prefill_na);
      if (params.prefill_p) nutrients.phosphorus_mg = parseFloat(params.prefill_p);
      if (params.prefill_protein) nutrients.protein_g = parseFloat(params.prefill_protein);
      if (params.prefill_fluid) nutrients.fluid_ml = parseFloat(params.prefill_fluid);
      openAddForm({
        food_name: params.prefill_food,
        meal_type: (["breakfast", "lunch", "dinner", "snack"].includes(params.prefill_meal_type ?? "") ? params.prefill_meal_type : "lunch") as MealType,
        servings: params.prefill_servings ?? "1",
        checkedNutrients: Object.keys(nutrients).length > 0 ? nutrients : undefined,
      });
    }
  }, [params.prefill_food, params.prefill_id]);

  const logsQueryKey = getGetDailyLogsQueryKey({ date: selectedDate });

  const logsQuery = useGetDailyLogs(
    { date: selectedDate },
    {
      query: {
        queryKey: logsQueryKey,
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

  const todayLog = logsQuery.data?.logs[0] ?? null;
  const thresholds = prefsQuery.data?.thresholds ?? logsQuery.data?.thresholds ?? null;

  const addFoodMutation = useCreateDailyLog({
    mutation: {
      onMutate: async ({ data }) => {
        await queryClient.cancelQueries({ queryKey: logsQueryKey });
        const previous = queryClient.getQueryData<GetDailyLogsResponse>(logsQueryKey);
        const food = data.foods[0];
        const now = new Date().toISOString();

        queryClient.setQueryData<GetDailyLogsResponse>(logsQueryKey, (old) => {
          const optimisticFood: LoggedFood = {
            logged_food_id: `optimistic-${Date.now()}`,
            log_id: old?.logs[0]?.log_id ?? "pending",
            food_name: food.food_name,
            meal_type: food.meal_type as LoggedFoodMealType,
            serving_label: food.serving_label ?? null,
            servings: food.servings ?? null,
            calories: food.calories ?? null,
            protein_g: food.protein_g ?? null,
            potassium_mg: food.potassium_mg ?? null,
            sodium_mg: food.sodium_mg ?? null,
            phosphorus_mg: food.phosphorus_mg ?? null,
            fluid_ml: food.fluid_ml ?? null,
            created_at: now,
            updated_at: now,
          };

          const optimisticLog: DailyLog = {
            log_id: "pending",
            user_id: "pending",
            log_date: selectedDate,
            total_calories: food.calories ?? 0,
            total_protein_g: food.protein_g ?? 0,
            total_potassium_mg: food.potassium_mg ?? 0,
            total_sodium_mg: food.sodium_mg ?? 0,
            total_phosphorus_mg: food.phosphorus_mg ?? 0,
            total_fluid_ml: food.fluid_ml ?? 0,
            foods: [optimisticFood],
            created_at: now,
            updated_at: now,
          };

          if (!old) {
            return { logs: [optimisticLog], thresholds: null };
          }

          const existingLog = old.logs[0];
          if (!existingLog) {
            return { ...old, logs: [optimisticLog] };
          }

          return {
            ...old,
            logs: [
              {
                ...existingLog,
                total_calories: (existingLog.total_calories ?? 0) + (food.calories ?? 0),
                total_protein_g: (existingLog.total_protein_g ?? 0) + (food.protein_g ?? 0),
                total_potassium_mg: (existingLog.total_potassium_mg ?? 0) + (food.potassium_mg ?? 0),
                total_sodium_mg: (existingLog.total_sodium_mg ?? 0) + (food.sodium_mg ?? 0),
                total_phosphorus_mg: (existingLog.total_phosphorus_mg ?? 0) + (food.phosphorus_mg ?? 0),
                total_fluid_ml: (existingLog.total_fluid_ml ?? 0) + (food.fluid_ml ?? 0),
                foods: [...(existingLog.foods ?? []), optimisticFood],
              },
            ],
          };
        });

        return { previous };
      },
      onError: (_err, _vars, context) => {
        if (context?.previous) {
          queryClient.setQueryData(logsQueryKey, context.previous);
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
        queryClient.invalidateQueries({ queryKey: logsQueryKey });
        queryClient.invalidateQueries({ queryKey: ["/api/logs/daily"] });
      },
    },
  });

  const deleteFoodMutation = useDeleteLoggedFood({
    mutation: {
      onMutate: async ({ loggedFoodId }) => {
        await queryClient.cancelQueries({ queryKey: logsQueryKey });
        const previous = queryClient.getQueryData<GetDailyLogsResponse>(logsQueryKey);
        queryClient.setQueryData<GetDailyLogsResponse>(logsQueryKey, (old) => {
          if (!old) return old;
          const removed = old.logs[0]?.foods?.find((f) => f.logged_food_id === loggedFoodId);
          if (!removed) return old;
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
                    foods: (log.foods ?? []).filter((f) => f.logged_food_id !== loggedFoodId),
                  }
                : log
            ),
          };
        });
        return { previous };
      },
      onError: (_err, _vars, context) => {
        if (context?.previous) queryClient.setQueryData(logsQueryKey, context.previous);
        Alert.alert("Error", "Could not remove food entry.");
      },
      onSettled: () => {
        queryClient.invalidateQueries({ queryKey: logsQueryKey });
        queryClient.invalidateQueries({ queryKey: ["/api/logs/daily"] });
      },
    },
  });

  function confirmDelete(food: LoggedFood) {
    Alert.alert(
      "Remove Food",
      `Remove "${food.food_name}" from ${isActualToday ? "today's" : "this day's"} log?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            deleteFoodMutation.mutate({ loggedFoodId: food.logged_food_id });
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
      acc[m.value] = todayLog?.foods?.filter((f) => f.meal_type === m.value) ?? [];
      return acc;
    },
    {} as Record<MealType, LoggedFood[]>
  );

  const isActualToday = selectedDate === actualToday;
  const displayDate = new Date(selectedDate + "T00:00:00Z");
  const dateStr = isActualToday ? "Today" : displayDate.toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const isRefreshing = logsQuery.isRefetching;

  const moveDate = (days: number) => {
    const nextD = new Date(selectedDate + "T00:00:00Z");
    nextD.setUTCDate(nextD.getUTCDate() + days);
    setSelectedDate(nextD.toISOString().split("T")[0]);
  };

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
          <Text style={[styles.title, { color: colors.foreground }]}>Food Log</Text>
        </View>

        <View style={[styles.dateSelector, { backgroundColor: colors.card, borderColor: colors.border }]}>
           <TouchableOpacity onPress={() => moveDate(-1)} style={styles.dateBtn} accessibilityRole="button" accessibilityLabel="Previous day">
            <Feather name="chevron-left" size={20} color={colors.foreground} />
          </TouchableOpacity>

          <Text style={[styles.dateStr, { color: isActualToday ? colors.primary : colors.foreground }]}>
            {dateStr}
          </Text>

          <TouchableOpacity
            onPress={() => moveDate(1)}
            style={[styles.dateBtn, isActualToday && { opacity: 0.3 }]}
            disabled={isActualToday}
             accessibilityRole="button"
             accessibilityLabel="Next day"
             accessibilityState={{ disabled: isActualToday }}
          >
            <Feather name="chevron-right" size={20} color={colors.foreground} />
          </TouchableOpacity>
        </View>

         <View style={styles.floatingActionRow}>
           <RNAnimated.View style={[styles.fab, { backgroundColor: colors.primary, transform: [{ scale: fabScale }] }]}>
             <Pressable style={styles.fabInner} onPress={() => openAddForm()} testID="open-add-food" accessibilityRole="button" accessibilityLabel={`Add food to ${dateStr}'s log`}>
               <Feather name="plus" size={24} color={colors.primaryForeground} />
               <Text style={[styles.fabText, { color: colors.primaryForeground }]}>Add food</Text>
             </Pressable>
           </RNAnimated.View>
           {voiceLog.isSupported && (
             <TouchableOpacity
               style={[styles.floatingVoiceBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
               accessibilityRole="button"
               accessibilityLabel={voiceLog.state === "listening" ? "Stop speaking food" : "Speak food to add"}
               onPress={async () => {
                 if (voiceLog.state === "listening") await voiceLog.stop();
                 else await voiceLog.start();
               }}
             >
               <Feather name="mic" size={20} color={colors.primary} />
               <Text style={[styles.voiceBtnText, { color: colors.foreground }]}>{voiceLog.state === "listening" ? "Stop" : "Speak food"}</Text>
             </TouchableOpacity>
           )}
         </View>

         {(logsQuery.isError || prefsQuery.isError) && (
           <View style={[styles.warningBanner, { backgroundColor: colors.card, borderColor: colors.border }]}>
             <Text style={[styles.warningText, { color: colors.foreground, flex: 1 }]}>We could not load your food log. Check your connection and try again.</Text>
             <TouchableOpacity onPress={onRefresh} style={styles.dismissBtn} accessibilityRole="button" accessibilityLabel="Try loading the food log again">
               <Text style={[styles.actionText, { color: colors.primary }]}>Try again</Text>
             </TouchableOpacity>
           </View>
         )}
         {(logsQuery.isLoading || prefsQuery.isLoading) && !logsQuery.data && (
           <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
             <Text style={[styles.amountText, { color: colors.foreground }]}>Loading your food log...</Text>
           </View>
         )}

        {voiceLog.state === "listening" && (
          <View style={[styles.listeningBanner, { backgroundColor: "#fef2f2" }]}>
            <Feather name="mic" size={14} color="#ef4444" />
            <Text style={[styles.listeningText, { color: "#dc2626" }]}>
               Listening. Say, "I had 2 servings of chicken for lunch."
            </Text>
          </View>
        )}

        <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.summaryHeader}>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>{isActualToday ? "Today's amounts" : "Amounts for this day"}</Text>
            {(logsQuery.isLoading || prefsQuery.isLoading) && (
              <ActivityIndicator size="small" color={colors.primary} />
            )}
          </View>
          <View style={styles.summaryRings}>
            {nutrientBars.map((n) => (
              <View key={n.label} style={styles.summaryRing}>
                <NutrientRing {...n} size={68} strokeWidth={7} />
              </View>
            ))}
           </View>
        </View>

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
               {w.isOver ? `${w.label} is over your daily limit` : `${w.label} is getting close to your daily limit`}. You have used{" "}
               <Text style={{ fontFamily: "Rubik_700Bold" }}>{w.pct}%</Text> of it.
            </Text>
            <TouchableOpacity
              onPress={() => setDismissedWarnings((s) => new Set([...s, w.key]))}
               style={styles.dismissBtn}
               accessibilityRole="button"
               accessibilityLabel={`Dismiss ${w.label} warning`}
            >
              <Feather name="x" size={16} color={w.isOver ? "#dc2626" : "#92400e"} />
            </TouchableOpacity>
          </View>
        ))}

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.cardHeader}>
           <Text style={[styles.cardTitle, { color: colors.foreground }]}>{isActualToday ? "Today's nutrition" : "Nutrition for this day"}</Text>
            {(logsQuery.isLoading || prefsQuery.isLoading) && (
              <ActivityIndicator size="small" color={colors.primary} />
            )}
          </View>
          {nutrientBars.map((n) => (
            <NutrientBar key={n.label} {...n} />
          ))}
          {thresholds?.fluid_ml_max != null && (
             <View>
               <NutrientBar label="Fluids" value={todayLog?.total_fluid_ml ?? 0} max={thresholds.fluid_ml_max} unit="mL" color={colors.primary} />
               <Text style={[styles.amountText, { color: colors.foreground }]}>Fluids: {Math.round(todayLog?.total_fluid_ml ?? 0)} of {Math.round(thresholds.fluid_ml_max)} mL</Text>
             </View>
          )}
          {todayLog?.total_calories != null && thresholds?.calories_max != null && (
             <View>
               <NutrientBar label="Calories" value={todayLog.total_calories} max={thresholds.calories_max} unit="kcal" color={colors.primary} />
               <Text style={[styles.amountText, { color: colors.foreground }]}>Calories: {Math.round(todayLog.total_calories)} of {Math.round(thresholds.calories_max)}</Text>
             </View>
          )}
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
           <Text style={[styles.cardTitle, { color: colors.foreground }]}>{isActualToday ? "Foods added today" : "Foods added this day"}</Text>
           {MEAL_TYPES.every((m) => foodsByMeal[m.value].length === 0) && !logsQuery.isLoading && !logsQuery.isError ? (
            <View style={styles.emptyState}>
              <Feather name="clipboard" size={28} color={colors.mutedForeground} />
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                No foods logged {isActualToday ? "today" : "for this day"}.
              </Text>
              <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>
                 Choose Add food above to start.
              </Text>
            </View>
           ) : (
            MEAL_TYPES.map((m) => {
              const foods = foodsByMeal[m.value];
              if (foods.length === 0) return null;
              return (
                <View key={m.value} style={styles.mealGroup}>
                  <View style={styles.mealGroupHeader}>
                    <Feather name={m.icon} size={15} color={m.color} />
                    <Text style={[styles.mealGroupLabel, { color: m.color }]}>{m.label}</Text>
                  </View>
                  {foods.map((food, i) => (
                    <View
                      key={food.logged_food_id ?? i}
                      style={[styles.foodRow, { backgroundColor: colors.background, borderColor: colors.border }]}
                    >
                      <View style={styles.foodRowMain}>
                         <Text style={[styles.foodName, { color: colors.foreground }]}>
                          {food.food_name}
                        </Text>
                        <View style={styles.foodTags}>
                          {(food.serving_label || food.servings != null) && (
                            <View style={[styles.foodTag, { backgroundColor: colors.secondary }]}>
                               <Text style={[styles.foodTagText, { color: colors.foreground }]}>
                                {food.serving_label != null && food.servings != null
                                  ? abbreviateServingUnit(scaleServingLabel(food.serving_label, food.servings))
                                  : food.serving_label
                                    ? abbreviateServingUnit(food.serving_label)
                                    : `${food.servings} ${food.servings === 1 ? "serving" : "servings"}`}
                              </Text>
                            </View>
                          )}
                          {food.potassium_mg != null && food.potassium_mg > 0 && (
                            <View style={[styles.foodTag, { backgroundColor: `${colors.potassium}15` }]}>
                               <Text style={[styles.foodTagText, { color: colors.foreground }]}>
                                 Potassium: {food.potassium_mg} mg
                              </Text>
                            </View>
                          )}
                          {food.sodium_mg != null && food.sodium_mg > 0 && (
                            <View style={[styles.foodTag, { backgroundColor: `${colors.sodium}15` }]}>
                               <Text style={[styles.foodTagText, { color: colors.foreground }]}>
                                 Sodium: {food.sodium_mg} mg
                              </Text>
                            </View>
                          )}
                          {food.phosphorus_mg != null && food.phosphorus_mg > 0 && (
                            <View style={[styles.foodTag, { backgroundColor: `${colors.phosphorus}15` }]}>
                               <Text style={[styles.foodTagText, { color: colors.foreground }]}>
                                 Phosphorus: {food.phosphorus_mg} mg
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>

                      <View style={styles.foodRowActions}>
                        <TouchableOpacity
                          onPress={() =>
                            router.push({
                              pathname: "/(tabs)/food",
                              params: {
                                prefill_food: food.food_name,
                                prefill_servings: String(food.servings ?? 1),
                                prefill_serving_label: food.serving_label ?? "",
                                prefill_ts: String(Date.now()),
                              },
                            })
                          }
                           style={[styles.actionBtn, { backgroundColor: colors.secondary }]}
                           accessibilityRole="button"
                           accessibilityLabel={`Check ${food.food_name} again`}
                        >
                           <Feather name="refresh-cw" size={20} color={colors.primary} />
                           <Text style={[styles.actionText, { color: colors.primary }]}>Check again</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => confirmDelete(food)}
                           style={[styles.actionBtn, { backgroundColor: colors.secondary }]}
                           accessibilityRole="button"
                           accessibilityLabel={`Remove ${food.food_name} from log`}
                        >
                           <Feather name="trash-2" size={20} color={colors.destructive} />
                           <Text style={[styles.actionText, { color: colors.destructive }]}>Remove</Text>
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
          onSubmit={(data) =>
            addFoodMutation.mutate({
              data: {
                log_date: selectedDate,
                foods: [
                  {
                    meal_type: data.meal_type,
                    food_name: data.food_name,
                    serving_label: data.serving_label,
                    servings: data.servings,
                    calories: data.calories,
                    protein_g: data.protein_g,
                    potassium_mg: data.potassium_mg,
                    sodium_mg: data.sodium_mg,
                    phosphorus_mg: data.phosphorus_mg,
                    fluid_ml: data.fluid_ml,
                  },
                ],
              },
            })
          }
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
    alignItems: "center",
    marginBottom: 16,
  },
  title: { fontSize: 26, fontFamily: "Rubik_700Bold" },
  dateSelector: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 16,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginBottom: 24,
    borderWidth: 1,
  },
   dateBtn: { width: 48, minHeight: 52, alignItems: "center", justifyContent: "center" },
   dateStr: { fontSize: 18, fontFamily: "Rubik_600SemiBold", flexShrink: 1, textAlign: "center" },
  listeningBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
  },
   listeningText: { fontSize: 16, lineHeight: 24, fontFamily: "Rubik_400Regular", flex: 1 },
  warningBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
   warningText: { fontSize: 16, fontFamily: "Rubik_400Regular", lineHeight: 24 },
   dismissBtn: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  summaryCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    marginBottom: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  summaryHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
   summaryRings: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", alignItems: "flex-start" },
   summaryRing: { width: "50%", alignItems: "center", minHeight: 100 },
   amountText: { fontSize: 16, lineHeight: 24, fontFamily: "Rubik_500Medium" },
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
   cardTitle: { fontSize: 22, fontFamily: "Rubik_600SemiBold", flexShrink: 1 },
  mealGroup: { marginBottom: 8 },
  mealGroupHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    marginBottom: 4,
  },
   mealGroupLabel: { fontSize: 20, fontFamily: "Rubik_600SemiBold" },
  foodRow: {
     flexDirection: "column",
    justifyContent: "space-between",
    alignItems: "flex-start",
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
   foodRowMain: { width: "100%" },
  foodName: {
     fontSize: 18,
    fontFamily: "Rubik_500Medium",
    marginBottom: 8
  },
  foodTags: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  foodTag: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  foodTagText: {
     fontSize: 16,
    fontFamily: "Rubik_500Medium",
  },
  foodRowActions: {
     flexDirection: "row",
     flexWrap: "wrap",
    gap: 8,
     marginTop: 12,
  },
  actionBtn: {
     minHeight: 48,
     paddingHorizontal: 12,
     borderRadius: 12,
     flexDirection: "row",
     gap: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyState: { alignItems: "center", paddingVertical: 32, gap: 8 },
   actionText: { fontSize: 16, fontFamily: "Rubik_600SemiBold" },
   emptyText: { fontSize: 18, fontFamily: "Rubik_500Medium", textAlign: "center" },
   emptySubtext: { fontSize: 16, fontFamily: "Rubik_400Regular", textAlign: "center" },
  floatingActionRow: {
    flexDirection: "row",
     flexWrap: "wrap",
     gap: 10,
     marginBottom: 20,
  },
  floatingVoiceBtn: {
     minHeight: 56,
     paddingHorizontal: 16,
     borderRadius: 14,
    borderWidth: 1,
     flexDirection: "row",
     gap: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  fab: {
     minHeight: 56,
     borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  fabInner: {
     minHeight: 56,
     paddingHorizontal: 16,
     flexDirection: "row",
     gap: 8,
    alignItems: "center",
    justifyContent: "center",
  },
   fabText: { fontSize: 17, fontFamily: "Rubik_600SemiBold" },
   voiceBtnText: { fontSize: 16, fontFamily: "Rubik_600SemiBold" },
});
