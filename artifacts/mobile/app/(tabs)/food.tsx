import React from "react";
import { View, Text, StyleSheet, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";

export default function FoodCheckerScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const topPad = isWeb ? 67 : insets.top;
  const bottomPad = isWeb ? 34 + 84 : insets.bottom + 84;

  return (
    <View style={[styles.container, { backgroundColor: colors.background, paddingTop: topPad + 24, paddingBottom: bottomPad }]}>
      <Text style={[styles.title, { color: colors.foreground }]}>Food Checker</Text>
      <View style={[styles.placeholder, { borderColor: colors.border }]}>
        <View style={[styles.iconWrap, { backgroundColor: colors.secondary }]}>
          <Feather name="search" size={32} color={colors.primary} />
        </View>
        <Text style={[styles.placeholderTitle, { color: colors.foreground }]}>Coming in Task #3</Text>
        <Text style={[styles.placeholderText, { color: colors.mutedForeground }]}>
          Search any food to instantly see if it's safe for your CKD diet, with personalized ratings based on your stage and daily intake.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 24, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 26, fontFamily: "Rubik_700Bold", marginBottom: 24 },
  placeholder: {
    alignItems: "center",
    gap: 16,
    padding: 32,
    borderRadius: 20,
    borderWidth: 1,
    width: "100%",
  },
  iconWrap: { width: 72, height: 72, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  placeholderTitle: { fontSize: 18, fontFamily: "Rubik_600SemiBold" },
  placeholderText: { fontSize: 14, fontFamily: "Rubik_400Regular", textAlign: "center", lineHeight: 22 },
});
