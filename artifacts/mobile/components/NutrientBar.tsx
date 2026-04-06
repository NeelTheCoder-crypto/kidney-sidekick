import React from "react";
import { View, Text, StyleSheet } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  Easing,
} from "react-native-reanimated";

interface NutrientBarProps {
  label: string;
  value: number;
  max: number;
  unit: string;
  color: string;
}

export function NutrientBar({ label, value, max, unit, color }: NutrientBarProps) {
  const pct = max > 0 ? Math.min(value / max, 1) : 0;
  const isOver = max > 0 && value > max;
  const isWarning = pct >= 0.8 && !isOver;
  const barColor = isOver ? "#ef4444" : isWarning ? "#f59e0b" : color;

  const progress = useSharedValue(0);

  React.useEffect(() => {
    progress.value = withTiming(pct, {
      duration: 600,
      easing: Easing.out(Easing.cubic),
    });
  }, [pct]);

  const animatedBarStyle = useAnimatedStyle(() => ({
    width: `${progress.value * 100}%`,
  }));

  function formatValue(v: number): string {
    if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
    return Math.round(v).toString();
  }

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <Text style={styles.label}>{label}</Text>
        <Text style={[styles.value, { color: barColor }]}>
          {formatValue(value)}<Text style={styles.max}> / {formatValue(max)} {unit}</Text>
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: `${barColor}22` }]}>
        <Animated.View style={[styles.bar, animatedBarStyle, { backgroundColor: barColor }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: 12 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  label: { fontSize: 13, fontFamily: "Rubik_500Medium", color: "#64748b" },
  value: { fontSize: 13, fontFamily: "Rubik_600SemiBold" },
  max: { fontSize: 12, color: "#94a3b8", fontFamily: "Rubik_400Regular" },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  bar: { height: 8, borderRadius: 4 },
});
