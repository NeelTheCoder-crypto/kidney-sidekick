import React from "react";
import { View, Text, StyleSheet, Platform } from "react-native";
import Svg, { Circle } from "react-native-svg";
import Animated, {
  useAnimatedProps,
  useSharedValue,
  withTiming,
  Easing,
} from "react-native-reanimated";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

interface NutrientRingProps {
  label: string;
  value: number;
  max: number;
  unit: string;
  color: string;
  size?: number;
  strokeWidth?: number;
}

export function NutrientRing({
  label,
  value,
  max,
  unit,
  color,
  size = 80,
  strokeWidth = 8,
}: NutrientRingProps) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = max > 0 ? Math.min(value / max, 1) : 0;
  const isOver = max > 0 && value > max;

  const progress = useSharedValue(0);

  React.useEffect(() => {
    progress.value = withTiming(pct, {
      duration: 800,
      easing: Easing.out(Easing.cubic),
    });
  }, [pct]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - progress.value),
  }));

  const displayColor = isOver ? "#ef4444" : color;

  function formatValue(v: number): string {
    if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
    return Math.round(v).toString();
  }

  return (
    <View style={styles.container}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size} style={Platform.OS === "web" ? styles.webRingRotation : undefined}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke="#e0f2fe"
            strokeWidth={strokeWidth}
            fill="none"
            opacity={0.4}
          />
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={displayColor}
            strokeWidth={strokeWidth}
            fill="none"
            strokeDasharray={circumference}
            animatedProps={animatedProps}
            strokeLinecap="round"
            rotation={Platform.OS === "web" ? undefined : -90}
            origin={Platform.OS === "web" ? undefined : `${size / 2}, ${size / 2}`}
          />
        </Svg>
        <View style={[StyleSheet.absoluteFill, styles.centerContent]}>
          <Text style={[styles.value, { color: displayColor }]}>{formatValue(value)}</Text>
          <Text style={styles.unit}>{unit}</Text>
        </View>
      </View>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.maxText}>{`/ ${formatValue(max)}`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  webRingRotation: {
    transform: [{ rotate: "-90deg" }],
  },
  container: {
    alignItems: "center",
    gap: 4,
  },
  centerContent: {
    alignItems: "center",
    justifyContent: "center",
  },
  value: {
    fontSize: 15,
    fontFamily: "Rubik_700Bold",
    letterSpacing: -0.5,
  },
  unit: {
    fontSize: 9,
    color: "#64748b",
    fontFamily: "Rubik_400Regular",
  },
  label: {
    fontSize: 12,
    fontFamily: "Rubik_600SemiBold",
    color: "#0f2027",
    marginTop: 2,
  },
  maxText: {
    fontSize: 10,
    color: "#94a3b8",
    fontFamily: "Rubik_400Regular",
  },
});
