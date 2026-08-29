import React from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { scaleServingLabel, resolveDisplayServingLabel } from "@/lib/servingLabel";

type SafetyRating = "Green" | "Yellow" | "Red";

export interface BestAlternative {
  item_name: string;
  reason: string;
  potassium_mg?: number;
  sodium_mg?: number;
  phosphorus_mg?: number;
  protein_g?: number;
  calories?: number;
  modifications?: string[] | null;
  estimated_rating?: "Green" | "Yellow" | "Red" | null;
  alternative_item?: string | null;
  alternative_reason?: string | null;
}

export interface FoodCheckResult {
  food_name: string;
  restaurant_name?: string;
  safety_rating: SafetyRating;
  servings?: number;
  serving_label?: string | null;
  meal_type?: string | null;
  nutrient_breakdown?: {
    calories?: number;
    protein_g?: number;
    potassium_mg?: number;
    sodium_mg?: number;
    phosphorus_mg?: number;
    fluid_ml?: number;
  } | null;
  portion_guidance: string;
  explanation: string;
  warnings: string[];
  ai_generated?: boolean;
  personalized?: boolean;
  best_alternative?: BestAlternative | null;
  nutrition_source?: "USDA FoodData Central" | "USDA Ingredient Estimate" | "Unavailable" | "Official Restaurant Database" | "Official + AI Estimated Nutrients" | "AI Estimated" | null;
  data_source?: "usda" | "usda+ai" | "unavailable" | "sheet" | "sheet+ai" | "ai" | null;
}

interface FoodResultCardProps {
  result: FoodCheckResult;
  prefillServingLabel?: string;
  onDismiss: () => void;
  onLogFood?: () => void;
}

const RATING_CONFIG: Record<SafetyRating, { bg: string; fg: string; icon: keyof typeof Feather.glyphMap; label: string; desc: string }> = {
  Green: { bg: "#10b981", fg: "#ffffff", icon: "check-circle", label: "Safe to Eat", desc: "This food is kidney-friendly" },
  Yellow: { bg: "#f59e0b", fg: "#ffffff", icon: "alert-circle", label: "Eat in Moderation", desc: "Some caution required" },
  Red: { bg: "#ef4444", fg: "#ffffff", icon: "x-circle", label: "Avoid or Limit", desc: "High in restricted nutrients" },
};

interface NutrientRowProps {
  label: string;
  value: number;
  unit: string;
  color: string;
}

function NutrientRow({ label, value, unit, color }: NutrientRowProps) {
  return (
    <View style={nStyles.row}>
      <View style={[nStyles.dot, { backgroundColor: color }]} />
      <Text style={nStyles.label}>{label}</Text>
      <Text style={[nStyles.val, { color }]}>{value}{unit}</Text>
    </View>
  );
}

const nStyles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: "#f1f5f9" },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 10 },
  label: { flex: 1, fontSize: 14, fontFamily: "Rubik_400Regular", color: "#334155" },
  val: { fontSize: 14, fontFamily: "Rubik_600SemiBold" },
});

