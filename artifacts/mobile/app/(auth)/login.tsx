import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  Alert,
} from "react-native";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useColors } from "@/hooks/useColors";
import { useAuth } from "@/contexts/AuthContext";

export default function LoginScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { login } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});

  function validate() {
    const errs: typeof errors = {};
     if (!email.trim()) errs.email = "Enter your email address.";
     else if (!/\S+@\S+\.\S+/.test(email)) errs.email = "Check your email address and try again.";
     if (!password) errs.password = "Enter your password.";
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleLogin() {
    if (!validate()) return;
    setIsLoading(true);
    try {
      await login(email.trim().toLowerCase(), password);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace("/(tabs)" as never);
    } catch (err: unknown) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const msg = err instanceof Error ? err.message : "Login failed";
       Alert.alert("Could not sign in", msg);
    } finally {
      setIsLoading(false);
    }
  }

  const isWeb = Platform.OS === "web";
  const topPad = isWeb ? 67 : insets.top;

  return (
    <View
      style={[styles.flex, { backgroundColor: colors.background }]}
    >
      <KeyboardAwareScrollViewCompat
        contentContainerStyle={[styles.scroll, { paddingTop: topPad + 40, paddingBottom: isWeb ? 34 : insets.bottom + 20 }]}
        bottomOffset={20}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View style={[styles.logoContainer, { backgroundColor: colors.primary }]}>
            <Feather name="activity" size={28} color="#ffffff" />
          </View>
          <Text style={[styles.title, { color: colors.foreground }]}>Kidney Sidekick</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
             Help with food choices and kidney health
          </Text>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
           <Text style={[styles.cardTitle, { color: colors.foreground }]}>Sign in to your account</Text>

          <View style={styles.field}>
             <Text style={[styles.label, { color: colors.foreground }]}>Email address</Text>
            <View style={[styles.inputWrap, { borderColor: errors.email ? colors.destructive : colors.border, backgroundColor: colors.background }]}>
              <Feather name="mail" size={16} color={colors.mutedForeground} style={styles.inputIcon} />
              <TextInput
                style={[styles.input, { color: colors.foreground }]}
                placeholder="you@example.com"
                placeholderTextColor={colors.mutedForeground}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                autoComplete="email"
                 accessibilityLabel="Email address"
                 accessibilityHint="Type the email address you used to create your account"
                 allowFontScaling
                testID="email-input"
              />
            </View>
             {errors.email ? <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>{errors.email}</Text> : null}
          </View>

          <View style={styles.field}>
             <Text style={[styles.label, { color: colors.foreground }]}>Password</Text>
            <View style={[styles.inputWrap, { borderColor: errors.password ? colors.destructive : colors.border, backgroundColor: colors.background }]}>
              <Feather name="lock" size={16} color={colors.mutedForeground} style={styles.inputIcon} />
              <TextInput
                style={[styles.input, { color: colors.foreground }]}
                 placeholder="Enter your password"
                placeholderTextColor={colors.mutedForeground}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                autoComplete="password"
                 accessibilityLabel="Password"
                 allowFontScaling
                testID="password-input"
              />
               <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeBtn} accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"}>
                <Feather name={showPassword ? "eye-off" : "eye"} size={16} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
             {errors.password ? <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>{errors.password}</Text> : null}
          </View>

          <TouchableOpacity
            style={[styles.loginBtn, { backgroundColor: colors.primary, opacity: isLoading ? 0.7 : 1 }]}
            onPress={handleLogin}
            disabled={isLoading}
             accessibilityRole="button"
             accessibilityLabel="Sign in"
             accessibilityState={{ disabled: isLoading, busy: isLoading }}
            testID="login-button"
          >
            {isLoading ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.loginBtnText}>Sign In</Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.footer}>
          <Text style={[styles.footerText, { color: colors.mutedForeground }]}>Don't have an account?</Text>
           <TouchableOpacity onPress={() => router.push("/(auth)/register")} testID="register-link" style={styles.footerButton} accessibilityRole="button" accessibilityLabel="Create a new account">
             <Text style={[styles.footerLink, { color: colors.primary }]}>Create an account</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: 20 },
  header: { alignItems: "center", marginBottom: 32 },
  logoContainer: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
    shadowColor: "#0891b2",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  title: { fontSize: 26, fontFamily: "Rubik_700Bold", marginBottom: 6 },
  subtitle: { fontSize: 17, fontFamily: "Rubik_400Regular", textAlign: "center", lineHeight: 25 },
  card: {
    borderRadius: 20,
    borderWidth: 1,
     padding: 20,
    marginBottom: 24,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  cardTitle: { fontSize: 22, fontFamily: "Rubik_600SemiBold", marginBottom: 24 },
  field: { marginBottom: 22 },
  label: { fontSize: 17, fontFamily: "Rubik_500Medium", marginBottom: 8 },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
     minHeight: 56,
  },
  inputIcon: { marginRight: 8 },
  input: { flex: 1, fontSize: 17, fontFamily: "Rubik_400Regular", minHeight: 54 },
  eyeBtn: { minWidth: 48, minHeight: 48, justifyContent: "center", alignItems: "center" },
  error: { fontSize: 16, fontFamily: "Rubik_400Regular", marginTop: 6 },
  loginBtn: {
     minHeight: 56,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
    shadowColor: "#0891b2",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  loginBtnText: { fontSize: 18, fontFamily: "Rubik_600SemiBold", color: "#ffffff" },
  footer: { justifyContent: "center", alignItems: "center", paddingBottom: 16 },
  footerText: { fontSize: 17, fontFamily: "Rubik_400Regular" },
  footerButton: { minHeight: 52, justifyContent: "center", paddingHorizontal: 12 },
  footerLink: { fontSize: 18, fontFamily: "Rubik_600SemiBold" },
});
