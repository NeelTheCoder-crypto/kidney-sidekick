import React, { useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Animated as RNAnimated,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";

export interface MealNutrientBudget {
  calories?:      number | null;
  protein_g?:     number | null;
  potassium_mg?:  number | null;
  sodium_mg?:     number | null;
  phosphorus_mg?: number | null;
  fluid_ml?:      number | null;
}

export interface FutureMealGuidanceItem {
  meal_slot:       string;
  meal_slot_label: string;
  target:          MealNutrientBudget;
  suggestions:     string[];
}

export interface MealOptimizationResult {
  meal_slot:                  string;
  meal_slot_label:            string;
  meal_slot_target:           MealNutrientBudget;
  meal_slot_consumed:         MealNutrientBudget;
  main_concerns:              string[];
  meal_modifications:         string[];
  modified_food_name?:        string | null;
  modified_nutrients?:        MealNutrientBudget | null;
  estimated_improved_rating?: "Green" | "Yellow" | "Red" | null;
  remaining_day_budget:       MealNutrientBudget;
  future_meal_guidance:       FutureMealGuidanceItem[];
  explanation:                string;
}

interface MealOptimizationCardProps {
  optimization:    MealOptimizationResult | null;
  loading:         boolean;
  originalFood:    string;
  originalNutrients: MealNutrientBudget | null | undefined;
  originalRating:  "Green" | "Yellow" | "Red";
  mealSlot:        "breakfast" | "lunch" | "dinner" | "snack";
  onLogOriginal:   () => void;
  onLogModified:   () => void;
  loggedVersion:   null | "original" | "modified";
  isLogging:       boolean;
}

const MEAL_ICONS: Record<string, React.ComponentProps<typeof Feather>["name"]> = {
  breakfast: "sun",
  lunch:     "coffee",
  dinner:    "moon",
  snack:     "zap",
};

const RATING_COLOR: Record<string, string> = {
  Green:  "#10b981",
  Yellow: "#f59e0b",
  Red:    "#ef4444",
};

const RATING_EMOJI: Record<string, string> = {
  Green:  "🟢",
  Yellow: "🟡",
  Red:    "🔴",
};

function SkeletonPulse({ height, widthPct, bg }: { height: number; widthPct?: number; bg: string }) {
  const opacity = useRef(new RNAnimated.Value(0.3)).current;
  React.useEffect(() => {
    const anim = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(opacity, { toValue: 0.8, duration: 800, useNativeDriver: true }),
        RNAnimated.timing(opacity, { toValue: 0.3, duration: 800, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, []);
  return (
    <RNAnimated.View
      style={{ height, width: widthPct != null ? `${widthPct}%` : "100%", borderRadius: 6, backgroundColor: bg, opacity, marginBottom: 8 }}
    />
  );
}

function NutrientRow({
  label, unit, original, modified, colors,
}: {
  label: string;
  unit: string;
  original: number | null | undefined;
  modified: number | null | undefined;
  colors: ReturnType<typeof useColors>;
}) {
  if (original == null && modified == null) return null;

  const hasModified = modified != null && modified !== original;
  const deltaPct =
    hasModified && original && original !== 0
      ? ((modified! - original) / Math.abs(original)) * 100
      : null;

  const deltaColor =
    deltaPct == null ? colors.mutedForeground :
    deltaPct < 0     ? "#10b981" :
    deltaPct > 0     ? "#ef4444" : colors.mutedForeground;

  const fmt = (n: number | null | undefined) =>
    n == null ? "—" : unit === "g" ? `${n.toFixed(1)}${unit}` : `${Math.round(n)}${unit}`;

  return (
    <View style={styles.nutrientRow}>
      <Text style={[styles.nutrientLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.nutrientValue, { color: colors.foreground }]}>{fmt(original)}</Text>
      {hasModified ? (
        <>
          <Feather name="arrow-right" size={12} color={colors.mutedForeground} style={{ marginHorizontal: 4 }} />
          <Text style={[styles.nutrientValue, { color: "#10b981", fontWeight: "700" }]}>{fmt(modified)}</Text>
          {deltaPct != null && (
            <Text style={[styles.deltaBadge, { color: deltaColor }]}>
              {deltaPct < 0 ? "↓" : "↑"}{Math.abs(Math.round(deltaPct))}%
            </Text>
          )}
        </>
      ) : (
        <Text style={[styles.nutrientValue, { color: colors.mutedForeground }]}>—</Text>
      )}
    </View>
  );
}

function BudgetChips({ budget, colors }: { budget: MealNutrientBudget; colors: ReturnType<typeof useColors> }) {
  const chips = [
    budget.potassium_mg  != null ? { label: "K",      val: `${Math.round(budget.potassium_mg)}mg`  } : null,
    budget.sodium_mg     != null ? { label: "Na",     val: `${Math.round(budget.sodium_mg)}mg`     } : null,
    budget.phosphorus_mg != null ? { label: "P",      val: `${Math.round(budget.phosphorus_mg)}mg` } : null,
    budget.protein_g     != null ? { label: "Protein", val: `${budget.protein_g.toFixed(1)}g`       } : null,
    budget.fluid_ml      != null ? { label: "Fluid",  val: `${Math.round(budget.fluid_ml)}ml`       } : null,
  ].filter(Boolean) as Array<{ label: string; val: string }>;

  if (chips.length === 0) return null;

  return (
    <View style={styles.chipsRow}>
      {chips.map((c) => (
        <View key={c.label} style={[styles.chip, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <Text style={[styles.chipLabel, { color: colors.mutedForeground }]}>{c.label}</Text>
          <Text style={[styles.chipVal, { color: colors.foreground }]}>≤{c.val}</Text>
        </View>
      ))}
    </View>
  );
}

export function MealOptimizationCard({
  optimization, loading, originalFood, originalNutrients, originalRating,
  mealSlot, onLogOriginal, onLogModified, loggedVersion, isLogging,
}: MealOptimizationCardProps) {
  const colors = useColors();
  const mealIcon = MEAL_ICONS[mealSlot] ?? "clock";
  const hasModifications = (optimization?.meal_modifications?.length ?? 0) > 0;
  const hasModifiedNutrients = !!optimization?.modified_nutrients;

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: "#0d9488" }]}>
      {/* ─── Header ─── */}
      <View style={styles.headerRow}>
        <View style={[styles.iconWrap, { backgroundColor: "#0d948820" }]}>
          <Text style={styles.iconEmoji}>🩺</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Kidney Sidekick Adjustment</Text>
          <Text style={[styles.cardSubtitle, { color: colors.mutedForeground }]}>
            Personalized to your daily plan
          </Text>
        </View>
        <View style={[styles.slotChip, { backgroundColor: "#0d948820", borderColor: "#0d948840" }]}>
          <Feather name={mealIcon} size={12} color="#0d9488" />
          <Text style={[styles.slotChipText, { color: "#0d9488" }]}>
            {optimization?.meal_slot_label ?? mealSlot.charAt(0).toUpperCase() + mealSlot.slice(1)}
          </Text>
        </View>
      </View>

      {/* ─── Loading skeleton ─── */}
      {loading && !optimization && (
        <View style={{ marginTop: 12 }}>
          <SkeletonPulse height={14} widthPct={70} bg={colors.border} />
          <SkeletonPulse height={14} widthPct={55} bg={colors.border} />
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <SkeletonPulse height={48} bg={colors.border} />
          <SkeletonPulse height={48} bg={colors.border} />
          <SkeletonPulse height={36} widthPct={80} bg={colors.border} />
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <SkeletonPulse height={14} bg={colors.border} />
          <SkeletonPulse height={14} widthPct={90} bg={colors.border} />
        </View>
      )}

      {optimization && (
        <>
          {/* ─── Main Concerns ─── */}
          {optimization.main_concerns.length > 0 && (
            <View style={[styles.concernsBox, { backgroundColor: "#fef3c720", borderColor: "#f59e0b40" }]}>
              <View style={styles.concernsHeader}>
                <Feather name="alert-triangle" size={13} color="#f59e0b" />
                <Text style={[styles.concernsTitle, { color: "#d97706" }]}>Today's Concerns</Text>
              </View>
              {optimization.main_concerns.map((c, i) => (
                <Text key={i} style={[styles.concernItem, { color: colors.foreground }]}>• {c}</Text>
              ))}
            </View>
          )}

          {/* ─── Nutrient Comparison ─── */}
          {hasModifications && (
            <>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>NUTRIENT IMPACT</Text>
              <View style={styles.nutrientHeader}>
                <Text style={[styles.nutrientHeaderLabel, { color: colors.mutedForeground, flex: 1 }]} />
                <Text style={[styles.nutrientHeaderLabel, { color: colors.mutedForeground }]}>Original</Text>
                <View style={{ width: 20 }} />
                <Text style={[styles.nutrientHeaderLabel, { color: "#10b981" }]}>Modified</Text>
                <View style={{ width: 48 }} />
              </View>
              <NutrientRow label="Sodium"     unit="mg" original={originalNutrients?.sodium_mg}     modified={optimization.modified_nutrients?.sodium_mg}     colors={colors} />
              <NutrientRow label="Potassium"  unit="mg" original={originalNutrients?.potassium_mg}  modified={optimization.modified_nutrients?.potassium_mg}  colors={colors} />
              <NutrientRow label="Phosphorus" unit="mg" original={originalNutrients?.phosphorus_mg} modified={optimization.modified_nutrients?.phosphorus_mg} colors={colors} />
              <NutrientRow label="Protein"    unit="g"  original={originalNutrients?.protein_g}     modified={optimization.modified_nutrients?.protein_g}     colors={colors} />
              <NutrientRow label="Calories"   unit="kcal" original={originalNutrients?.calories}    modified={optimization.modified_nutrients?.calories}    colors={colors} />

              {/* Rating improvement */}
              {optimization.estimated_improved_rating && (
                <View style={styles.ratingRow}>
                  <View style={[styles.ratingBadge, { borderColor: RATING_COLOR[originalRating] + "60", backgroundColor: RATING_COLOR[originalRating] + "15" }]}>
                    <Text style={[styles.ratingText, { color: RATING_COLOR[originalRating] }]}>
                      {RATING_EMOJI[originalRating]} {originalRating}
                    </Text>
                  </View>
                  <Feather name="arrow-right" size={16} color={colors.mutedForeground} style={{ marginHorizontal: 8 }} />
                  <View style={[styles.ratingBadge, { borderColor: RATING_COLOR[optimization.estimated_improved_rating] + "60", backgroundColor: RATING_COLOR[optimization.estimated_improved_rating] + "15" }]}>
                    <Text style={[styles.ratingText, { color: RATING_COLOR[optimization.estimated_improved_rating] }]}>
                      {RATING_EMOJI[optimization.estimated_improved_rating]} {optimization.estimated_improved_rating}
                    </Text>
                  </View>
                </View>
              )}
            </>
          )}

          {/* ─── Modifications ─── */}
          {hasModifications && (
            <>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>SUGGESTED CHANGES</Text>
              {optimization.meal_modifications.map((m, i) => (
                <View key={i} style={styles.modRow}>
                  <View style={[styles.modDot, { backgroundColor: "#0d9488" }]} />
                  <Text style={[styles.modText, { color: colors.foreground }]}>{m}</Text>
                </View>
              ))}
              {optimization.modified_food_name && (
                <Text style={[styles.modifiedName, { color: colors.mutedForeground }]}>
                  → {optimization.modified_food_name}
                </Text>
              )}
            </>
          )}

          {/* ─── Log buttons ─── */}
          {loggedVersion ? (
            <View style={[styles.logSuccessBox, { backgroundColor: "#ecfdf520", borderColor: "#10b98140" }]}>
              <Feather name="check-circle" size={16} color="#10b981" />
              <Text style={[styles.logSuccessText, { color: "#10b981" }]}>
                {loggedVersion === "modified" ? "Modified version" : "Original"} logged successfully
              </Text>
            </View>
          ) : (
            <View style={styles.logBtnRow}>
              <TouchableOpacity
                style={[styles.logBtnSecondary, { borderColor: colors.border, backgroundColor: colors.secondary }]}
                onPress={onLogOriginal}
                disabled={isLogging}
              >
                {isLogging ? (
                  <ActivityIndicator size="small" color={colors.mutedForeground} />
                ) : (
                  <Text style={[styles.logBtnSecondaryText, { color: colors.mutedForeground }]}>Log Original</Text>
                )}
              </TouchableOpacity>
              {hasModifiedNutrients && (
                <TouchableOpacity
                  style={[styles.logBtnPrimary, { backgroundColor: "#0d9488" }]}
                  onPress={onLogModified}
                  disabled={isLogging}
                >
                  {isLogging ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <>
                      <Feather name="check" size={14} color="#ffffff" />
                      <Text style={styles.logBtnPrimaryText}>Log This Version</Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* ─── Future meal guidance ─── */}
          {optimization.future_meal_guidance.length > 0 && (
            <>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>REST OF TODAY (auto-adjusted)</Text>
              {optimization.future_meal_guidance.map((fm) => {
                const icon = MEAL_ICONS[fm.meal_slot] ?? "clock";
                return (
                  <View key={fm.meal_slot} style={[styles.futureMealBox, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                    <View style={styles.futureMealHeader}>
                      <Feather name={icon} size={13} color="#0d9488" />
                      <Text style={[styles.futureMealLabel, { color: colors.foreground }]}>{fm.meal_slot_label}</Text>
                      <Text style={[styles.futureMealHint, { color: colors.mutedForeground }]}>adjusted budget</Text>
                    </View>
                    <BudgetChips budget={fm.target} colors={colors} />
                    {fm.suggestions.map((s, si) => (
                      <View key={si} style={styles.suggestionRow}>
                        <Text style={[styles.suggestionBullet, { color: "#0d9488" }]}>•</Text>
                        <Text style={[styles.suggestionText, { color: colors.foreground }]}>{s}</Text>
                      </View>
                    ))}
                  </View>
                );
              })}
            </>
          )}

          {/* ─── Explanation ─── */}
          {optimization.explanation && (
            <Text style={[styles.explanation, { color: colors.mutedForeground }]}>
              💡 {optimization.explanation}
            </Text>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 16,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 4,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  iconEmoji: {
    fontSize: 18,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: "700",
  },
  cardSubtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  slotChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  slotChipText: {
    fontSize: 11,
    fontWeight: "600",
  },
  divider: {
    height: 1,
    marginVertical: 12,
  },
  concernsBox: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    marginTop: 10,
  },
  concernsHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 6,
  },
  concernsTitle: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  concernItem: {
    fontSize: 13,
    lineHeight: 20,
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  nutrientHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
  },
  nutrientHeaderLabel: {
    fontSize: 11,
    fontWeight: "600",
    width: 70,
    textAlign: "right",
  },
  nutrientRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 5,
  },
  nutrientLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: "500",
  },
  nutrientValue: {
    fontSize: 13,
    width: 70,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  deltaBadge: {
    fontSize: 11,
    fontWeight: "700",
    width: 44,
    textAlign: "right",
  },
  ratingRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 10,
    marginBottom: 4,
  },
  ratingBadge: {
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  ratingText: {
    fontSize: 13,
    fontWeight: "700",
  },
  modRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 6,
  },
  modDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 7,
  },
  modText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 20,
  },
  modifiedName: {
    fontSize: 12,
    fontStyle: "italic",
    marginTop: 4,
  },
  logBtnRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 14,
  },
  logBtnSecondary: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  logBtnSecondaryText: {
    fontSize: 13,
    fontWeight: "600",
  },
  logBtnPrimary: {
    flex: 1.4,
    borderRadius: 10,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  logBtnPrimaryText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#ffffff",
  },
  logSuccessBox: {
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
  },
  logSuccessText: {
    fontSize: 13,
    fontWeight: "600",
  },
  futureMealBox: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    marginBottom: 8,
  },
  futureMealHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 6,
  },
  futureMealLabel: {
    fontSize: 13,
    fontWeight: "700",
  },
  futureMealHint: {
    fontSize: 11,
    marginLeft: "auto",
  },
  chipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 8,
  },
  chip: {
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  chipLabel: {
    fontSize: 10,
    fontWeight: "600",
  },
  chipVal: {
    fontSize: 11,
    fontWeight: "700",
  },
  suggestionRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginBottom: 4,
  },
  suggestionBullet: {
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 20,
  },
  suggestionText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 20,
  },
  explanation: {
    fontSize: 13,
    lineHeight: 19,
    fontStyle: "italic",
    marginTop: 10,
  },
});