export function FoodResultCard({ result, prefillServingLabel, onDismiss, onLogFood }: FoodResultCardProps) {
  const colors = useColors();
  const cfg = RATING_CONFIG[result.safety_rating];
  const nb = result.nutrient_breakdown;

  // Prefer the API-returned label; fall back to the prefill when the API doesn't supply one
  const displayServingLabel = resolveDisplayServingLabel(result.serving_label, prefillServingLabel);

  return (
    <View style={styles.wrapper}>
      <View style={[styles.hero, { backgroundColor: cfg.bg }]}>
        <View style={styles.heroTop}>
          <Feather name={cfg.icon} size={28} color={cfg.fg} />
          <View style={styles.heroTextGroup}>
            <Text style={[styles.heroLabel, { color: cfg.fg }]}>{cfg.label}</Text>
            <Text style={[styles.heroDesc, { color: cfg.fg }]}>{cfg.desc}</Text>
          </View>
        </View>
        {result.restaurant_name && (
          <Text style={[styles.heroRestaurant, { color: `${cfg.fg}cc` }]}>{result.restaurant_name}</Text>
        )}
        <Text style={[styles.heroFood, { color: cfg.fg }]}>{result.food_name}</Text>
        {displayServingLabel && (
          <Text style={[styles.heroQty, { color: `${cfg.fg}bb` }]}>
            {(() => {
              const qty = result.servings ?? 1;
              const unit = qty === 1 ? "serving" : "servings";
              const scaled = scaleServingLabel(displayServingLabel, qty);
              return `${qty} ${unit} = ${scaled}`;
            })()}
          </Text>
        )}
      </View>

      <View style={styles.body}>
        {result.warnings.length > 0 && (
          <View style={[styles.warningBanner, { backgroundColor: "#fef3c7", borderColor: "#fde68a" }]}>
            <Feather name="alert-triangle" size={14} color="#b45309" />
            <View style={{ flex: 1 }}>
              {result.warnings.map((w, i) => (
                <Text key={i} style={styles.warningText}>{w}</Text>
              ))}
            </View>
          </View>
        )}

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Explanation</Text>
          <Text style={[styles.explanation, { color: colors.mutedForeground }]}>{result.explanation}</Text>
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <View style={[styles.portionRow, { backgroundColor: colors.secondary }]}>
            <Feather name="info" size={14} color={colors.primary} />
            <Text style={[styles.portionText, { color: colors.primary }]}>{result.portion_guidance}</Text>
          </View>
        </View>

        {nb && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Nutrient Breakdown</Text>
            {displayServingLabel && (
              <View style={[styles.servingLabelRow, { backgroundColor: colors.secondary }]}>
                <Feather name="layers" size={13} color={colors.primary} />
                <Text style={[styles.servingLabelText, { color: colors.primary }]}>
                  {(() => {
                    const qty = result.servings ?? 1;
                    const unit = qty === 1 ? "serving" : "servings";
                    const scaled = scaleServingLabel(displayServingLabel, qty);
                    return `${qty} ${unit} = ${scaled}`;
                  })()}
                </Text>
              </View>
            )}
            {nb.calories != null && <NutrientRow label="Calories" value={nb.calories} unit=" kcal" color="#6366f1" />}
            {nb.potassium_mg != null && <NutrientRow label="Potassium" value={nb.potassium_mg} unit="mg" color="#8b5cf6" />}
            {nb.sodium_mg != null && <NutrientRow label="Sodium" value={nb.sodium_mg} unit="mg" color="#f59e0b" />}
            {nb.phosphorus_mg != null && <NutrientRow label="Phosphorus" value={nb.phosphorus_mg} unit="mg" color="#ef4444" />}
            {nb.protein_g != null && <NutrientRow label="Protein" value={nb.protein_g} unit="g" color="#10b981" />}
            {nb.fluid_ml != null && nb.fluid_ml > 0 && <NutrientRow label="Fluid" value={nb.fluid_ml} unit="ml" color="#0891b2" />}
            {(result.data_source || result.nutrition_source) && (() => {
              const ds = result.data_source;
              const isSheet    = ds === "sheet";
              const isHybrid   = ds === "sheet+ai" || result.nutrition_source === "Official + AI Estimated Nutrients";
              const isAI       = ds === "ai"        || result.nutrition_source === "AI Estimated";
              const isUSDA = ds === "usda";
              const isUSDAComposite = ds === "usda+ai";
              const isUnavailable = ds === "unavailable";
              const bg    = isSheet || isUSDA ? "#eff6ff" : isHybrid || isUSDAComposite ? "#f0fdf4" : "#fafafa";
              const border = isSheet || isUSDA ? "#bfdbfe" : isHybrid || isUSDAComposite ? "#bbf7d0" : "#e2e8f0";
              const fg    = isSheet || isUSDA ? "#1d4ed8" : isHybrid || isUSDAComposite ? "#15803d" : "#64748b";
              const icon  = isSheet || isUSDA ? "check-circle" : isHybrid || isUSDAComposite ? "git-merge" : isUnavailable ? "alert-circle" : "cpu";
              const label = isUSDA
                ? "USDA FoodData Central"
                : isUSDAComposite
                ? "USDA nutrients from AI-identified ingredients"
                : isUnavailable
                ? "Reliable USDA data unavailable"
                : isSheet
                ? "From restaurant database"
                : isHybrid
                ? "Restaurant data + AI estimates"
                : isAI
                ? "AI estimated"
                : result.nutrition_source ?? "AI estimated";
              return (
                <View style={[styles.nutritionSourceBadge, { backgroundColor: bg, borderColor: border }]}>
                  <Feather name={icon} size={11} color={fg} />
                  <Text style={[styles.nutritionSourceText, { color: fg }]}>{label}</Text>
                </View>
              );
            })()}
          </View>
        )}

        {result.best_alternative && (
          <View style={[styles.card, styles.altCard, { backgroundColor: "#f0fdf4", borderColor: "#bbf7d0" }]}>
            <View style={styles.altHeader}>
              <Feather name="thumbs-up" size={16} color="#16a34a" />
              <Text style={[styles.sectionTitle, { color: "#16a34a", marginBottom: 0 }]}>Better Option at {result.restaurant_name}</Text>
            </View>
            <Text style={styles.altItemName}>{result.best_alternative.item_name}</Text>
            <Text style={styles.altReason}>{result.best_alternative.reason}</Text>
            {result.best_alternative.modifications && result.best_alternative.modifications.length > 0 && (
              <View style={styles.modsSection}>
                <Text style={styles.modsTitle}>Suggested changes:</Text>
                {result.best_alternative.modifications.map((mod, i) => (
                  <View key={i} style={styles.modRow}>
                    <View style={styles.modBullet} />
                    <Text style={styles.modText}>{mod}</Text>
                  </View>
                ))}
                {result.best_alternative.estimated_rating && (
                  <View style={[styles.estimatedRating, {
                    backgroundColor:
                      result.best_alternative.estimated_rating === "Green" ? "#dcfce7" :
                      result.best_alternative.estimated_rating === "Yellow" ? "#fef9c3" : "#fee2e2",
                    borderColor:
                      result.best_alternative.estimated_rating === "Green" ? "#86efac" :
                      result.best_alternative.estimated_rating === "Yellow" ? "#fde047" : "#fca5a5",
                  }]}>
                    <Text style={[styles.estimatedRatingText, {
                      color:
                        result.best_alternative.estimated_rating === "Green" ? "#15803d" :
                        result.best_alternative.estimated_rating === "Yellow" ? "#854d0e" : "#b91c1c",
                    }]}>
                      After changes: {result.best_alternative.estimated_rating}
                    </Text>
                  </View>
                )}
              </View>
            )}
            {(result.best_alternative.potassium_mg != null || result.best_alternative.sodium_mg != null || result.best_alternative.phosphorus_mg != null) && (
              <View style={styles.altNutrients}>
                {result.best_alternative.potassium_mg != null && (
                  <View style={styles.altNutrientChip}>
                    <Text style={styles.altNutrientLabel}>K</Text>
                    <Text style={styles.altNutrientVal}>{result.best_alternative.potassium_mg}mg</Text>
                  </View>
                )}
                {result.best_alternative.sodium_mg != null && (
                  <View style={styles.altNutrientChip}>
                    <Text style={styles.altNutrientLabel}>Na</Text>
                    <Text style={styles.altNutrientVal}>{result.best_alternative.sodium_mg}mg</Text>
                  </View>
                )}
                {result.best_alternative.phosphorus_mg != null && (
                  <View style={styles.altNutrientChip}>
                    <Text style={styles.altNutrientLabel}>P</Text>
                    <Text style={styles.altNutrientVal}>{result.best_alternative.phosphorus_mg}mg</Text>
                  </View>
                )}
                {result.best_alternative.protein_g != null && (
                  <View style={styles.altNutrientChip}>
                    <Text style={styles.altNutrientLabel}>Protein</Text>
                    <Text style={styles.altNutrientVal}>{result.best_alternative.protein_g}g</Text>
                  </View>
                )}
              </View>
            )}
          </View>
        )}

        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[styles.dismissBtn, { borderColor: "#cbd5e1" }]}
            onPress={onDismiss}
          >
            <Text style={[styles.dismissBtnText, { color: "#64748b" }]}>Clear</Text>
          </TouchableOpacity>
          {onLogFood && (
            <TouchableOpacity
              style={[styles.logBtn, { backgroundColor: cfg.bg }]}
              onPress={onLogFood}
            >
              <Feather name="plus-circle" size={16} color="#ffffff" />
              <Text style={styles.logBtnText}>Log This Food</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderRadius: 20,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    marginBottom: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  hero: {
    paddingTop: 20,
    paddingBottom: 18,
    paddingHorizontal: 18,
    gap: 4,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 6,
  },
  heroTextGroup: { flex: 1 },
  heroLabel: { fontSize: 18, fontFamily: "Rubik_700Bold" },
  heroDesc: { fontSize: 13, fontFamily: "Rubik_400Regular", opacity: 0.85 },
  heroRestaurant: { fontSize: 11, fontFamily: "Rubik_500Medium", letterSpacing: 0.5, textTransform: "uppercase" },
  heroFood: { fontSize: 17, fontFamily: "Rubik_600SemiBold" },
  heroQty: { fontSize: 12, fontFamily: "Rubik_400Regular" },
  body: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4, backgroundColor: "#ffffff" },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  sectionTitle: { fontSize: 14, fontFamily: "Rubik_600SemiBold", marginBottom: 8 },
  explanation: { fontSize: 13, fontFamily: "Rubik_400Regular", lineHeight: 20 },
  divider: { height: 1, marginVertical: 10 },
  portionRow: { flexDirection: "row", gap: 8, alignItems: "flex-start", padding: 10, borderRadius: 8 },
  portionText: { fontSize: 12, fontFamily: "Rubik_400Regular", flex: 1, lineHeight: 18 },
  warningBanner: {
    flexDirection: "row", gap: 8, alignItems: "flex-start", padding: 10, borderRadius: 10, borderWidth: 1, marginBottom: 10,
  },
  warningText: { fontSize: 12, fontFamily: "Rubik_400Regular", color: "#92400e", lineHeight: 17 },
  aiNote: { fontSize: 11, fontFamily: "Rubik_400Regular", color: "#94a3b8", marginTop: 6, fontStyle: "italic" },
  servingLabelRow: {
    flexDirection: "row" as const, alignItems: "center" as const, gap: 6,
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, marginBottom: 8,
  },
  servingLabelText: { fontSize: 12, fontFamily: "Rubik_500Medium", flex: 1 },
  actionRow: { flexDirection: "row", gap: 10, marginBottom: 14 },
  dismissBtn: { height: 42, paddingHorizontal: 18, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  dismissBtnText: { fontSize: 13, fontFamily: "Rubik_500Medium" },
  logBtn: { flex: 1, height: 42, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  logBtnText: { fontSize: 14, fontFamily: "Rubik_600SemiBold", color: "#ffffff" },
  altCard: { gap: 0 },
  altHeader: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 },
  altItemName: { fontSize: 15, fontFamily: "Rubik_600SemiBold", color: "#15803d", marginBottom: 4 },
  altReason: { fontSize: 12, fontFamily: "Rubik_400Regular", color: "#166534", lineHeight: 18, marginBottom: 6 },
  altNutrients: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  altNutrientChip: { backgroundColor: "#dcfce7", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, alignItems: "center" },
  altNutrientLabel: { fontSize: 10, fontFamily: "Rubik_500Medium", color: "#15803d", textTransform: "uppercase" as const },
  altNutrientVal: { fontSize: 13, fontFamily: "Rubik_600SemiBold", color: "#166534" },
  modsSection: { marginBottom: 8, gap: 4 },
  modsTitle: { fontSize: 11, fontFamily: "Rubik_600SemiBold", color: "#166534", textTransform: "uppercase" as const, letterSpacing: 0.3, marginBottom: 4 },
  modRow: { flexDirection: "row" as const, alignItems: "flex-start" as const, gap: 6 },
  modBullet: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: "#16a34a", marginTop: 5, flexShrink: 0 },
  modText: { flex: 1, fontSize: 12, fontFamily: "Rubik_400Regular", color: "#166534", lineHeight: 18 },
  estimatedRating: { alignSelf: "flex-start" as const, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 3, marginTop: 4 },
  estimatedRatingText: { fontSize: 11, fontFamily: "Rubik_600SemiBold" },
  nutritionSourceBadge: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 5,
    alignSelf: "flex-start" as const,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 8,
  },
  nutritionSourceText: { fontSize: 11, fontFamily: "Rubik_500Medium" },
});
