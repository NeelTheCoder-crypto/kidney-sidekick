import React, { useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Platform,
  ActivityIndicator,
  ScrollView,
  Animated as RNAnimated,
} from "react-native";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useMutation } from "@tanstack/react-query";
import { useColors } from "@/hooks/useColors";
import { apiFetch } from "@/lib/apiClient";
import { FoodResultCard, type FoodCheckResult } from "@/components/FoodResultCard";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { router, useLocalSearchParams } from "expo-router";
import { useAuth } from "@/contexts/AuthContext";
import { MealOptimizationCard, type MealOptimizationResult } from "@/components/MealOptimizationCard";

type Mode = "food" | "restaurant";

const FOOD_SUGGESTIONS = [
  "Apple", "Chicken", "White rice", "Banana", "Spinach",
  "Salmon", "Egg white", "Potato", "Avocado",
];

const RESTAURANT_SUGGESTIONS: Array<{ restaurant: string; item: string }> = [
  { restaurant: "Chick-fil-A", item: "Grilled Chicken Sandwich" },
  { restaurant: "McDonald's", item: "McDouble" },
  { restaurant: "Subway", item: "6\" Rotisserie Chicken" },
  { restaurant: "Panera Bread", item: "Chicken Noodle Soup" },
  { restaurant: "Chipotle", item: "Chicken Bowl" },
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

  const params = useLocalSearchParams<{
    prefill_food?: string;
    prefill_servings?: string;
    prefill_serving_label?: string;
    prefill_ts?: string;
  }>();

  const [mode, setMode] = React.useState<Mode>("food");

  const [foodInput, setFoodInput] = React.useState("");
  const [servings, setServings] = React.useState(1);
  // Bound to the result of a specific check — cleared whenever a non-prefill check runs.
  const [activeServingLabel, setActiveServingLabel] = React.useState<string | null>(null);

  // Fire a fresh check each time log.tsx (or any screen) navigates here with a new prefill_ts.
  // prefill_ts is a Date.now() stamp added by the caller, so every distinct tap produces a
  // unique value — this works even when the tab stays mounted between navigations.
  React.useEffect(() => {
    if (!params.prefill_food?.trim()) return;
    const srv = params.prefill_servings
      ? Math.max(0.5, parseFloat(params.prefill_servings) || 1)
      : 1;
    const label = params.prefill_serving_label || null;

    setFoodInput(params.prefill_food.trim());
    setServings(srv);
    setResult(null);
    setOptimization(null);
    setLoggedVersion(null);
    // Pass the label in variables so onSuccess binds it to this specific result.
    checkMutation.mutate({ food_name: params.prefill_food.trim(), servings: srv, prefillServingLabel: label });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.prefill_ts]);

  const [restaurantInput, setRestaurantInput] = React.useState("");
  const [menuItemInput, setMenuItemInput] = React.useState("");

  const { token } = useAuth();
  const [result, setResult] = React.useState<FoodCheckResult | null>(null);
  const [optimization, setOptimization] = React.useState<MealOptimizationResult | null>(null);
  const [currentMealSlot, setCurrentMealSlot] = React.useState<"breakfast" | "lunch" | "dinner" | "snack">("lunch");
  const [loggedVersion, setLoggedVersion] = React.useState<null | "original" | "modified">(null);

  function detectMealSlot(): "breakfast" | "lunch" | "dinner" | "snack" {
    const h = new Date().getHours();
    if (h >= 5  && h < 10) return "breakfast";
    if (h >= 10 && h < 14) return "lunch";
    if (h >= 14 && h < 18) return "snack";
    if (h >= 18 && h < 22) return "dinner";
    return "snack";
  }

  const mealOptimizationMutation = useMutation({
    mutationFn: (body: {
      food_name: string;
      restaurant_name: string | null;
      current_rating: "Green" | "Yellow" | "Red";
      meal_slot: "breakfast" | "lunch" | "dinner" | "snack";
      food_nutrients: {
        calories?: number | null;
        potassium_mg?: number | null;
        sodium_mg?: number | null;
        phosphorus_mg?: number | null;
        protein_g?: number | null;
        fluid_ml?: number | null;
      };
    }) =>
      apiFetch<MealOptimizationResult>("/api/food/meal-optimization", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: (data) => setOptimization(data),
  });

  const logFoodMutation = useMutation({
    mutationFn: (body: {
      log_date: string;
      foods: Array<{
        meal_type: "breakfast" | "lunch" | "dinner" | "snack";
        food_name: string;
        calories?: number | null;
        potassium_mg?: number | null;
        sodium_mg?: number | null;
        phosphorus_mg?: number | null;
        protein_g?: number | null;
        fluid_ml?: number | null;
      }>;
    }) =>
      apiFetch("/api/logs/daily", { method: "POST", body: JSON.stringify(body) }),
  });

  function fireOptimization(data: FoodCheckResult) {
    if (!token || (data.safety_rating !== "Yellow" && data.safety_rating !== "Red")) return;
    const nb = data.nutrient_breakdown;
    const slot = detectMealSlot();
    setCurrentMealSlot(slot);
    mealOptimizationMutation.mutate({
      food_name:       data.food_name,
      restaurant_name: data.restaurant_name ?? null,
      current_rating:  data.safety_rating,
      meal_slot:       slot,
      food_nutrients: {
        calories:      nb?.calories      ?? null,
        potassium_mg:  nb?.potassium_mg  ?? null,
        sodium_mg:     nb?.sodium_mg     ?? null,
        phosphorus_mg: nb?.phosphorus_mg ?? null,
        protein_g:     nb?.protein_g     ?? null,
        fluid_ml:      nb?.fluid_ml      ?? null,
      },
    });
  }

  const voiceInput = useVoiceInput((text) => {
    setFoodInput(text);
    if (text.trim()) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      handleFoodCheck(text, servings);
    }
  });

  const checkMutation = useMutation({
    mutationFn: ({ food_name, servings }: { food_name: string; servings: number; prefillServingLabel?: string | null }) =>
      apiFetch<FoodCheckResult>("/api/food/check", {
        method: "POST",
        body: JSON.stringify({ food_name, servings }),
      }),
    onSuccess: (data, variables) => {
      setResult(data);
      setOptimization(null);
      setLoggedVersion(null);
      // Bind the serving label to this specific result; null for all non-prefill checks.
      setActiveServingLabel(variables.prefillServingLabel ?? null);
      Haptics.notificationAsync(
        data.safety_rating === "Green"
          ? Haptics.NotificationFeedbackType.Success
          : data.safety_rating === "Yellow"
          ? Haptics.NotificationFeedbackType.Warning
          : Haptics.NotificationFeedbackType.Error
      );
      fireOptimization(data);
    },
  });

  const restaurantMutation = useMutation({
    mutationFn: (params: { restaurant_name: string; menu_item: string }) =>
      apiFetch<FoodCheckResult>("/api/food/restaurant-check", {
        method: "POST",
        body: JSON.stringify(params),
      }),
    onSuccess: (data) => {
      setResult(data);
      setOptimization(null);
      setLoggedVersion(null);
      // Restaurant checks never have a prefill serving label.
      setActiveServingLabel(null);
      Haptics.notificationAsync(
        data.safety_rating === "Green"
          ? Haptics.NotificationFeedbackType.Success
          : data.safety_rating === "Yellow"
          ? Haptics.NotificationFeedbackType.Warning
          : Haptics.NotificationFeedbackType.Error
      );
      fireOptimization(data);
    },
  });

  function handleFoodCheck(food?: string, srv?: number) {
    const name = (food ?? foodInput).trim();
    const srv_ = srv ?? servings;
    if (!name) return;
    setResult(null);
    // Manual checks carry no prefill label — clears any leftover from a prior re-check.
    checkMutation.mutate({ food_name: name, servings: srv_, prefillServingLabel: null });
  }

  function handleRestaurantCheck(restaurant?: string, item?: string) {
    const rName = (restaurant ?? restaurantInput).trim();
    const mItem = (item ?? menuItemInput).trim();
    if (!rName || !mItem) return;
    setResult(null);
    restaurantMutation.mutate({ restaurant_name: rName, menu_item: mItem });
  }

  function handleSuggestion(food: string) {
    setFoodInput(food);
    handleFoodCheck(food, servings);
  }

  function handleRestaurantSuggestion(restaurant: string, item: string) {
    setRestaurantInput(restaurant);
    setMenuItemInput(item);
    setResult(null);
    restaurantMutation.mutate({ restaurant_name: restaurant, menu_item: item });
  }

  function handleDismiss() {
    setResult(null);
    setOptimization(null);
    setLoggedVersion(null);
    setActiveServingLabel(null);
    checkMutation.reset();
    restaurantMutation.reset();
    mealOptimizationMutation.reset();
    logFoodMutation.reset();
  }

  const isBusy = checkMutation.isPending || restaurantMutation.isPending;
  const isError = checkMutation.isError || restaurantMutation.isError;
  const errorMessage =
    (checkMutation.error instanceof Error ? checkMutation.error.message : null) ||
    (restaurantMutation.error instanceof Error ? restaurantMutation.error.message : null) ||
    "Could not check this food. Please try again.";

  function switchMode(newMode: Mode) {
    setMode(newMode);
    setResult(null);
    setOptimization(null);
    setLoggedVersion(null);
    setActiveServingLabel(null);
    checkMutation.reset();
    restaurantMutation.reset();
    mealOptimizationMutation.reset();
    logFoodMutation.reset();
  }

  return (
    <View
      style={[styles.outer, { backgroundColor: colors.background }]}
    >
      <KeyboardAwareScrollViewCompat
        style={{ flex: 1 }}
        contentContainerStyle={[styles.container, { paddingTop: topPad + 16, paddingBottom: bottomPad }]}
        bottomOffset={20}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <View>
            <Text style={[styles.title, { color: colors.foreground }]}>Food Checker</Text>
             <Text style={[styles.subtitle, { color: colors.foreground }]}>Check a food for your kidney diet. Results are based on your saved limits.</Text>
          </View>
        </View>

        <View style={[styles.modeToggle, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <TouchableOpacity
            style={[styles.modeBtn, mode === "food" && { backgroundColor: colors.card, shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 3, elevation: 2 }]}
            onPress={() => switchMode("food")}
             accessibilityRole="tab"
             accessibilityState={{ selected: mode === "food" }}
             accessibilityLabel="Check a food"
          >
            <Feather name="search" size={14} color={mode === "food" ? colors.primary : colors.mutedForeground} />
             <Text style={[styles.modeBtnText, { color: mode === "food" ? colors.primary : colors.foreground }]}>Food</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.modeBtn, mode === "restaurant" && { backgroundColor: colors.card, shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 3, elevation: 2 }]}
            onPress={() => switchMode("restaurant")}
             accessibilityRole="tab"
             accessibilityState={{ selected: mode === "restaurant" }}
             accessibilityLabel="Check a restaurant meal"
          >
            <Feather name="map-pin" size={14} color={mode === "restaurant" ? colors.primary : colors.mutedForeground} />
             <Text style={[styles.modeBtnText, { color: mode === "restaurant" ? colors.primary : colors.foreground }]}>Restaurant</Text>
          </TouchableOpacity>
        </View>

        {mode === "food" ? (
          <View style={[styles.searchCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.inputRow, { borderColor: colors.border }]}>
              <Feather name="search" size={18} color={colors.mutedForeground} style={{ marginRight: 8 }} />
              <TextInput
                style={[styles.input, { color: colors.foreground }]}
                value={foodInput}
                onChangeText={setFoodInput}
                 placeholder="For example, apple"
                 accessibilityLabel="Food name"
                placeholderTextColor={colors.mutedForeground}
                returnKeyType="search"
                onSubmitEditing={() => handleFoodCheck()}
                editable={!isBusy}
              />
              {foodInput.length > 0 && (
                 <TouchableOpacity onPress={() => setFoodInput("")} style={styles.clearBtn} accessibilityRole="button" accessibilityLabel="Clear food name">
                  <Feather name="x" size={16} color={colors.mutedForeground} />
                </TouchableOpacity>
              )}
            </View>

            <Text style={[styles.inputHint, { color: colors.mutedForeground }]}>
               Enter a food name, then choose Check food.
            </Text>

            <View style={styles.qtyRow}>
               <Text style={[styles.qtyLabel, { color: colors.foreground }]}>How many servings?</Text>
              <View style={[styles.stepperRow, { borderColor: colors.border }]}>
                <TouchableOpacity
                  onPress={() => setServings((s) => Math.max(0.5, Math.round((s - 0.5) * 10) / 10))}
                  disabled={isBusy || servings <= 0.5}
                  style={styles.stepBtn}
                   accessibilityRole="button"
                   accessibilityLabel="Remove half a serving"
                   accessibilityState={{ disabled: isBusy || servings <= 0.5 }}
                >
                  <Feather name="minus" size={15} color={servings <= 0.5 ? colors.border : colors.primary} />
                </TouchableOpacity>
                 <Text style={[styles.stepperVal, { color: colors.foreground }]} accessibilityLabel={`${servings} servings`}>{servings}</Text>
                <TouchableOpacity
                  onPress={() => setServings((s) => Math.round((s + 0.5) * 10) / 10)}
                  disabled={isBusy}
                  style={styles.stepBtn}
                   accessibilityRole="button"
                   accessibilityLabel="Add half a serving"
                >
                  <Feather name="plus" size={15} color={colors.primary} />
                </TouchableOpacity>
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
                   accessibilityRole="button"
                   accessibilityLabel={voiceInput.state === "listening" ? "Stop voice input" : "Say a food name"}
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
                onPress={() => handleFoodCheck()}
                disabled={isBusy || !foodInput.trim()}
                testID="food-check-button"
                 accessibilityRole="button"
                 accessibilityLabel="Check food"
                 accessibilityState={{ disabled: isBusy || !foodInput.trim() }}
              >
                {isBusy ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                   <Text style={styles.checkBtnText}>Check food</Text>
                )}
              </TouchableOpacity>
            </View>

            {voiceInput.state === "listening" && (
              <View style={[styles.listeningBanner, { backgroundColor: "#fef2f2" }]}>
                <Feather name="mic" size={13} color="#ef4444" />
                 <Text style={[styles.listeningText, { color: "#dc2626" }]}>Listening. Say the food name clearly.</Text>
              </View>
            )}
            {voiceInput.state === "error" && (
              <Text style={[styles.errorHint, { color: colors.mutedForeground }]}>
                 Voice input is not available here. Type a food name instead.
              </Text>
            )}
          </View>
        ) : (
          <View style={[styles.searchCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.restaurantHint, { backgroundColor: colors.secondary }]}>
              <Feather name="map-pin" size={13} color={colors.primary} />
              <Text style={[styles.restaurantHintText, { color: colors.mutedForeground }]}>
                 Enter the restaurant and the food you want to order.
              </Text>
            </View>

            <View style={[styles.inputRow, { borderColor: colors.border, marginTop: 12 }]}>
              <Feather name="map-pin" size={18} color={colors.mutedForeground} style={{ marginRight: 8 }} />
              <TextInput
                style={[styles.input, { color: colors.foreground }]}
                value={restaurantInput}
                onChangeText={setRestaurantInput}
                 placeholder="For example, Chick-fil-A"
                 accessibilityLabel="Restaurant name"
                placeholderTextColor={colors.mutedForeground}
                returnKeyType="next"
                editable={!isBusy}
                testID="restaurant-name-input"
              />
              {restaurantInput.length > 0 && (
                 <TouchableOpacity onPress={() => setRestaurantInput("")} style={styles.clearBtn} accessibilityRole="button" accessibilityLabel="Clear restaurant name">
                  <Feather name="x" size={16} color={colors.mutedForeground} />
                </TouchableOpacity>
              )}
            </View>

            <View style={[styles.inputRow, { borderColor: colors.border, marginTop: 10 }]}>
              <Feather name="coffee" size={18} color={colors.mutedForeground} style={{ marginRight: 8 }} />
              <TextInput
                style={[styles.input, { color: colors.foreground }]}
                value={menuItemInput}
                onChangeText={setMenuItemInput}
                 placeholder="For example, chicken sandwich"
                 accessibilityLabel="Menu item name"
                placeholderTextColor={colors.mutedForeground}
                returnKeyType="search"
                onSubmitEditing={() => handleRestaurantCheck()}
                editable={!isBusy}
                testID="menu-item-input"
              />
              {menuItemInput.length > 0 && (
                 <TouchableOpacity onPress={() => setMenuItemInput("")} style={styles.clearBtn} accessibilityRole="button" accessibilityLabel="Clear menu item">
                  <Feather name="x" size={16} color={colors.mutedForeground} />
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity
              style={[styles.restaurantCheckBtn, { backgroundColor: colors.primary, opacity: isBusy ? 0.7 : 1, marginTop: 12 }]}
              onPress={() => handleRestaurantCheck()}
              disabled={isBusy || !restaurantInput.trim() || !menuItemInput.trim()}
              testID="restaurant-check-button"
               accessibilityRole="button"
               accessibilityLabel="Check menu item"
               accessibilityState={{ disabled: isBusy || !restaurantInput.trim() || !menuItemInput.trim() }}
            >
              {isBusy ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <Feather name="check-circle" size={16} color="#ffffff" />
                  <Text style={styles.checkBtnText}>Check Menu Item</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}

        {isBusy && (
          <View style={[styles.skeletonCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {mode === "restaurant" && (
              <View style={[styles.skeletonAiNote, { backgroundColor: colors.secondary }]}>
                <Feather name="cpu" size={13} color={colors.primary} />
                <Text style={[styles.skeletonAiText, { color: colors.mutedForeground }]}>
                   Looking up nutrition for this restaurant meal...
                </Text>
              </View>
            )}
            <SkeletonBlock height={100} color={colors.border} />
            <SkeletonBlock height={16} widthPct={60} color={colors.border} />
            <SkeletonBlock height={12} color={colors.border} />
            <SkeletonBlock height={12} widthPct={80} color={colors.border} />
          </View>
        )}

        {isError && !isBusy && (
          <View style={[styles.errorCard, { backgroundColor: "#fef2f2", borderColor: "#fecaca" }]}>
            <Feather name="alert-circle" size={20} color="#ef4444" />
             <Text style={styles.errorCardText}>{errorMessage}</Text>
             <TouchableOpacity style={styles.retryBtn} onPress={() => mode === "food" ? handleFoodCheck() : handleRestaurantCheck()} accessibilityRole="button" accessibilityLabel="Try checking again">
               <Text style={[styles.suggestionText, { color: colors.primary }]}>Try again</Text>
             </TouchableOpacity>
          </View>
        )}

        {result && !isBusy && (
          <FoodResultCard
            result={result}
            prefillServingLabel={activeServingLabel ?? undefined}
            onDismiss={handleDismiss}
            onLogFood={() => {
              if (result) {
                const nb = result.nutrient_breakdown;
                router.push({
                  pathname: "/(tabs)/log",
                  params: {
                    prefill_food: result.food_name,
                    prefill_servings: String(result.servings ?? 1),
                    prefill_serving_label: result.serving_label ?? "",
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

        {result && !isBusy && (result.safety_rating === "Yellow" || result.safety_rating === "Red") && token && (
          <MealOptimizationCard
            optimization={optimization}
            loading={mealOptimizationMutation.isPending}
            originalFood={result.food_name}
            originalNutrients={result.nutrient_breakdown}
            originalRating={result.safety_rating as "Yellow" | "Red"}
            mealSlot={currentMealSlot}
            loggedVersion={loggedVersion}
            isLogging={logFoodMutation.isPending}
            onLogOriginal={() => {
              const nb = result.nutrient_breakdown;
              logFoodMutation.mutate(
                {
                  log_date: new Date().toISOString().slice(0, 10),
                  foods: [{
                    meal_type:    currentMealSlot,
                    food_name:    result.food_name,
                    calories:     nb?.calories      ?? null,
                    potassium_mg: nb?.potassium_mg  ?? null,
                    sodium_mg:    nb?.sodium_mg     ?? null,
                    phosphorus_mg: nb?.phosphorus_mg ?? null,
                    protein_g:    nb?.protein_g     ?? null,
                    fluid_ml:     nb?.fluid_ml      ?? null,
                  }],
                },
                { onSuccess: () => setLoggedVersion("original") }
              );
            }}
            onLogModified={() => {
              const mn = optimization?.modified_nutrients;
              logFoodMutation.mutate(
                {
                  log_date: new Date().toISOString().slice(0, 10),
                  foods: [{
                    meal_type:     currentMealSlot,
                    food_name:     optimization?.modified_food_name ?? result.food_name,
                    calories:      mn?.calories      ?? null,
                    potassium_mg:  mn?.potassium_mg  ?? null,
                    sodium_mg:     mn?.sodium_mg     ?? null,
                    phosphorus_mg: mn?.phosphorus_mg ?? null,
                    protein_g:     mn?.protein_g     ?? null,
                    fluid_ml:      mn?.fluid_ml      ?? null,
                  }],
                },
                { onSuccess: () => setLoggedVersion("modified") }
              );
            }}
          />
        )}

        {result && !isBusy && mode === "food" && (
          <View style={styles.compactSuggestions}>
             <Text style={[styles.compactSuggestionsLabel, { color: colors.foreground }]}>Check another food</Text>
            <View style={styles.compactChips}>
              {FOOD_SUGGESTIONS.slice(0, 4).map((s) => (
                <TouchableOpacity
                  key={s}
                  style={[styles.suggestionChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={() => handleSuggestion(s)}
                   accessibilityRole="button"
                   accessibilityLabel={`Check ${s}`}
                >
                  <Text style={[styles.suggestionText, { color: colors.foreground }]}>{s}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {result && !isBusy && mode === "restaurant" && (
          <View style={styles.compactSuggestions}>
             <Text style={[styles.compactSuggestionsLabel, { color: colors.foreground }]}>Check another restaurant meal</Text>
            <View style={styles.compactChips}>
              {RESTAURANT_SUGGESTIONS.slice(0, 3).map((s) => (
                <TouchableOpacity
                  key={`${s.restaurant}-${s.item}`}
                  style={[styles.suggestionChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={() => handleRestaurantSuggestion(s.restaurant, s.item)}
                   accessibilityRole="button"
                   accessibilityLabel={`Check ${s.item} at ${s.restaurant}`}
                >
                   <Text style={[styles.suggestionText, { color: colors.foreground }]}>{s.restaurant}: {s.item}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {!result && !isBusy && !isError && mode === "food" && (
          <View style={styles.suggestionsSection}>
             <Text style={[styles.suggestionsLabel, { color: colors.foreground }]}>Or tap a food to check it</Text>
            <View style={styles.suggestions}>
              {FOOD_SUGGESTIONS.map((s) => (
                <TouchableOpacity
                  key={s}
                  style={[styles.suggestionChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={() => handleSuggestion(s)}
                   accessibilityRole="button"
                   accessibilityLabel={`Check ${s}`}
                >
                  <Text style={[styles.suggestionText, { color: colors.foreground }]}>{s}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {!result && !isBusy && !isError && mode === "restaurant" && (
          <View style={styles.suggestionsSection}>
             <Text style={[styles.suggestionsLabel, { color: colors.foreground }]}>Or tap a meal to check it</Text>
            <View style={styles.restaurantSuggestions}>
              {RESTAURANT_SUGGESTIONS.map((s) => (
                <TouchableOpacity
                  key={`${s.restaurant}-${s.item}`}
                  style={[styles.restaurantChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={() => handleRestaurantSuggestion(s.restaurant, s.item)}
                   accessibilityRole="button"
                   accessibilityLabel={`Check ${s.item} at ${s.restaurant}`}
                >
                  <View style={styles.restaurantChipInner}>
                    <Text style={[styles.restaurantChipName, { color: colors.primary }]}>{s.restaurant}</Text>
                    <Text style={[styles.restaurantChipItem, { color: colors.mutedForeground }]}>{s.item}</Text>
                  </View>
                  <Feather name="chevron-right" size={14} color={colors.mutedForeground} />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  container: { paddingHorizontal: 20 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 },
  title: { fontSize: 26, fontFamily: "Rubik_700Bold" },
  subtitle: { fontSize: 16, lineHeight: 24, fontFamily: "Rubik_400Regular", marginTop: 8, maxWidth: 280 },
  modeToggle: {
    flexDirection: "row", borderRadius: 14, borderWidth: 1, padding: 4, marginBottom: 16,
  },
  modeBtn: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 6, minHeight: 52, paddingVertical: 9, borderRadius: 10,
  },
  modeBtnText: { fontSize: 16, fontFamily: "Rubik_600SemiBold", flexShrink: 1 },
  searchCard: {
    borderRadius: 20, borderWidth: 1, padding: 16, marginBottom: 16,
    shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2,
  },
  restaurantHint: {
    flexDirection: "row", alignItems: "flex-start", gap: 6, padding: 10, borderRadius: 10,
  },
  restaurantHintText: { flex: 1, fontSize: 16, fontFamily: "Rubik_400Regular", lineHeight: 24 },
  inputRow: { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 14, minHeight: 56 },
  input: { flex: 1, minWidth: 0, minHeight: 56, fontSize: 17, fontFamily: "Rubik_400Regular" },
  clearBtn: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  inputHint: { fontSize: 16, lineHeight: 24, fontFamily: "Rubik_400Regular", marginTop: 10, marginBottom: 4 },
  qtyRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, marginTop: 16 },
  qtyLabel: { width: "100%", fontSize: 17, fontFamily: "Rubik_500Medium" },
  stepperRow: { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderRadius: 10, minHeight: 52 },
  stepBtn: { width: 48, minHeight: 52, alignItems: "center", justifyContent: "center" },
  stepperVal: { minWidth: 48, textAlign: "center", fontSize: 18, fontFamily: "Rubik_500Medium" },
  micBtn: { minWidth: 52, minHeight: 52, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  checkBtn: { width: "100%", minHeight: 54, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  restaurantCheckBtn: { minHeight: 54, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  checkBtnText: { color: "#ffffff", fontSize: 17, fontFamily: "Rubik_600SemiBold" },
  listeningBanner: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10, padding: 8, borderRadius: 8 },
  listeningText: { fontSize: 16, fontFamily: "Rubik_500Medium", flexShrink: 1 },
  errorHint: { fontSize: 16, fontFamily: "Rubik_400Regular", marginTop: 8, textAlign: "center" },
  skeletonCard: { borderRadius: 20, borderWidth: 1, padding: 20, marginBottom: 16 },
  skeletonAiNote: { flexDirection: "row", alignItems: "center", gap: 6, padding: 10, borderRadius: 10, marginBottom: 14 },
  skeletonAiText: { fontSize: 16, fontFamily: "Rubik_400Regular", flex: 1 },
  errorCard: { flexDirection: "row", flexWrap: "wrap", gap: 10, alignItems: "center", borderRadius: 14, borderWidth: 1, padding: 16, marginBottom: 16 },
  errorCardText: { flex: 1, fontSize: 16, fontFamily: "Rubik_400Regular", color: "#dc2626", lineHeight: 24 },
  retryBtn: { minHeight: 48, justifyContent: "center", paddingHorizontal: 16 },
  suggestionsSection: {},
  suggestionsLabel: { fontSize: 20, fontFamily: "Rubik_500Medium", marginBottom: 12 },
  suggestions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  suggestionChip: { paddingHorizontal: 16, minHeight: 50, justifyContent: "center", borderRadius: 16, borderWidth: 1 },
  suggestionText: { fontSize: 16, fontFamily: "Rubik_500Medium" },
  restaurantSuggestions: { gap: 8 },
  restaurantChip: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 12, minHeight: 60, borderRadius: 14, borderWidth: 1 },
  restaurantChipInner: { flex: 1 },
  restaurantChipName: { fontSize: 17, fontFamily: "Rubik_600SemiBold" },
  restaurantChipItem: { fontSize: 16, fontFamily: "Rubik_400Regular", marginTop: 4 },
  compactSuggestions: { marginBottom: 8 },
  compactSuggestionsLabel: { fontSize: 20, fontFamily: "Rubik_500Medium", marginBottom: 8 },
  compactChips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
