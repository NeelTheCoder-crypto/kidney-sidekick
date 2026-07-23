import React from "react";
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Animated as RNAnimated,
} from "react-native";
import { Feather } from "@expo/vector-icons";

export interface DailyGuidanceResult {
  main_concerns: string[];
  meal_modifications: string[];
  better_alternative?: string | null;
  estimated_improved_rating?: "Green" | "Yellow" | "Red" | null;
  remaining_daily_budget: {
    potassium_mg?: number | null;
    sodium_mg?: number | null;
    phosphorus_mg?: number | null;
    protein_g?: number | null;
    fluid_ml?: number | null;
    calories?: number | null;
  };
  next_meal_suggestions: string[];
  explanation: string;
}

interface DailyGuidanceCardProps {
  guidance: DailyGuidanceResult | null;
  loading: boolean;
}

const IMPROVED_RATING_COLOR: Record<string, string> = {
  Green:  "#10b981",
  Yellow: "#f59e0b",
  Red:    "#ef4444",
};

function BudgetChip({ label, value, unit }: { label: string; value: number; unit: string }) {
  return (
    <View style={styles.budgetChip}>
      <Text style={styles.budgetLabel}>{label}</Text>
      <Text style={styles.budgetValue}>{value}{unit}</Text>
    </View>
  );
}

