import React, { useState, useCallback, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Modal,
  TextInput,
  FlatList,
  Image,
  Platform,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { Feather } from "@expo/vector-icons";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useColors } from "@/hooks/useColors";
import { apiFetch, getApiBaseUrl } from "@/lib/apiClient";
import { useAuth } from "@/contexts/AuthContext";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import * as Haptics from "expo-haptics";

type MealType = "breakfast" | "lunch" | "dinner" | "snack";
type TabId = "plan" | "favorites" | "shopping";

interface Ingredient {
  name: string;
  quantity: number;
  unit: string;
}

interface Meal {
  meal_id: string;
  meal_name: string;
  meal_type: MealType;
  cuisine_type?: string | null;
  calories?: number | null;
  protein_g?: number | null;
  potassium_mg?: number | null;
  sodium_mg?: number | null;
  phosphorus_mg?: number | null;
  fluid_ml?: number | null;
  ingredients?: Ingredient[] | null;
  recipe_steps?: string[] | null;
}

interface ShoppingItem {
  name: string;
  quantity?: number;
  unit?: string;
  category: string;
  checked: boolean;
  source?: "manual" | "meal";
}

interface ShoppingList {
  shopping_list_id: string;
  list_date: string;
  items: ShoppingItem[];
}

const MEAL_TYPE_CONFIG: Record<MealType, { label: string; icon: string; color: string; bg: string }> = {
  breakfast: { label: "Breakfast", icon: "sunrise", color: "#f59e0b", bg: "#fef3c7" },
  lunch: { label: "Lunch", icon: "sun", color: "#10b981", bg: "#d1fae5" },
  dinner: { label: "Dinner", icon: "moon", color: "#6366f1", bg: "#ede9fe" },
  snack: { label: "Snack", icon: "coffee", color: "#ec4899", bg: "#fce7f3" },
};

const MEAL_TYPES: MealType[] = ["breakfast", "lunch", "dinner", "snack"];
const SHOPPING_CATEGORIES = ["Produce", "Proteins", "Grains", "Dairy", "Pantry", "Beverages", "Manual", "Other"];