function PulsingDot() {
  const opacity = React.useRef(new RNAnimated.Value(0.3)).current;
  React.useEffect(() => {
    const anim = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(opacity, { toValue: 1,   duration: 600, useNativeDriver: true }),
        RNAnimated.timing(opacity, { toValue: 0.3, duration: 600, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, []);
  return <RNAnimated.View style={[styles.pulsingDot, { opacity }]} />;
}

export function DailyGuidanceCard({ guidance, loading }: DailyGuidanceCardProps) {
  if (loading) {
    return (
      <View style={[styles.wrapper, styles.loadingWrapper]}>
        <View style={styles.loadingHeader}>
          <PulsingDot />
          <Text style={styles.loadingText}>Personalizing your kidney guidance…</Text>
        </View>
        <View style={styles.loadingRows}>
          <View style={[styles.skeletonRow, { width: "90%" }]} />
          <View style={[styles.skeletonRow, { width: "70%" }]} />
          <View style={[styles.skeletonRow, { width: "80%" }]} />
        </View>
      </View>
    );
  }

  if (!guidance) return null;

  const { main_concerns, meal_modifications, better_alternative, estimated_improved_rating, remaining_daily_budget, next_meal_suggestions, explanation } = guidance;
  const rdb = remaining_daily_budget;
  const hasBudget = rdb.potassium_mg != null || rdb.sodium_mg != null || rdb.phosphorus_mg != null || rdb.protein_g != null || rdb.fluid_ml != null;
  const ratingColor = estimated_improved_rating ? IMPROVED_RATING_COLOR[estimated_improved_rating] : null;

  return (
    <View style={styles.wrapper}>
      <View style={styles.header}>
        <View style={styles.headerIcon}>
          <Feather name="activity" size={18} color="#0d9488" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Kidney Sidekick Recommendation</Text>
          <Text style={styles.headerSub}>Personalized to your intake today</Text>
        </View>
      </View>

      {main_concerns.length > 0 && (
        <View style={styles.section}>
          <View style={styles.sectionTitleRow}>
            <Feather name="alert-triangle" size={13} color="#b45309" />
            <Text style={styles.sectionTitle}>Today's Main Concerns</Text>
          </View>
          {main_concerns.map((concern, i) => (
            <View key={i} style={styles.bulletRow}>
              <View style={[styles.bullet, { backgroundColor: "#f59e0b" }]} />
              <Text style={styles.bulletText}>{concern}</Text>
            </View>
          ))}
        </View>
      )}

      {meal_modifications.length > 0 && (
        <View style={styles.section}>
          <View style={styles.sectionTitleRow}>
            <Feather name="edit-2" size={13} color="#0d9488" />
            <Text style={styles.sectionTitle}>
              {better_alternative ? `Try This Instead: ${better_alternative}` : "Suggested Modifications"}
            </Text>
          </View>
          {meal_modifications.map((mod, i) => (
            <View key={i} style={styles.bulletRow}>
              <View style={[styles.bullet, { backgroundColor: "#0d9488" }]} />
              <Text style={styles.bulletText}>{mod}</Text>
            </View>
          ))}
          {ratingColor && estimated_improved_rating && (
            <View style={[styles.ratingImprovement, { borderColor: ratingColor, backgroundColor: `${ratingColor}15` }]}>
              <Text style={[styles.ratingImprovementText, { color: ratingColor }]}>
                Estimated after changes: {estimated_improved_rating}
              </Text>
            </View>
          )}
        </View>
      )}

      {hasBudget && (
        <View style={styles.section}>
          <View style={styles.sectionTitleRow}>
            <Feather name="bar-chart-2" size={13} color="#6366f1" />
            <Text style={styles.sectionTitle}>Remaining Budget Today</Text>
          </View>
          <View style={styles.budgetRow}>
            {rdb.potassium_mg  != null && <BudgetChip label="K"       value={Math.round(rdb.potassium_mg)}  unit="mg" />}
            {rdb.sodium_mg     != null && <BudgetChip label="Na"      value={Math.round(rdb.sodium_mg)}     unit="mg" />}
            {rdb.phosphorus_mg != null && <BudgetChip label="P"       value={Math.round(rdb.phosphorus_mg)} unit="mg" />}
            {rdb.protein_g     != null && <BudgetChip label="Protein" value={rdb.protein_g}                 unit="g"  />}
            {rdb.fluid_ml      != null && <BudgetChip label="Fluid"   value={Math.round(rdb.fluid_ml)}      unit="ml" />}
          </View>
        </View>
      )}

      {next_meal_suggestions.length > 0 && (
        <View style={styles.section}>
          <View style={styles.sectionTitleRow}>
            <Feather name="sun" size={13} color="#7c3aed" />
            <Text style={styles.sectionTitle}>For Your Next Meal</Text>
          </View>
          {next_meal_suggestions.map((sug, i) => (
            <View key={i} style={styles.bulletRow}>
              <View style={[styles.bullet, { backgroundColor: "#7c3aed" }]} />
              <Text style={styles.bulletText}>{sug}</Text>
            </View>
          ))}
        </View>
      )}

      {explanation ? (
        <View style={styles.explanationBox}>
          <Text style={styles.explanationText}>{explanation}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: "#99f6e4",
    backgroundColor: "#f0fdfa",
    marginBottom: 16,
    overflow: "hidden",
    shadowColor: "#0d9488",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  loadingWrapper: {
    padding: 16,
  },
  loadingHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 14,
  },
  pulsingDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#0d9488",
  },
  loadingText: {
    fontSize: 13,
    fontFamily: "Rubik_500Medium",
    color: "#0f766e",
  },
  loadingRows: { gap: 8 },
  skeletonRow: {
    height: 11,
    borderRadius: 6,
    backgroundColor: "#99f6e4",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#ccfbf1",
  },
  headerIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "#ccfbf1",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 14,
    fontFamily: "Rubik_700Bold",
    color: "#0f766e",
  },
  headerSub: {
    fontSize: 11,
    fontFamily: "Rubik_400Regular",
    color: "#5eead4",
  },
  section: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 2,
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 12,
    fontFamily: "Rubik_600SemiBold",
    color: "#134e4a",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  bulletRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 6,
  },
  bullet: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 5,
    flexShrink: 0,
  },
  bulletText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Rubik_400Regular",
    color: "#1e3a3a",
    lineHeight: 19,
  },
  ratingImprovement: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginTop: 6,
    marginBottom: 4,
  },
  ratingImprovementText: {
    fontSize: 12,
    fontFamily: "Rubik_600SemiBold",
  },
  budgetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 4,
  },
  budgetChip: {
    backgroundColor: "#ccfbf1",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignItems: "center",
    minWidth: 56,
  },
  budgetLabel: {
    fontSize: 9,
    fontFamily: "Rubik_600SemiBold",
    color: "#0f766e",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  budgetValue: {
    fontSize: 13,
    fontFamily: "Rubik_700Bold",
    color: "#134e4a",
  },
  explanationBox: {
    marginHorizontal: 14,
    marginTop: 10,
    marginBottom: 14,
    backgroundColor: "#ccfbf1",
    borderRadius: 10,
    padding: 10,
  },
  explanationText: {
    fontSize: 12,
    fontFamily: "Rubik_400Regular",
    color: "#0f766e",
    lineHeight: 18,
    fontStyle: "italic",
  },
});