function MealPhoto({ meal, height }: { meal: Meal; height: number }) {
  const colors = useColors();
  const { token } = useAuth();
  const [webUri, setWebUri] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading");
  const imageUrl = `${getApiBaseUrl()}/api/meals/${encodeURIComponent(meal.meal_id)}/image`;

  React.useEffect(() => {
    if (Platform.OS !== "web" || !token) return;
    const controller = new AbortController();
    let objectUrl: string | null = null;
    setStatus("loading");
    setWebUri(null);
    fetch(imageUrl, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Image unavailable (${res.status})`);
        return res.blob();
      })
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setWebUri(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imageUrl, token, attempt]);

  const uri = Platform.OS === "web" ? webUri : imageUrl;
  return (
    <View>
      <View style={[photoStyles.frame, { height, backgroundColor: colors.muted }]}>
        {uri && status !== "error" && (
          <Image
            source={{ uri, ...(Platform.OS === "web" ? {} : { headers: token ? { Authorization: `Bearer ${token}` } : {} }) }}
            style={photoStyles.image}
            resizeMode="cover"
            accessible
            accessibilityLabel={`AI-made picture for ${meal.meal_name}. Check the written ingredients.`}
            onLoad={() => setStatus("loaded")}
            onError={() => setStatus("error")}
          />
        )}
        {status !== "loaded" && (
          <View style={[photoStyles.overlay, { backgroundColor: colors.muted }]}>
            {status === "loading" ? (
              <>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={[photoStyles.message, { color: colors.foreground }]}>Making a picture of this meal…</Text>
              </>
            ) : (
              <TouchableOpacity
                onPress={() => { setStatus("loading"); setWebUri(null); setAttempt((n) => n + 1); }}
                accessibilityRole="button"
                accessibilityLabel={`Picture unavailable for ${meal.meal_name}. Try again`}
                style={photoStyles.retry}
              >
                <Feather name="image" size={30} color={colors.primary} />
                <Text style={[photoStyles.message, { color: colors.foreground }]}>Picture not ready for {meal.meal_name}</Text>
                <Text style={[photoStyles.retryText, { color: colors.primary }]}>Try again</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
      <Text style={[photoStyles.note, { color: colors.foreground }]}>
        AI-made picture of this recipe. Check the foods listed below.
      </Text>
    </View>
  );
}
const photoStyles = StyleSheet.create({
  frame: { borderRadius: 12, overflow: "hidden", width: "100%" },
  image: { width: "100%", height: "100%" },
  overlay: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", padding: 16, gap: 10 },
  message: { textAlign: "center", fontFamily: "Rubik_500Medium", fontSize: 17, lineHeight: 24 },
  retry: { minHeight: 52, alignItems: "center", justifyContent: "center", gap: 8 },
  retryText: { fontFamily: "Rubik_600SemiBold", fontSize: 17 },
  note: { marginTop: 8, marginBottom: 10, fontSize: 16, lineHeight: 23, fontFamily: "Rubik_400Regular" },
});

function shoppingItemFromIngredient(ingredient: Ingredient): ShoppingItem {
  const name = ingredient.name.trim();
  const normalizedName = name.toLowerCase();
  const normalizedUnit = ingredient.unit.trim().toLowerCase();
  const isGramAmount = ["g", "gram", "grams"].includes(normalizedUnit);
  const isSmallSeasoning = /powder|seasoning|spice|salt|pepper flakes|dried|extract/.test(normalizedName)
    && ["tsp", "teaspoon", "teaspoons", "tbsp", "tablespoon", "tablespoons"].includes(normalizedUnit);

  if (isSmallSeasoning) {
    return { name, category: "Pantry", checked: false, source: "meal" };
  }

  const countableProduce: Array<{ pattern: RegExp; gramsEach: number }> = [
    { pattern: /bell pepper|capsicum/, gramsEach: 120 },
    { pattern: /\bapple\b/, gramsEach: 180 },
    { pattern: /\bonion\b/, gramsEach: 150 },
    { pattern: /\bcucumber\b/, gramsEach: 250 },
    { pattern: /\bzucchini\b/, gramsEach: 200 },
    { pattern: /\bcarrot\b/, gramsEach: 70 },
    { pattern: /\blemon\b|\blime\b/, gramsEach: 80 },
  ];
  const produce = countableProduce.find(({ pattern }) => pattern.test(normalizedName));
  if (produce && isGramAmount) {
    return {
      name,
      quantity: Math.max(1, Math.round(ingredient.quantity / produce.gramsEach)),
      category: "Produce",
      checked: false,
      source: "meal",
    };
  }

  return {
    name,
    quantity: ingredient.quantity,
    unit: ingredient.unit,
    category: "Other",
    checked: false,
    source: "meal",
  };
}

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getWeekDays() {
  const today = new Date();
  const days: { label: string; date: string; isToday: boolean }[] = [];
  const sunday = new Date(today);
  sunday.setDate(today.getDate() - today.getDay());
  for (let i = 0; i < 7; i++) {
    const d = new Date(sunday);
    d.setDate(sunday.getDate() + i);
    const dateStr = toLocalDateStr(d);
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    days.push({ label: dayNames[d.getDay()], date: dateStr, isToday: dateStr === toLocalDateStr(today) });
  }
  return days;
}

function MealCard({
  meal,
  colors,
  onPress,
  onSwap,
  preference,
  onPreference,
  isPreferencePending,
  onLog,
  isLogging,
  isLogged,
}: {
  meal: Meal;
  colors: ReturnType<typeof useColors>;
  onPress: () => void;
  onSwap?: () => void;
  preference: boolean | null;
  onPreference: (liked: boolean) => void;
  isPreferencePending: boolean;
  onLog?: () => void;
  isLogging?: boolean;
  isLogged?: boolean;
}) {
  const cfg = MEAL_TYPE_CONFIG[meal.meal_type];
  return (
    <TouchableOpacity
      style={[mcStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={`${cfg.label}: ${meal.meal_name}. See recipe`}
    >
      <View style={mcStyles.header}>
        <Text style={[mcStyles.typeLabel, { color: colors.foreground }]}>{cfg.label}</Text>
        <View style={mcStyles.headerRight}>
          <TouchableOpacity
            onPress={(event) => { event.stopPropagation(); onPreference(preference === true ? false : true); }}
            disabled={isPreferencePending}
            accessibilityRole="button"
            accessibilityLabel={`${preference === true ? "Remove from saved meals" : "Save meal"}: ${meal.meal_name}`}
            accessibilityState={{ selected: preference === true, disabled: isPreferencePending }}
            style={mcStyles.headerAction}
          >
            <Feather name="heart" size={23} color={preference === true ? colors.destructive : colors.foreground} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={(event) => { event.stopPropagation(); onPreference(false); }}
            disabled={isPreferencePending}
            accessibilityRole="button"
            accessibilityLabel={`${preference === false ? "Disliked" : "Dislike"} ${meal.meal_name}`}
            accessibilityState={{ selected: preference === false, disabled: isPreferencePending }}
            style={mcStyles.headerAction}
          >
            <Feather name="thumbs-down" size={23} color={preference === false ? colors.primary : colors.foreground} />
          </TouchableOpacity>
        </View>
      </View>
      <MealPhoto key={meal.meal_id} meal={meal} height={170} />
      <Text style={[mcStyles.name, { color: colors.foreground }]}>{meal.meal_name}</Text>
      {!!meal.ingredients?.length && (
        <Text style={[mcStyles.summary, { color: colors.foreground }]} numberOfLines={2}>
          Made with {meal.ingredients.slice(0, 3).map((item) => item.name).join(", ")}
        </Text>
      )}
      <View style={mcStyles.footer}>
        <Text style={[mcStyles.viewDetail, { color: colors.primary }]}>See recipe and food facts →</Text>
        <View style={mcStyles.footerActions}>
          {onSwap && (
            <TouchableOpacity onPress={(event) => { event.stopPropagation(); onSwap(); }} accessibilityRole="button" accessibilityLabel={`Change ${meal.meal_name}`} style={[mcStyles.swapBtn, { borderColor: colors.primary }]}>
              <Feather name="refresh-cw" size={19} color={colors.primary} />
              <Text style={[mcStyles.swapBtnText, { color: colors.primary }]}>Change</Text>
            </TouchableOpacity>
          )}
          {onLog && (
            <TouchableOpacity
              onPress={(event) => { event.stopPropagation(); onLog(); }}
              disabled={isLogging || isLogged}
              accessibilityRole="button"
              accessibilityLabel={`${isLogged ? "Logged" : "Log"} ${meal.meal_name}`}
              style={[mcStyles.swapBtn, { borderColor: isLogged ? colors.success : colors.primary }]}
            >
              {isLogging ? <ActivityIndicator size="small" color={colors.primary} /> : <Feather name={isLogged ? "check" : "plus-circle"} size={19} color={isLogged ? colors.success : colors.primary} />}
              <Text style={[mcStyles.swapBtnText, { color: isLogged ? colors.success : colors.primary }]}>{isLogged ? "Added" : "I ate this"}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}
const mcStyles = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 18 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  typeLabel: { fontSize: 20, fontFamily: "Rubik_700Bold" },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 4 },
  headerAction: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  name: { fontSize: 21, fontFamily: "Rubik_600SemiBold", marginBottom: 6, lineHeight: 27 },
  summary: { fontSize: 17, lineHeight: 24, fontFamily: "Rubik_400Regular", marginBottom: 10 },
  footer: { gap: 8 },
  footerActions: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  swapBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 12, minHeight: 48, flex: 1 },
  swapBtnText: { fontSize: 16, fontFamily: "Rubik_600SemiBold" },
  viewDetail: { fontSize: 17, lineHeight: 24, fontFamily: "Rubik_600SemiBold", marginBottom: 6 },
});

function RecipeDetailModal({
  meal,
  visible,
  onClose,
  colors,
  initialLiked,
  onPreferenceChange,
  onAddIngredient,
  onRegenerate,
}: {
  meal: Meal | null;
  visible: boolean;
  onClose: () => void;
  colors: ReturnType<typeof useColors>;
  initialLiked: boolean | null;
  onPreferenceChange: (mealId: string, liked: boolean) => void;
  onAddIngredient: (ingredient: Ingredient) => Promise<void>;
  onRegenerate: () => void;
}) {
  const [liked, setLiked] = useState<boolean | null>(initialLiked);
  const [qaMessages, setQaMessages] = useState<{ role: "user" | "ai"; text: string }[]>([]);
  const [qaInput, setQaInput] = useState("");
  const [qaLoading, setQaLoading] = useState(false);
  const [showQA, setShowQA] = useState(false);
  const [addingIngredient, setAddingIngredient] = useState<string | null>(null);
  const [addedIngredients, setAddedIngredients] = useState<Set<string>>(new Set());
  const qaScrollRef = useRef<ScrollView>(null);
  const voice = useVoiceInput((text) => setQaInput(text));

  const prefMutation = useMutation({
    mutationFn: ({ meal_id, liked }: { meal_id: string; liked: boolean }) =>
      apiFetch("/api/meals/preference", { method: "POST", body: JSON.stringify({ meal_id, liked }) }),
    onSuccess: (_, vars) => {
      onPreferenceChange(vars.meal_id, vars.liked);
    },
    onError: () => {
      setLiked(initialLiked);
      Alert.alert("Couldn’t save preference", "Please try again.");
    },
  });

  const handlePref = (l: boolean) => {
    if (!meal) return;
    if (liked === l || prefMutation.isPending) return;
    const nextLiked = l;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setLiked(nextLiked);
    prefMutation.mutate({ meal_id: meal.meal_id, liked: nextLiked });
  };

  const submitQA = async () => {
    if (!meal || !qaInput.trim()) return;
    const q = qaInput.trim();
    setQaInput("");
    setQaMessages((prev) => [...prev, { role: "user", text: q }]);
    setQaLoading(true);
    try {
      const res = await apiFetch<{ answer: string }>("/api/recipe/qa", {
        method: "POST",
        body: JSON.stringify({ meal_id: meal.meal_id, question_text: q }),
      });
      setQaMessages((prev) => [...prev, { role: "ai", text: res.answer }]);
      setTimeout(() => qaScrollRef.current?.scrollToEnd({ animated: true }), 100);
    } catch {
      setQaMessages((prev) => [...prev, { role: "ai", text: "Sorry, I couldn't answer that. Please try again." }]);
    } finally {
      setQaLoading(false);
    }
  };

  React.useEffect(() => {
    setLiked(initialLiked);
    setQaMessages([]);
    setQaInput("");
    setShowQA(false);
    setAddingIngredient(null);
    setAddedIngredients(new Set());
  }, [meal?.meal_id, initialLiked]);

  const addIngredient = async (ingredient: Ingredient) => {
    const key = ingredient.name.trim().toLowerCase();
    setAddingIngredient(key);
    try {
      await onAddIngredient(ingredient);
      setAddedIngredients((current) => new Set([...current, key]));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Alert.alert("Couldn’t add ingredient", "Please try adding it to your shopping list again.");
    } finally {
      setAddingIngredient(null);
    }
  };

  if (!meal) return null;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[rdStyles.container, { backgroundColor: colors.background }]}
        behavior="padding"
        keyboardVerticalOffset={0}
      >
        <View style={[rdStyles.dragHandle, { backgroundColor: colors.border }]} />
        <View style={[rdStyles.header, { borderBottomColor: colors.border }]}>
          <TouchableOpacity onPress={onClose} style={rdStyles.closeBtn} accessibilityRole="button" accessibilityLabel="Close recipe">
            <Feather name="x" size={26} color={colors.foreground} />
          </TouchableOpacity>
          <Text style={[rdStyles.title, { color: colors.foreground }]} numberOfLines={2}>{meal.meal_name}</Text>
          <View style={rdStyles.prefButtons}>
            <TouchableOpacity
              style={[rdStyles.prefBtn, liked === true && { backgroundColor: "#fee2e2", borderColor: "#ef4444" }, { borderColor: colors.border }]}
              onPress={() => handlePref(true)}
              disabled={prefMutation.isPending}
            >
              <Feather name="heart" size={18} color={liked === true ? "#ef4444" : colors.mutedForeground} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[rdStyles.prefBtn, liked === false && { backgroundColor: "#f1f5f9" }, { borderColor: colors.border }]}
              onPress={() => handlePref(false)}
              disabled={prefMutation.isPending}
            >
              <Feather name="thumbs-down" size={18} color={liked === false ? colors.foreground : colors.mutedForeground} />
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView
          style={rdStyles.scroll}
          contentContainerStyle={rdStyles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        >
          <MealPhoto key={meal.meal_id} meal={meal} height={190} />
          <Text style={[rdStyles.mealName, { color: colors.foreground }]}>{meal.meal_name}</Text>
          <Text style={[rdStyles.simpleHelp, { color: colors.foreground }]}>Check the foods and amounts below. Your care team can help you decide if this meal is right for you.</Text>

          {meal.ingredients && meal.ingredients.length > 0 && (
            <View style={[rdStyles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[rdStyles.sectionTitle, { color: colors.foreground }]}>What you need</Text>
              {meal.ingredients.map((ing, i) => {
                const key = ing.name.trim().toLowerCase();
                const isAdding = addingIngredient === key;
                const isAdded = addedIngredients.has(key);
                return (
                  <View key={`${key}-${i}`} style={[rdStyles.ingRow, i < meal.ingredients!.length - 1 && { borderBottomColor: colors.border, borderBottomWidth: 1 }]}>
                    <Text style={[rdStyles.ingName, { color: colors.foreground }]}>{ing.name}</Text>
                    <Text style={[rdStyles.ingQty, { color: colors.foreground }]}>{ing.quantity} {ing.unit}</Text>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`${isAdded ? "Added" : "Add"} ${ing.name} to shopping list`}
                      onPress={() => addIngredient(ing)}
                      disabled={isAdding || isAdded}
                      style={[
                        rdStyles.addIngredientBtn,
                        {
                          backgroundColor: isAdded ? colors.primary : colors.background,
                          borderColor: isAdded ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      {isAdding ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Feather name={isAdded ? "check" : "plus"} size={22} color={isAdded ? colors.primaryForeground : colors.primary} />
                      )}
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}

          {meal.recipe_steps && meal.recipe_steps.length > 0 && (
            <View style={[rdStyles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[rdStyles.sectionTitle, { color: colors.foreground }]}>How to make it</Text>
              {meal.recipe_steps.map((step, i) => (
                <View key={i} style={rdStyles.stepRow}>
                  <View style={[rdStyles.stepNum, { backgroundColor: colors.primary }]}>
                    <Text style={[rdStyles.stepNumText, { color: colors.primaryForeground }]}>{i + 1}</Text>
                  </View>
                  <Text style={[rdStyles.stepText, { color: colors.foreground }]}>{step}</Text>
                </View>
              ))}
            </View>
          )}

          <View style={[rdStyles.nutrientCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[rdStyles.sectionTitle, { color: colors.foreground }]}>Food facts for one serving</Text>
            <View style={rdStyles.nutrientGrid}>
              {[
                { label: "Calories", val: meal.calories, unit: "kcal" },
                { label: "Protein", val: meal.protein_g, unit: "g" },
                { label: "Potassium", val: meal.potassium_mg, unit: "mg" },
                { label: "Sodium", val: meal.sodium_mg, unit: "mg" },
                { label: "Phosphorus", val: meal.phosphorus_mg, unit: "mg" },
                { label: "Fluid", val: meal.fluid_ml, unit: "ml" },
              ]
                .filter((n) => n.val != null)
                .map((n) => (
                  <View key={n.label} style={[rdStyles.nutrientCell, { backgroundColor: colors.background }]}>
                    <Text style={[rdStyles.nutrientVal, { color: colors.foreground }]}>{Math.round(n.val!)} {n.unit}</Text>
                    <Text style={[rdStyles.nutrientLabel, { color: colors.mutedForeground }]}>{n.label}</Text>
                  </View>
                ))}
            </View>
          </View>

          <TouchableOpacity
            style={[rdStyles.qaToggle, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={onRegenerate}
            accessibilityRole="button"
            accessibilityLabel={`Try a different meal instead of ${meal.meal_name}`}
          >
            <Feather name="refresh-cw" size={18} color={colors.primary} />
            <Text style={[rdStyles.qaToggleText, { color: colors.primary }]}>Try a different meal</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[rdStyles.qaToggle, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => setShowQA((v) => !v)}
          >
            <Feather name="message-circle" size={18} color={colors.primary} />
            <Text style={[rdStyles.qaToggleText, { color: colors.primary }]}>Ask about this meal</Text>
            <Feather name={showQA ? "chevron-up" : "chevron-down"} size={16} color={colors.primary} />
          </TouchableOpacity>

          {showQA && (
            <View style={[rdStyles.qaPanel, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <ScrollView
                ref={qaScrollRef}
                style={rdStyles.qaMessages}
                contentContainerStyle={{ paddingBottom: 8 }}
                showsVerticalScrollIndicator={false}
              >
                {qaMessages.length === 0 && (
                  <Text style={[rdStyles.qaEmpty, { color: colors.mutedForeground }]}>
                    Ask about an ingredient or how to make this meal.
                  </Text>
                )}
                {qaMessages.map((msg, i) => (
                  <View key={i} style={[rdStyles.bubble, msg.role === "user" ? rdStyles.userBubble : rdStyles.aiBubble, { backgroundColor: msg.role === "user" ? colors.primary : colors.background, borderColor: colors.border }]}>
                    <Text style={[rdStyles.bubbleText, { color: msg.role === "user" ? "#fff" : colors.foreground }]}>{msg.text}</Text>
                  </View>
                ))}
                {qaLoading && (
                  <View style={[{ backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 12, alignSelf: "flex-start" as const, marginBottom: 8 }]}>
                    <ActivityIndicator size="small" color={colors.primary} />
                  </View>
                )}
              </ScrollView>
              <View style={[rdStyles.qaInputRow, { borderTopColor: colors.border }]}>
                <TextInput
                  style={[rdStyles.qaInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }]}
                  placeholder="Ask a question..."
                  placeholderTextColor={colors.mutedForeground}
                  value={qaInput}
                  onChangeText={setQaInput}
                  onSubmitEditing={submitQA}
                  returnKeyType="send"
                />
                {voice.isSupported && (
                  <TouchableOpacity
                    style={[rdStyles.micBtn, { backgroundColor: voice.state === "listening" ? "#fee2e2" : colors.background, borderColor: colors.border }]}
                    onPress={() => voice.state === "listening" ? voice.stop() : voice.start()}
                  >
                    <Feather name="mic" size={16} color={voice.state === "listening" ? "#ef4444" : colors.mutedForeground} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[rdStyles.sendBtn, { backgroundColor: colors.primary, opacity: qaInput.trim() ? 1 : 0.5 }]}
                  onPress={submitQA}
                  disabled={!qaInput.trim() || qaLoading}
                >
                  <Feather name="send" size={15} color="#fff" />
                </TouchableOpacity>
              </View>
            </View>
          )}
          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
const rdStyles = StyleSheet.create({
  container: { flex: 1 },
  dragHandle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginTop: 8, marginBottom: 4 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, gap: 12 },
  closeBtn: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 19, fontFamily: "Rubik_600SemiBold", lineHeight: 25 },
  prefButtons: { flexDirection: "row", gap: 8 },
  prefBtn: { width: 48, height: 48, borderRadius: 10, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 16 },
  mealName: { fontSize: 24, lineHeight: 31, fontFamily: "Rubik_700Bold", marginTop: 12, marginBottom: 8 },
  simpleHelp: { fontSize: 17, lineHeight: 25, fontFamily: "Rubik_400Regular", marginBottom: 18 },
  nutrientCard: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 14 },
  sectionTitle: { fontSize: 20, lineHeight: 26, fontFamily: "Rubik_600SemiBold", marginBottom: 12 },
  nutrientGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  nutrientCell: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, minWidth: 80, alignItems: "center" },
  nutrientVal: { fontSize: 17, fontFamily: "Rubik_700Bold" },
  nutrientLabel: { fontSize: 15, fontFamily: "Rubik_400Regular", marginTop: 2 },
  section: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 14 },
  ingRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
  ingName: { fontSize: 17, lineHeight: 24, fontFamily: "Rubik_400Regular", flex: 1 },
  ingQty: { fontSize: 17, fontFamily: "Rubik_500Medium", maxWidth: 85 },
  addIngredientBtn: { width: 48, height: 48, borderRadius: 10, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  stepRow: { flexDirection: "row", gap: 12, marginBottom: 12, alignItems: "flex-start" },
  stepNum: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  stepNumText: { fontSize: 17, fontFamily: "Rubik_700Bold" },
  stepText: { flex: 1, fontSize: 18, fontFamily: "Rubik_400Regular", lineHeight: 26 },
  qaToggle: { flexDirection: "row", alignItems: "center", gap: 8, padding: 14, minHeight: 52, borderRadius: 14, borderWidth: 1, marginBottom: 12 },
  qaToggleText: { flex: 1, fontSize: 17, fontFamily: "Rubik_600SemiBold" },
  qaPanel: { borderRadius: 14, borderWidth: 1, marginBottom: 14, overflow: "hidden" },
  qaMessages: { maxHeight: 260, padding: 12 },
  qaEmpty: { fontSize: 17, fontFamily: "Rubik_400Regular", textAlign: "center", paddingVertical: 16, lineHeight: 24 },
  bubble: { borderRadius: 12, padding: 12, marginBottom: 8, maxWidth: "85%" },
  userBubble: { alignSelf: "flex-end" },
  aiBubble: { alignSelf: "flex-start", borderWidth: 1 },
  bubbleText: { fontSize: 17, fontFamily: "Rubik_400Regular", lineHeight: 25 },
  qaInputRow: { flexDirection: "row", gap: 8, padding: 12, borderTopWidth: 1, alignItems: "center" },
  qaInput: { flex: 1, borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 17, fontFamily: "Rubik_400Regular" },
  micBtn: { width: 48, height: 48, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  sendBtn: { width: 48, height: 48, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});

function SwapModal({
  visible,
  onClose,
  meal,
  colors,
  favorites,
  onSwapWithFavorite,
  onGenerateNew,
  isGenerating,
}: {
  visible: boolean;
  onClose: () => void;
  meal: Meal | null;
  colors: ReturnType<typeof useColors>;
  favorites: Meal[];
  onSwapWithFavorite: (replacement: Meal) => void;
  onGenerateNew: (preferences: { cuisine?: string; suggestion: string }) => void;
  isGenerating: boolean;
}) {
  const cuisines = ["American", "Italian", "Mexican", "Mediterranean", "Asian", "Indian"];
  const [cuisine, setCuisine] = useState("");
  const [suggestion, setSuggestion] = useState("");
  React.useEffect(() => {
    if (visible) {
      setCuisine("");
      setSuggestion("");
    }
  }, [visible, meal?.meal_id]);
  const compatibleFavorites = favorites.filter((f) => f.meal_type === meal?.meal_type);
  const canGenerate = suggestion.trim().length >= 2;
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[swapStyles.container, { backgroundColor: colors.background }]}
        behavior="padding"
        keyboardVerticalOffset={0}
      >
        <View style={[swapStyles.dragHandle, { backgroundColor: colors.border }]} />
        <View style={[swapStyles.header, { borderBottomColor: colors.border }]}>
          <Text style={[swapStyles.title, { color: colors.foreground }]}>
            Swap {meal ? MEAL_TYPE_CONFIG[meal.meal_type].label : "meal"}
          </Text>
          <TouchableOpacity onPress={onClose}>
            <Feather name="x" size={22} color={colors.foreground} />
          </TouchableOpacity>
        </View>
        <FlatList
          data={compatibleFavorites}
          keyExtractor={(item) => item.meal_id}
          ListHeaderComponent={
            <View>
              <Text style={[swapStyles.promptTitle, { color: colors.foreground }]}>What would you like?</Text>
              <Text style={[swapStyles.promptHelp, { color: colors.mutedForeground }]}>
                 Tell us a food you want. We’ll try to make a meal that fits your food limits.
              </Text>
              <Text style={[swapStyles.fieldLabel, { color: colors.foreground }]}>Cuisine (optional)</Text>
              <View style={swapStyles.cuisineGrid}>
                {cuisines.map((option) => {
                  const selected = cuisine === option;
                  return (
                    <TouchableOpacity
                      key={option}
                      onPress={() => setCuisine(option)}
                      style={[
                        swapStyles.cuisineChip,
                        {
                          backgroundColor: selected ? colors.primary : colors.card,
                          borderColor: selected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Text style={[swapStyles.cuisineText, { color: selected ? "#fff" : colors.foreground }]}>{option}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={[swapStyles.fieldLabel, { color: colors.foreground }]}>Food you want</Text>
              <TextInput
                value={suggestion}
                onChangeText={setSuggestion}
                placeholder="For example: chicken and rice"
                placeholderTextColor={colors.mutedForeground}
                maxLength={200}
                style={[
                  swapStyles.suggestionInput,
                  { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border },
                ]}
              />
              <TouchableOpacity
                style={[
                  swapStyles.generateBtn,
                  { backgroundColor: colors.primary, opacity: canGenerate && !isGenerating ? 1 : 0.5 },
                ]}
                 onPress={() => onGenerateNew({ cuisine: cuisine || undefined, suggestion: suggestion.trim() })}
                disabled={!canGenerate || isGenerating}
              >
                {isGenerating ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Feather name="zap" size={16} color="#fff" />
                    <Text style={swapStyles.generateBtnText}>Find another meal</Text>
                  </>
                )}
              </TouchableOpacity>
              {compatibleFavorites.length > 0 && (
                <Text style={[swapStyles.favoriteTitle, { color: colors.foreground }]}>Or choose a favorite</Text>
              )}
            </View>
          }
          ListEmptyComponent={
            !isGenerating ? (
              <Text style={[swapStyles.empty, { color: colors.mutedForeground }]}>
                No favorites of this meal type yet. Like some meals to add them here.
              </Text>
            ) : null
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[swapStyles.favItem, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={() => onSwapWithFavorite(item)}
            >
              <View style={{ flex: 1 }}>
                <Text style={[swapStyles.favName, { color: colors.foreground }]}>{item.meal_name}</Text>
                {item.cuisine_type && (
                  <Text style={[swapStyles.favCuisine, { color: colors.mutedForeground }]}>{item.cuisine_type}</Text>
                )}
              </View>
              <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
          contentContainerStyle={swapStyles.list}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          renderScrollComponent={(props) => <KeyboardAwareScrollView {...props} />}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}
const swapStyles = StyleSheet.create({
  container: { flex: 1 },
  dragHandle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginTop: 8, marginBottom: 4 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16, borderBottomWidth: 1 },
  title: { fontSize: 18, fontFamily: "Rubik_600SemiBold" },
  list: { padding: 16 },
  generateBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 50, borderRadius: 14, marginBottom: 16 },
  generateBtnText: { fontSize: 17, fontFamily: "Rubik_600SemiBold", color: "#fff" },
  promptTitle: { fontSize: 20, fontFamily: "Rubik_700Bold", marginBottom: 6 },
  promptHelp: { fontSize: 17, lineHeight: 25, fontFamily: "Rubik_400Regular", marginBottom: 18 },
  fieldLabel: { fontSize: 17, fontFamily: "Rubik_600SemiBold", marginBottom: 9 },
  cuisineGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 18 },
  cuisineChip: { borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 16, minHeight: 48, justifyContent: "center" },
  cuisineText: { fontSize: 16, fontFamily: "Rubik_600SemiBold" },
  suggestionInput: { borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 52, fontSize: 17, fontFamily: "Rubik_400Regular", marginBottom: 14 },
  favoriteTitle: { fontSize: 18, fontFamily: "Rubik_600SemiBold", marginBottom: 10 },
  empty: { textAlign: "center", fontSize: 17, fontFamily: "Rubik_400Regular", paddingVertical: 24, lineHeight: 25 },
  favItem: { flexDirection: "row", alignItems: "center", padding: 14, minHeight: 56, borderRadius: 14, borderWidth: 1, marginBottom: 10 },
  favName: { fontSize: 17, fontFamily: "Rubik_500Medium", marginBottom: 2 },
  favCuisine: { fontSize: 16, fontFamily: "Rubik_400Regular" },
});

function RegenerateModal({
  meal,
  visible,
  colors,
  isGenerating,
  onClose,
  onSubmit,
}: {
  meal: Meal | null;
  visible: boolean;
  colors: ReturnType<typeof useColors>;
  isGenerating: boolean;
  onClose: () => void;
  onSubmit: (feedback: string) => void;
}) {
  const [feedback, setFeedback] = useState("");
  React.useEffect(() => setFeedback(""), [meal?.meal_id, visible]);
  const valid = feedback.trim().length >= 3;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
       <KeyboardAvoidingView style={regenStyles.backdrop} behavior="padding" keyboardVerticalOffset={0}>
        <View style={[regenStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={regenStyles.header}>
            <Text style={[regenStyles.title, { color: colors.foreground }]}>Try a different meal</Text>
            <TouchableOpacity onPress={onClose} disabled={isGenerating}>
              <Feather name="x" size={22} color={colors.foreground} />
            </TouchableOpacity>
          </View>
          <Text style={[regenStyles.help, { color: colors.mutedForeground }]}>
            What would you like instead? We’ll keep your food limits in mind.
          </Text>
          <TextInput
            value={feedback}
            onChangeText={setFeedback}
            placeholder="e.g. I want something warm, less spicy, and without rice"
            placeholderTextColor={colors.mutedForeground}
            multiline
            maxLength={300}
            autoFocus
            style={[regenStyles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.background }]}
          />
          <TouchableOpacity
            onPress={() => onSubmit(feedback.trim())}
            disabled={!valid || isGenerating}
            style={[regenStyles.button, { backgroundColor: colors.primary, opacity: valid ? 1 : 0.5 }]}
          >
            {isGenerating ? <ActivityIndicator color="#fff" /> : <Text style={regenStyles.buttonText}>Generate replacement</Text>}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
const regenStyles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 20 },
  card: { borderRadius: 18, borderWidth: 1, padding: 18 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  title: { fontSize: 19, fontFamily: "Rubik_600SemiBold" },
  help: { fontSize: 17, lineHeight: 25, fontFamily: "Rubik_400Regular", marginBottom: 14 },
  input: { minHeight: 100, borderWidth: 1.5, borderRadius: 12, padding: 12, textAlignVertical: "top", fontSize: 17, fontFamily: "Rubik_400Regular" },
  button: { height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 14 },
  buttonText: { color: "#fff", fontSize: 17, fontFamily: "Rubik_600SemiBold" },
});

export default function MealsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const topPad = isWeb ? 67 : insets.top;
  const bottomPad = isWeb ? 34 + 84 : insets.bottom + 84;
  const queryClient = useQueryClient();

  const weekDays = React.useMemo(() => getWeekDays(), []);
  const todayStr = toLocalDateStr(new Date());
  const weekStartStr = React.useMemo(() => {
    const d = new Date();
    const sunday = new Date(d);
    sunday.setDate(d.getDate() - d.getDay());
    return toLocalDateStr(sunday);
  }, []);

  const [activeTab, setActiveTab] = useState<TabId>("plan");
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [selectedMeal, setSelectedMeal] = useState<Meal | null>(null);
  const [showRecipeDetail, setShowRecipeDetail] = useState(false);
  const [swapMeal, setSwapMeal] = useState<Meal | null>(null);
  const [showSwap, setShowSwap] = useState(false);
  const [regenerateMeal, setRegenerateMeal] = useState<Meal | null>(null);
  const [justLogged, setJustLogged] = useState<Set<string>>(new Set());

  const [addShoppingItem, setAddShoppingItem] = useState("");
  const [addShoppingAmount, setAddShoppingAmount] = useState("");
  const [addShoppingUnit, setAddShoppingUnit] = useState("");
  const [showShoppingAmount, setShowShoppingAmount] = useState(false);
  const [checkingOutItems, setCheckingOutItems] = useState<Set<string>>(new Set());

  const mealsQuery = useQuery({
    queryKey: ["meals", selectedDate],
    queryFn: () => apiFetch<{ meals: Meal[]; ai_generated: boolean }>(`/api/meals?date=${selectedDate}`),
    staleTime: 5 * 60 * 1000,
  });

  const weekQuery = useQuery({
    queryKey: ["meals-week", weekStartStr],
    queryFn: () => apiFetch<{
      meals: Array<Meal & { plan_date?: string }>;
      count: number;
      complete: boolean;
    }>(`/api/meals/week?week_start=${weekStartStr}`),
    staleTime: 5 * 60 * 1000,
  });

  React.useEffect(() => {
    if (!weekQuery.data) return;
    for (const day of weekDays) {
      queryClient.setQueryData(["meals", day.date], {
        meals: weekQuery.data.meals.filter((meal) => meal.plan_date === day.date),
        ai_generated: false,
      });
    }
  }, [queryClient, weekDays, weekQuery.data]);

  const favoritesQuery = useQuery({
    queryKey: ["meals-favorites"],
    queryFn: () => apiFetch<{ meals: Meal[]; meal_preferences?: Array<{ meal_id: string; liked: boolean }> }>("/api/meals/favorites"),
    staleTime: 60 * 1000,
  });

  const dailyLogQuery = useQuery({
    queryKey: ["meal-plan-daily-log", selectedDate],
    queryFn: () => apiFetch<{ logs: Array<{ foods: Array<{ food_name: string; meal_type: string; serving_label: string | null }> }> }>(`/api/logs/daily?date=${selectedDate}`),
    enabled: activeTab === "plan",
  });

  const preferenceMutation = useMutation({
    mutationFn: ({ meal, liked }: { meal: Meal; liked: boolean }) =>
      apiFetch("/api/meals/preference", { method: "POST", body: JSON.stringify({ meal_id: meal.meal_id, liked }) }),
    onMutate: async ({ meal, liked }) => {
      await queryClient.cancelQueries({ queryKey: ["meals-favorites"] });
      const previous = queryClient.getQueryData<{ meals: Meal[]; meal_preferences?: Array<{ meal_id: string; liked: boolean }> }>(["meals-favorites"]);
      queryClient.setQueryData(["meals-favorites"], {
        ...previous,
        meals: liked
          ? [...(previous?.meals ?? []).filter((m) => m.meal_id !== meal.meal_id), meal]
          : (previous?.meals ?? []).filter((m) => m.meal_id !== meal.meal_id),
        meal_preferences: [
          ...(previous?.meal_preferences ?? []).filter((p) => p.meal_id !== meal.meal_id),
          { meal_id: meal.meal_id, liked },
        ],
      });
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(["meals-favorites"], context.previous);
      Alert.alert("Couldn’t save preference", "Please try again.");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["meals-favorites"] }),
  });

  const logMealMutation = useMutation({
    mutationFn: async ({ meal, date }: { meal: Meal; date: string }) => {
      const nutrients = [meal.calories, meal.protein_g, meal.potassium_mg, meal.sodium_mg, meal.phosphorus_mg];
      if (nutrients.some((n) => typeof n !== "number" || !Number.isFinite(n) || n < 0)) {
        throw new Error("This meal has incomplete nutrition information and cannot be logged.");
      }
      return apiFetch("/api/logs/daily", {
        method: "POST",
        body: JSON.stringify({
          log_date: date,
          foods: [{
            meal_type: meal.meal_type,
            food_name: meal.meal_name,
            servings: 1,
            serving_label: "1 planned serving",
            calories: meal.calories,
            protein_g: meal.protein_g,
            potassium_mg: meal.potassium_mg,
            sodium_mg: meal.sodium_mg,
            phosphorus_mg: meal.phosphorus_mg,
            ...(meal.fluid_ml != null ? { fluid_ml: meal.fluid_ml } : {}),
          }],
        }),
      });
    },
    onSuccess: (_response, { meal, date }) => {
      setJustLogged((previous) => new Set(previous).add(`${date}:${meal.meal_id}`));
      queryClient.invalidateQueries({ queryKey: ["meal-plan-daily-log", date] });
      queryClient.invalidateQueries({ queryKey: ["/api/logs/daily"] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
    onError: (error: Error) => {
      Alert.alert("Couldn’t log meal", error.message || "Please try again.");
    },
  });

  const shoppingQuery = useQuery({
    queryKey: ["shopping-list", weekStartStr],
    queryFn: () => apiFetch<{ shopping_list: ShoppingList | null; message?: string }>(`/api/shopping/list?date=${weekStartStr}`),
    enabled: activeTab === "shopping",
    staleTime: 2 * 60 * 1000,
  });

  const checkItemMutation = useMutation({
    mutationFn: ({ item_name, checked }: { item_name: string; checked: boolean }) =>
      apiFetch("/api/shopping/list/item", { method: "PATCH", body: JSON.stringify({ item_name, checked, list_date: weekStartStr }) }),
    onMutate: async ({ item_name, checked }) => {
      await queryClient.cancelQueries({ queryKey: ["shopping-list", weekStartStr] });
      const prev = queryClient.getQueryData<{ shopping_list: ShoppingList | null }>(["shopping-list", weekStartStr]);
      queryClient.setQueryData<{ shopping_list: ShoppingList | null }>(["shopping-list", weekStartStr], (old) => {
        if (!old?.shopping_list) return old;
        return {
          ...old,
          shopping_list: {
            ...old.shopping_list,
            items: old.shopping_list.items.map((it) =>
              it.name.toLowerCase() === item_name.toLowerCase() ? { ...it, checked } : it
            ),
          },
        };
      });
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(["shopping-list", weekStartStr], ctx.prev);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["shopping-list", weekStartStr] }),
  });

  const addShoppingMutation = useMutation({
    mutationFn: (item: ShoppingItem) =>
      apiFetch<{ shopping_list: ShoppingList }>("/api/shopping/list", {
        method: "POST",
        body: JSON.stringify({ items: [item], list_date: weekStartStr }),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(["shopping-list", weekStartStr], { shopping_list: data.shopping_list });
      setAddShoppingItem("");
      setAddShoppingAmount("");
      setAddShoppingUnit("");
      setShowShoppingAmount(false);
    },
    onError: () => {
      Alert.alert("Couldn’t add item", "Please try adding the item again.");
    },
  });

  const generatePlanMutation = useMutation({
    mutationFn: async (replaceExisting: boolean = false) => {
      const data = await apiFetch<{ meals: Array<Meal & { plan_date?: string }>; week_start: string }>("/api/meals/generate-week", {
        method: "POST",
        body: JSON.stringify({ week_start: weekStartStr, replace_existing: replaceExisting }),
      });
      if (data.meals.length !== 28) throw new Error("Incomplete weekly plan");
      return data.meals;
    },
    onSuccess: (generatedMeals) => {
      for (const day of weekDays) {
        queryClient.setQueryData(["meals", day.date], {
          meals: generatedMeals.filter((meal) => meal.plan_date === day.date),
          ai_generated: true,
        });
      }
      queryClient.setQueryData(["meals-week", weekStartStr], {
        meals: generatedMeals,
        count: generatedMeals.length,
        complete: generatedMeals.length === 28,
      });
      queryClient.invalidateQueries({ queryKey: ["meals-favorites"] });
    },
  });

  const confirmReplacePlan = () => {
    const message = "This will replace every planned meal this week. Saved favorites from this week will also be removed. Your food log will stay. Making a new week can take a few minutes. Continue?";
    if (Platform.OS === "web") {
      if (window.confirm(message)) generatePlanMutation.mutate(true);
    } else {
      Alert.alert("Replace this week's meals?", message, [
        { text: "Keep my meals", style: "cancel" },
        { text: "Replace meals", style: "destructive", onPress: () => generatePlanMutation.mutate(true) },
      ]);
    }
  };

  const replaceMealInCaches = useCallback((replacedMealId: string, newMeal: Meal) => {
    queryClient.setQueryData<{ meals: Meal[]; ai_generated: boolean }>(["meals", selectedDate], (old) => {
      if (!old) return old;
      return {
        ...old,
        meals: old.meals.map((meal) => (meal.meal_id === replacedMealId ? newMeal : meal)),
      };
    });
    queryClient.setQueryData<{
      meals: Array<Meal & { plan_date?: string }>;
      count: number;
      complete: boolean;
    }>(["meals-week", weekStartStr], (old) => {
      if (!old) return old;
      return {
        ...old,
        meals: old.meals.map((meal) => (meal.meal_id === replacedMealId ? newMeal : meal)),
      };
    });
  }, [queryClient, selectedDate, weekStartStr]);

  const regenerateMutation = useMutation({
    mutationFn: ({ meal_id, feedback }: { meal_id: string; feedback: string }) =>
      apiFetch<{ meal: Meal }>(`/api/meals/${meal_id}/regenerate`, { method: "POST", body: JSON.stringify({ feedback }) }),
    onSuccess: (data, { meal_id }) => {
      const newMeal = data.meal;
      replaceMealInCaches(meal_id, newMeal);
      queryClient.invalidateQueries({ queryKey: ["meals-favorites"] });
      setRegenerateMeal(null);
    },
  });

  const swapGenerateMutation = useMutation({
    mutationFn: ({ meal_id, date, cuisine, suggestion }: { meal_id: string; date: string; cuisine?: string; suggestion: string }) =>
      apiFetch<{ meal: Meal; replaced_meal_id: string }>(`/api/meals/${meal_id}/swap`, {
        method: "POST",
        body: JSON.stringify({ date, ...(cuisine ? { cuisine } : {}), suggestion }),
      }),
    onSuccess: (data) => {
      const newMeal = data.meal;
      const replaced = data.replaced_meal_id;
      if (newMeal && replaced) {
        replaceMealInCaches(replaced, newMeal);
      }
      queryClient.invalidateQueries({ queryKey: ["meals-favorites"] });
      setShowSwap(false);
    },
  });

  const meals = mealsQuery.data?.meals ?? [];
  const favorites = favoritesQuery.data?.meals ?? [];
  const shoppingList = shoppingQuery.data?.shopping_list;

  const preferenceById = React.useMemo(
    () => new Map(favoritesQuery.data?.meal_preferences?.map(({ meal_id, liked }) => [meal_id, liked] as const) ?? []),
    [favoritesQuery.data?.meal_preferences]
  );
  const loggedMeals = React.useMemo(
    () => new Set(dailyLogQuery.data?.logs.flatMap((log) => log.foods
      .filter((food) => food.serving_label === "1 planned serving")
      .map((food) => `${food.meal_type}:${food.food_name}`)) ?? []),
    [dailyLogQuery.data]
  );

  const mealsByType = React.useMemo(() => {
    const map: Partial<Record<MealType, Meal[]>> = {};
    for (const m of meals) {
      if (!map[m.meal_type]) map[m.meal_type] = [];
      map[m.meal_type]!.push(m);
    }
    return map;
  }, [meals]);

  const reusedFoods = React.useMemo(() => {
    const counts = new Map<string, { name: string; meals: number }>();
    for (const meal of weekQuery.data?.meals ?? []) {
      const seen = new Set<string>();
      for (const item of meal.ingredients ?? []) {
        const name = item.name.trim();
        const key = name.toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const previous = counts.get(key);
        counts.set(key, { name: previous?.name ?? name, meals: (previous?.meals ?? 0) + 1 });
      }
    }
    return [...counts.values()].filter((item) => item.meals >= 2).sort((a, b) => b.meals - a.meals).slice(0, 5);
  }, [weekQuery.data?.meals]);

  const groupedShopping = React.useMemo(() => {
    const items = shoppingList?.items ?? [];
    const map: Record<string, ShoppingItem[]> = {};
    for (const item of items) {
      if (item.checked) continue;
      const cat = item.category || "Other";
      if (!map[cat]) map[cat] = [];
      map[cat].push(item);
    }
    return map;
  }, [shoppingList]);

  const handlePreferenceChange = useCallback(
    (_mealId: string, _liked: boolean) => {
      queryClient.invalidateQueries({ queryKey: ["meals-favorites"] });
    },
    [queryClient]
  );

  const swapWithFavoriteMutation = useMutation({
    mutationFn: ({ old_meal_id, replacement_meal_id, date }: { old_meal_id: string; replacement_meal_id: string; date: string }) =>
      apiFetch<{ meal: Meal; replaced_meal_id: string }>(`/api/meals/${old_meal_id}/swap`, {
        method: "POST",
        body: JSON.stringify({ replacement_meal_id, date }),
      }),
    onSuccess: (data) => {
      const newMeal = data.meal;
      const replaced = data.replaced_meal_id;
      if (newMeal && replaced) {
        replaceMealInCaches(replaced, newMeal);
      }
      queryClient.invalidateQueries({ queryKey: ["meals-favorites"] });
      setShowSwap(false);
    },
  });

  const handleSwapWithFavorite = useCallback(
    (replacement: Meal) => {
      if (!swapMeal) return;
      swapWithFavoriteMutation.mutate({
        old_meal_id: swapMeal.meal_id,
        replacement_meal_id: replacement.meal_id,
        date: selectedDate,
      });
    },
    [swapMeal, selectedDate, swapWithFavoriteMutation]
  );

  const openRecipe = (meal: Meal) => {
    setSelectedMeal(meal);
    setShowRecipeDetail(true);
  };

  const selectedMealLiked = selectedMeal ? (preferenceById.get(selectedMeal.meal_id) ?? null) : null;

  const submitShoppingItem = () => {
    const name = addShoppingItem.trim();
    if (!name) return;
    const parsedAmount = Number(addShoppingAmount);
    addShoppingMutation.mutate({
      name,
      ...(showShoppingAmount && Number.isFinite(parsedAmount) && parsedAmount > 0 ? { quantity: parsedAmount } : {}),
      ...(showShoppingAmount && addShoppingUnit.trim() ? { unit: addShoppingUnit.trim() } : {}),
      category: "Manual",
      checked: false,
      source: "manual",
    });
  };

  const checkOffShoppingItem = (itemName: string) => {
    const key = itemName.toLowerCase();
    if (checkingOutItems.has(key)) return;
    setCheckingOutItems((current) => new Set([...current, key]));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setTimeout(() => {
      checkItemMutation.mutate(
        { item_name: itemName, checked: true },
        {
          onSettled: () => {
            setCheckingOutItems((current) => {
              const next = new Set(current);
              next.delete(key);
              return next;
            });
          },
        }
      );
    }, 450);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.topBar, { paddingTop: topPad + 12, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <Text style={[styles.screenTitle, { color: colors.foreground }]}>My meals</Text>
        <View style={[styles.segmentRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {(["plan", "favorites", "shopping"] as TabId[]).map((tab) => (
            <TouchableOpacity
              key={tab}
              style={[styles.segmentBtn, activeTab === tab && { backgroundColor: colors.primary }]}
              onPress={() => setActiveTab(tab)}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === tab }}
              accessibilityLabel={tab === "plan" ? "Meals for the week" : tab === "favorites" ? "Saved meals" : "Shopping list"}
            >
              <Text style={[styles.segmentText, { color: activeTab === tab ? colors.primaryForeground : colors.foreground }]}>
                {tab === "plan" ? "This week" : tab === "favorites" ? "Saved" : "Shopping"}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {activeTab === "plan" && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={[styles.weekStrip, { backgroundColor: colors.background, borderBottomColor: colors.border }]}
          contentContainerStyle={styles.weekStripContent}
        >
          {weekDays.map((day) => (
            <TouchableOpacity
              key={day.date}
              style={[
                styles.dayPill,
                selectedDate === day.date && { backgroundColor: colors.primary },
                day.isToday && selectedDate !== day.date && { borderColor: colors.primary, borderWidth: 1.5 },
              ]}
              onPress={() => setSelectedDate(day.date)}
              accessibilityRole="button"
              accessibilityLabel={`${day.isToday ? "Today, " : ""}${new Date(`${day.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}`}
              accessibilityState={{ selected: selectedDate === day.date }}
            >
              <Text style={[styles.dayLabel, { color: selectedDate === day.date ? colors.primaryForeground : colors.foreground }]}>
                {day.isToday ? "Today" : day.label}
              </Text>
              <Text style={[styles.dayDate, { color: selectedDate === day.date ? colors.primaryForeground : colors.foreground }]}>
                {day.date.slice(8)}
              </Text>
              {day.isToday && <View style={[styles.todayDot, { backgroundColor: selectedDate === day.date ? "#fff" : colors.primary }]} />}
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      <KeyboardAwareScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPad }]}
        showsVerticalScrollIndicator={false}
        bottomOffset={20}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={activeTab === "plan" ? mealsQuery.isFetching || weekQuery.isFetching : activeTab === "favorites" ? favoritesQuery.isFetching : shoppingQuery.isFetching}
            onRefresh={() => {
              if (activeTab === "plan") {
                mealsQuery.refetch();
                weekQuery.refetch();
              }
              else if (activeTab === "favorites") favoritesQuery.refetch();
              else shoppingQuery.refetch();
            }}
            tintColor={colors.primary}
          />
        }
      >
        {/* PLAN TAB */}
        {activeTab === "plan" && (
          <>
            <Text style={[styles.planHelp, { color: colors.foreground }]}>
              New plans use everyday groceries when they fit your food limits. Check the label on canned or frozen foods.
            </Text>
            {reusedFoods.length > 0 && (
              <View style={[styles.reuseCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.reuseTitle, { color: colors.foreground }]}>Foods used again this week</Text>
                <Text style={[styles.reuseHelp, { color: colors.foreground }]}>Use what you already have before buying more.</Text>
                {reusedFoods.map((item) => (
                  <Text key={item.name.toLowerCase()} style={[styles.reuseItem, { color: colors.foreground }]}>
                    • {item.name} · {item.meals} meals
                  </Text>
                ))}
              </View>
            )}
            {weekQuery.data?.complete && meals.length > 0 && (
              <TouchableOpacity
                onPress={confirmReplacePlan}
                disabled={generatePlanMutation.isPending}
                accessibilityRole="button"
                accessibilityLabel="Replace this week's meals with a new plan using everyday groceries"
                style={[styles.replacePlanButton, { borderColor: colors.primary }]}
              >
                <Text style={[styles.replacePlanText, { color: colors.primary }]}>Make a new plan with everyday groceries</Text>
              </TouchableOpacity>
            )}
            {mealsQuery.isLoading || weekQuery.isLoading || generatePlanMutation.isPending ? (
              <View style={styles.loadingState}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>
                  {generatePlanMutation.isPending ? "Making your meals..." : "Loading your meals..."}
                </Text>
              </View>
            ) : mealsQuery.isError || (weekQuery.isError && meals.length === 0) ? (
              <View style={styles.emptyState}>
                <Feather name="alert-circle" size={36} color={colors.warning} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Couldn't load meals</Text>
                <TouchableOpacity
                  onPress={() => {
                    mealsQuery.refetch();
                    weekQuery.refetch();
                  }}
                  style={[styles.retryBtn, { backgroundColor: colors.primary }]}
                >
                  <Text style={styles.retryBtnText}>Try Again</Text>
                </TouchableOpacity>
              </View>
            ) : meals.length === 0 ? (
              <View style={styles.emptyState}>
                <Feather name="book-open" size={36} color={colors.mutedForeground} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No meals planned</Text>
                <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>
                  Get simple meals for this week. Check each meal with your care team if you are unsure.
                </Text>
                {weekQuery.data?.complete ? (
                  <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>
                    Your saved plan is loading. Try selecting this day again.
                  </Text>
                ) : generatePlanMutation.isPending ? (
                  <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 8 }} />
                ) : (
                  <TouchableOpacity
                    onPress={() => generatePlanMutation.mutate(false)}
                    style={[styles.retryBtn, { backgroundColor: colors.primary, marginTop: 8 }]}
                  >
                    <Text style={styles.retryBtnText}>Make my meal plan</Text>
                  </TouchableOpacity>
                )}
                {generatePlanMutation.isError && (
                  <Text style={{ color: colors.warning, fontSize: 16, marginTop: 4 }}>
                    We could not make your meals. Please try again.
                  </Text>
                )}
              </View>
            ) : (
              MEAL_TYPES.map((mealType) => {
                const typeMeals = mealsByType[mealType] ?? [];
                if (typeMeals.length === 0) return null;
                return typeMeals.map((meal) => (
                  <MealCard
                    key={meal.meal_id}
                    meal={meal}
                    colors={colors}
                    onPress={() => openRecipe(meal)}
                    onSwap={() => { setSwapMeal(meal); setShowSwap(true); }}
                    preference={preferenceById.get(meal.meal_id) ?? null}
                    onPreference={(liked) => preferenceMutation.mutate({ meal, liked })}
                    isPreferencePending={preferenceMutation.isPending && preferenceMutation.variables?.meal.meal_id === meal.meal_id}
                    onLog={() => logMealMutation.mutate({ meal, date: selectedDate })}
                    isLogging={logMealMutation.isPending && logMealMutation.variables?.meal.meal_id === meal.meal_id}
                    isLogged={justLogged.has(`${selectedDate}:${meal.meal_id}`) || loggedMeals.has(`${meal.meal_type}:${meal.meal_name}`)}
                  />
                ));
              })
            )}
          </>
        )}

        {/* FAVORITES TAB */}
        {activeTab === "favorites" && (
          <>
            {favoritesQuery.isLoading ? (
              <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
            ) : favorites.length === 0 ? (
              <View style={styles.emptyState}>
                <Feather name="heart" size={36} color={colors.mutedForeground} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No favorites yet</Text>
                <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>
                  Tap the heart on a meal to save it here.
                </Text>
              </View>
            ) : (
              favorites.map((meal) => (
                <MealCard
                  key={meal.meal_id}
                  meal={meal}
                  colors={colors}
                  onPress={() => openRecipe(meal)}
                  preference={preferenceById.get(meal.meal_id) ?? true}
                  onPreference={(liked) => preferenceMutation.mutate({ meal, liked })}
                  isPreferencePending={preferenceMutation.isPending && preferenceMutation.variables?.meal.meal_id === meal.meal_id}
                />
              ))
            )}
          </>
        )}

        {/* SHOPPING TAB */}
        {activeTab === "shopping" && (
          <>
            <View style={styles.shoppingHeader}>
              <Text style={[styles.shoppingDate, { color: colors.mutedForeground }]}>
                Shopping list for {todayStr}
              </Text>
            </View>

            {shoppingQuery.isLoading ? (
              <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
            ) : !shoppingList ? (
              <View style={styles.emptyState}>
                <Feather name="shopping-cart" size={36} color={colors.mutedForeground} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No shopping list yet</Text>
                <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>
                  Add a food below, or add one from a recipe.
                </Text>
              </View>
            ) : (
              <>
                {SHOPPING_CATEGORIES.filter((cat) => groupedShopping[cat]?.length).map((cat) => (
                  <View key={cat} style={[styles.shoppingGroup, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <Text style={[styles.shoppingGroupTitle, { color: colors.foreground }]}>{cat}</Text>
                    {groupedShopping[cat].map((item) => {
                      const isCrossingOut = checkingOutItems.has(item.name.toLowerCase());
                      return (
                        <TouchableOpacity
                          key={item.name}
                          style={styles.shoppingItem}
                          onPress={() => checkOffShoppingItem(item.name)}
                          disabled={isCrossingOut}
                          activeOpacity={0.7}
                          accessibilityRole="checkbox"
                          accessibilityLabel={`${item.name}${item.quantity != null ? `, ${item.quantity} ${item.unit ?? ""}` : ""}`}
                          accessibilityState={{ checked: isCrossingOut }}
                        >
                          <View style={[styles.checkbox, { borderColor: colors.border, backgroundColor: isCrossingOut ? colors.primary : "transparent" }]}>
                            {isCrossingOut && <Feather name="check" size={12} color="#fff" />}
                          </View>
                          <Text style={[styles.itemName, { color: isCrossingOut ? colors.mutedForeground : colors.foreground, textDecorationLine: isCrossingOut ? "line-through" : "none" }]}>
                            {item.name}
                          </Text>
                          {item.quantity != null && (
                            <Text style={[styles.itemQty, { color: colors.mutedForeground }]}>
                              {item.quantity}{item.unit ? ` ${item.unit}` : ""}
                            </Text>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ))}

              </>
            )}

            <View style={[styles.addItemRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Feather name="plus" size={18} color={colors.primary} />
                  <TextInput
                    style={[styles.addItemInput, { color: colors.foreground }]}
                    placeholder="Add a food, like rice"
                    placeholderTextColor={colors.mutedForeground}
                    value={addShoppingItem}
                    onChangeText={setAddShoppingItem}
                    returnKeyType="done"
                    onSubmitEditing={submitShoppingItem}
                  />
                  {addShoppingMutation.isPending ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <TouchableOpacity
                      onPress={submitShoppingItem}
                      style={styles.addItemButton}
                      accessibilityRole="button"
                      accessibilityLabel="Add food to shopping list"
                    >
                      <Text style={[styles.addItemBtn, { color: colors.primary }]}>Add</Text>
                    </TouchableOpacity>
                  )}
            </View>
            {showShoppingAmount ? (
              <View style={styles.amountRow}>
                <TextInput
                  style={[styles.amountInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
                  value={addShoppingAmount}
                  onChangeText={setAddShoppingAmount}
                  keyboardType="decimal-pad"
                  placeholder="Amount"
                  placeholderTextColor={colors.mutedForeground}
                />
                <TextInput
                  style={[styles.unitInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
                  value={addShoppingUnit}
                  onChangeText={setAddShoppingUnit}
                  placeholder="Unit (optional)"
                  placeholderTextColor={colors.mutedForeground}
                />
                <TouchableOpacity onPress={() => setShowShoppingAmount(false)} style={styles.removeAmountBtn}>
                  <Feather name="x" size={18} color={colors.mutedForeground} />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity onPress={() => setShowShoppingAmount(true)} style={styles.addAmountLink}>
                <Feather name="plus-circle" size={14} color={colors.primary} />
                <Text style={[styles.addAmountText, { color: colors.primary }]}>Add an amount (optional)</Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </KeyboardAwareScrollView>

      <RecipeDetailModal
        meal={selectedMeal}
        visible={showRecipeDetail}
        onClose={() => setShowRecipeDetail(false)}
        colors={colors}
        initialLiked={selectedMealLiked}
        onPreferenceChange={handlePreferenceChange}
        onRegenerate={() => {
          setShowRecipeDetail(false);
          if (selectedMeal) setRegenerateMeal(selectedMeal);
        }}
        onAddIngredient={async (ingredient) => {
          await addShoppingMutation.mutateAsync(shoppingItemFromIngredient(ingredient));
        }}
      />

      <SwapModal
        visible={showSwap}
        onClose={() => setShowSwap(false)}
        meal={swapMeal}
        colors={colors}
        favorites={favorites}
        onSwapWithFavorite={handleSwapWithFavorite}
        onGenerateNew={({ cuisine, suggestion }) => {
          if (swapMeal) swapGenerateMutation.mutate({ meal_id: swapMeal.meal_id, date: selectedDate, cuisine, suggestion });
        }}
        isGenerating={swapGenerateMutation.isPending}
      />
      <RegenerateModal
        meal={regenerateMeal}
        visible={!!regenerateMeal}
        colors={colors}
        isGenerating={regenerateMutation.isPending}
        onClose={() => setRegenerateMeal(null)}
        onSubmit={(feedback) => {
          if (regenerateMeal) regenerateMutation.mutate({ meal_id: regenerateMeal.meal_id, feedback });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: { paddingHorizontal: 20, paddingBottom: 12, borderBottomWidth: 1 },
  screenTitle: { fontSize: 26, fontFamily: "Rubik_700Bold", marginBottom: 14 },
  segmentRow: { flexDirection: "row", borderRadius: 12, borderWidth: 1, padding: 3, gap: 3 },
  segmentBtn: { flex: 1, minHeight: 48, justifyContent: "center", borderRadius: 9, alignItems: "center" },
  segmentText: { fontSize: 16, fontFamily: "Rubik_600SemiBold" },
  weekStrip: { borderBottomWidth: 1, maxHeight: 82 },
  weekStripContent: { paddingHorizontal: 16, paddingVertical: 10, gap: 8, flexDirection: "row" },
  dayPill: { width: 64, height: 60, borderRadius: 14, alignItems: "center", justifyContent: "center", gap: 2 },
  dayLabel: { fontSize: 15, fontFamily: "Rubik_500Medium" },
  dayDate: { fontSize: 18, fontFamily: "Rubik_700Bold" },
  todayDot: { width: 4, height: 4, borderRadius: 2 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 16 },
  planHelp: { fontSize: 16, lineHeight: 23, fontFamily: "Rubik_400Regular", marginBottom: 16 },
  reuseCard: { borderWidth: 1, borderRadius: 14, padding: 16, marginBottom: 16, gap: 5 },
  reuseTitle: { fontSize: 19, lineHeight: 26, fontFamily: "Rubik_700Bold" },
  reuseHelp: { fontSize: 16, lineHeight: 23, fontFamily: "Rubik_400Regular", marginBottom: 5 },
  reuseItem: { fontSize: 17, lineHeight: 25, fontFamily: "Rubik_500Medium" },
  replacePlanButton: { minHeight: 52, borderWidth: 1.5, borderRadius: 12, padding: 12, justifyContent: "center", marginBottom: 18 },
  replacePlanText: { fontSize: 17, lineHeight: 24, fontFamily: "Rubik_600SemiBold", textAlign: "center" },
  loadingState: { alignItems: "center", paddingTop: 60, gap: 16 },
  loadingText: { fontSize: 17, fontFamily: "Rubik_400Regular" },
  emptyState: { alignItems: "center", paddingTop: 60, gap: 12 },
  emptyTitle: { fontSize: 21, fontFamily: "Rubik_600SemiBold" },
  emptySubtext: { fontSize: 17, fontFamily: "Rubik_400Regular", textAlign: "center", lineHeight: 25, maxWidth: 300 },
  retryBtn: { paddingHorizontal: 24, minHeight: 52, justifyContent: "center", borderRadius: 12 },
  retryBtnText: { fontSize: 17, fontFamily: "Rubik_600SemiBold", color: "#fff" },
  shoppingHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 },
  shoppingDate: { fontSize: 16, fontFamily: "Rubik_400Regular", flex: 1 },
  refreshBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
  refreshBtnText: { fontSize: 13, fontFamily: "Rubik_600SemiBold" },
  shoppingGroup: { borderRadius: 14, borderWidth: 1, marginBottom: 12, overflow: "hidden" },
  shoppingGroupTitle: { fontSize: 19, fontFamily: "Rubik_700Bold", padding: 12, paddingBottom: 8 },
  shoppingItem: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10, minHeight: 52 },
  checkbox: { width: 26, height: 26, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  itemName: { flex: 1, fontSize: 17, fontFamily: "Rubik_400Regular" },
  itemQty: { fontSize: 16, fontFamily: "Rubik_500Medium" },
  addItemRow: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, marginTop: 8 },
  addItemInput: { flex: 1, fontSize: 17, fontFamily: "Rubik_400Regular" },
  addItemBtn: { fontSize: 17, fontFamily: "Rubik_600SemiBold" },
  addItemButton: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  amountRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8, marginBottom: 14 },
  amountInput: { width: 92, height: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 17, fontFamily: "Rubik_400Regular" },
  unitInput: { flex: 1, height: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 17, fontFamily: "Rubik_400Regular" },
  removeAmountBtn: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  addAmountLink: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", marginTop: 8, marginBottom: 14, paddingVertical: 4 },
  addAmountText: { fontSize: 16, fontFamily: "Rubik_500Medium" },
});
