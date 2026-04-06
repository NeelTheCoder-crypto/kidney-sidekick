import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  Alert,
  Platform,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useColors } from "@/hooks/useColors";
import { useAuth, type RegisterData } from "@/contexts/AuthContext";

const CKD_STAGES = [1, 2, 3, 4, 5] as const;
const DIALYSIS_TYPES = [
  { value: "none" as const, label: "None" },
  { value: "hemodialysis" as const, label: "Hemodialysis" },
  { value: "peritoneal" as const, label: "Peritoneal" },
  { value: "home" as const, label: "Home Dialysis" },
];
const GENDERS = [
  { value: "male" as const, label: "Male" },
  { value: "female" as const, label: "Female" },
  { value: "other" as const, label: "Other" },
];

type Step = 1 | 2 | 3;

interface FormData {
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
  date_of_birth: string;
  gender: "male" | "female" | "other";
  height_cm: string;
  weight_kg: string;
  ckd_stage: number;
  dialysis_type: "hemodialysis" | "peritoneal" | "home" | "none";
}

export default function RegisterScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { register } = useAuth();
  const isWeb = Platform.OS === "web";
  const topPad = isWeb ? 67 : insets.top;

  const [step, setStep] = useState<Step>(1);
  const [isLoading, setIsLoading] = useState(false);
  const [form, setForm] = useState<FormData>({
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
    date_of_birth: "",
    gender: "male",
    height_cm: "",
    weight_kg: "",
    ckd_stage: 3,
    dialysis_type: "none",
  });

  function update(key: keyof FormData, value: string | number) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function validateStep1(): string | null {
    if (!form.username.trim() || form.username.length < 2) return "Name must be at least 2 characters";
    if (!form.email.trim() || !/\S+@\S+\.\S+/.test(form.email)) return "Enter a valid email";
    if (form.password.length < 8) return "Password must be at least 8 characters";
    if (form.password !== form.confirmPassword) return "Passwords do not match";
    return null;
  }

  function validateStep2(): string | null {
    if (!form.date_of_birth || !/^\d{4}-\d{2}-\d{2}$/.test(form.date_of_birth)) return "Enter date of birth (YYYY-MM-DD)";
    if (!form.height_cm || isNaN(Number(form.height_cm)) || Number(form.height_cm) <= 0) return "Enter a valid height";
    if (!form.weight_kg || isNaN(Number(form.weight_kg)) || Number(form.weight_kg) <= 0) return "Enter a valid weight";
    return null;
  }

  function handleNext() {
    if (step === 1) {
      const err = validateStep1();
      if (err) { Alert.alert("Invalid Input", err); return; }
      setStep(2);
    } else if (step === 2) {
      const err = validateStep2();
      if (err) { Alert.alert("Invalid Input", err); return; }
      setStep(3);
    }
  }

  async function handleSubmit() {
    setIsLoading(true);
    try {
      const data: RegisterData = {
        username: form.username.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        date_of_birth: form.date_of_birth,
        gender: form.gender,
        height_cm: Number(form.height_cm),
        weight_kg: Number(form.weight_kg),
        ckd_stage: form.ckd_stage,
        dialysis_type: form.dialysis_type,
      };
      await register(data);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace("/(tabs)/");
    } catch (err: unknown) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const msg = err instanceof Error ? err.message : "Registration failed";
      Alert.alert("Registration Failed", msg);
    } finally {
      setIsLoading(false);
    }
  }

  const TOTAL_STEPS = 3;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: topPad + 16, paddingBottom: isWeb ? 34 : insets.bottom + 20 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topRow}>
          {step > 1 ? (
            <TouchableOpacity onPress={() => setStep((s) => (s - 1) as Step)} style={styles.backBtn}>
              <Feather name="arrow-left" size={22} color={colors.foreground} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
              <Feather name="x" size={22} color={colors.foreground} />
            </TouchableOpacity>
          )}
          <View style={styles.progressWrap}>
            {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
              <View
                key={i}
                style={[
                  styles.progressDot,
                  { backgroundColor: i + 1 <= step ? colors.primary : colors.border },
                ]}
              />
            ))}
          </View>
          <View style={{ width: 40 }} />
        </View>

        {step === 1 && (
          <Step1
            colors={colors}
            form={form}
            update={update}
          />
        )}
        {step === 2 && (
          <Step2
            colors={colors}
            form={form}
            update={update}
          />
        )}
        {step === 3 && (
          <Step3
            colors={colors}
            form={form}
            update={update}
          />
        )}

        {step < 3 ? (
          <TouchableOpacity
            style={[styles.nextBtn, { backgroundColor: colors.primary }]}
            onPress={handleNext}
          >
            <Text style={styles.nextBtnText}>Continue</Text>
            <Feather name="arrow-right" size={18} color="#ffffff" />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.nextBtn, { backgroundColor: colors.primary, opacity: isLoading ? 0.7 : 1 }]}
            onPress={handleSubmit}
            disabled={isLoading}
            testID="submit-register"
          >
            {isLoading ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <>
                <Text style={styles.nextBtnText}>Create Account</Text>
                <Feather name="check" size={18} color="#ffffff" />
              </>
            )}
          </TouchableOpacity>
        )}

        {step === 1 && (
          <View style={styles.loginRow}>
            <Text style={[styles.loginText, { color: colors.mutedForeground }]}>Already have an account?</Text>
            <TouchableOpacity onPress={() => router.push("/(auth)/login")}>
              <Text style={[styles.loginLink, { color: colors.primary }]}> Sign In</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function Field({
  label, error, children,
}: {
  label: string; error?: string; children: React.ReactNode;
}) {
  const colors = useColors();
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={[fStyles.label, { color: colors.mutedForeground }]}>{label}</Text>
      {children}
      {error ? <Text style={[fStyles.error, { color: colors.destructive }]}>{error}</Text> : null}
    </View>
  );
}

function InputBox({
  value, onChangeText, placeholder, keyboardType, secureTextEntry, icon, colors, onPressIcon,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  keyboardType?: "default" | "email-address" | "numeric" | "decimal-pad";
  secureTextEntry?: boolean;
  icon?: keyof typeof Feather.glyphMap;
  colors: ReturnType<typeof useColors>;
  onPressIcon?: () => void;
}) {
  return (
    <View style={[fStyles.inputWrap, { borderColor: colors.border, backgroundColor: colors.background }]}>
      {icon && <Feather name={icon} size={15} color={colors.mutedForeground} style={{ marginRight: 8 }} />}
      <TextInput
        style={[fStyles.input, { color: colors.foreground }]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        keyboardType={keyboardType}
        secureTextEntry={secureTextEntry}
      />
      {onPressIcon && (
        <TouchableOpacity onPress={onPressIcon} style={{ padding: 4 }}>
          <Feather name={secureTextEntry ? "eye" : "eye-off"} size={15} color={colors.mutedForeground} />
        </TouchableOpacity>
      )}
    </View>
  );
}

function Step1({ colors, form, update }: { colors: ReturnType<typeof useColors>; form: FormData; update: (k: keyof FormData, v: string) => void }) {
  const [showPwd, setShowPwd] = useState(false);
  return (
    <View>
      <Text style={[styles.stepTitle, { color: colors.foreground }]}>Create your account</Text>
      <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>Start your CKD food journey</Text>
      <Field label="Your Name">
        <InputBox value={form.username} onChangeText={(v) => update("username", v)} placeholder="John Doe" icon="user" colors={colors} />
      </Field>
      <Field label="Email Address">
        <InputBox value={form.email} onChangeText={(v) => update("email", v)} placeholder="you@example.com" keyboardType="email-address" icon="mail" colors={colors} />
      </Field>
      <Field label="Password">
        <InputBox value={form.password} onChangeText={(v) => update("password", v)} placeholder="Min 8 characters" secureTextEntry={!showPwd} icon="lock" colors={colors} onPressIcon={() => setShowPwd(!showPwd)} />
      </Field>
      <Field label="Confirm Password">
        <InputBox value={form.confirmPassword} onChangeText={(v) => update("confirmPassword", v)} placeholder="Re-enter password" secureTextEntry={!showPwd} icon="lock" colors={colors} />
      </Field>
    </View>
  );
}

function Step2({ colors, form, update }: { colors: ReturnType<typeof useColors>; form: FormData; update: (k: keyof FormData, v: string) => void }) {
  return (
    <View>
      <Text style={[styles.stepTitle, { color: colors.foreground }]}>About you</Text>
      <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>Used to calculate personalized nutrient limits</Text>
      <Field label="Date of Birth (YYYY-MM-DD)">
        <InputBox value={form.date_of_birth} onChangeText={(v) => update("date_of_birth", v)} placeholder="1980-01-15" keyboardType="numeric" icon="calendar" colors={colors} />
      </Field>
      <Field label="Gender">
        <View style={styles.choiceRow}>
          {GENDERS.map((g) => (
            <TouchableOpacity
              key={g.value}
              style={[
                styles.choiceBtn,
                { borderColor: form.gender === g.value ? colors.primary : colors.border, backgroundColor: form.gender === g.value ? colors.secondary : colors.background },
              ]}
              onPress={() => update("gender", g.value)}
            >
              <Text style={[styles.choiceBtnText, { color: form.gender === g.value ? colors.primary : colors.mutedForeground }]}>{g.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </Field>
      <View style={styles.row2}>
        <View style={{ flex: 1 }}>
          <Field label="Height (cm)">
            <InputBox value={form.height_cm} onChangeText={(v) => update("height_cm", v)} placeholder="170" keyboardType="numeric" icon="trending-up" colors={colors} />
          </Field>
        </View>
        <View style={{ width: 12 }} />
        <View style={{ flex: 1 }}>
          <Field label="Weight (kg)">
            <InputBox value={form.weight_kg} onChangeText={(v) => update("weight_kg", v)} placeholder="70" keyboardType="decimal-pad" icon="droplet" colors={colors} />
          </Field>
        </View>
      </View>
    </View>
  );
}

function Step3({ colors, form, update }: { colors: ReturnType<typeof useColors>; form: FormData; update: (k: keyof FormData, v: string | number) => void }) {
  return (
    <View>
      <Text style={[styles.stepTitle, { color: colors.foreground }]}>Your CKD profile</Text>
      <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>We'll set your nutrient thresholds based on NKF/KDOQI guidelines</Text>
      <Field label="CKD Stage">
        <View style={styles.stageRow}>
          {CKD_STAGES.map((s) => (
            <TouchableOpacity
              key={s}
              style={[
                styles.stageBtn,
                { borderColor: form.ckd_stage === s ? colors.primary : colors.border, backgroundColor: form.ckd_stage === s ? colors.primary : colors.background },
              ]}
              onPress={() => update("ckd_stage", s)}
            >
              <Text style={[styles.stageBtnText, { color: form.ckd_stage === s ? "#ffffff" : colors.mutedForeground }]}>{s}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={[styles.stageHint, { color: colors.mutedForeground }]}>
          {form.ckd_stage <= 2 ? "Early stage — kidney function is still fairly good" : form.ckd_stage === 3 ? "Moderate — some diet restrictions recommended" : form.ckd_stage === 4 ? "Severe — significant dietary restrictions needed" : "Kidney failure — strictest dietary management"}
        </Text>
      </Field>
      <Field label="Dialysis Type">
        <View style={styles.choiceCol}>
          {DIALYSIS_TYPES.map((d) => (
            <TouchableOpacity
              key={d.value}
              style={[
                styles.dialysisBtn,
                { borderColor: form.dialysis_type === d.value ? colors.primary : colors.border, backgroundColor: form.dialysis_type === d.value ? colors.secondary : colors.background },
              ]}
              onPress={() => update("dialysis_type", d.value)}
            >
              <View style={[styles.radio, { borderColor: form.dialysis_type === d.value ? colors.primary : colors.border }]}>
                {form.dialysis_type === d.value && <View style={[styles.radioDot, { backgroundColor: colors.primary }]} />}
              </View>
              <Text style={[styles.dialysisBtnText, { color: form.dialysis_type === d.value ? colors.primary : colors.foreground }]}>{d.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </Field>
    </View>
  );
}

const fStyles = StyleSheet.create({
  label: { fontSize: 13, fontFamily: "Rubik_500Medium", marginBottom: 6 },
  inputWrap: {
    flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 12, height: 48,
  },
  input: { flex: 1, fontSize: 15, fontFamily: "Rubik_400Regular" },
  error: { fontSize: 12, fontFamily: "Rubik_400Regular", marginTop: 4 },
});

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: 24 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 28 },
  backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  progressWrap: { flexDirection: "row", gap: 6 },
  progressDot: { width: 28, height: 4, borderRadius: 2 },
  stepTitle: { fontSize: 24, fontFamily: "Rubik_700Bold", marginBottom: 6 },
  stepSubtitle: { fontSize: 14, fontFamily: "Rubik_400Regular", lineHeight: 20, marginBottom: 24 },
  nextBtn: {
    height: 52, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 8, marginBottom: 16,
    shadowColor: "#0891b2", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4,
  },
  nextBtnText: { fontSize: 16, fontFamily: "Rubik_600SemiBold", color: "#ffffff" },
  loginRow: { flexDirection: "row", justifyContent: "center", alignItems: "center" },
  loginText: { fontSize: 14, fontFamily: "Rubik_400Regular" },
  loginLink: { fontSize: 14, fontFamily: "Rubik_600SemiBold" },
  choiceRow: { flexDirection: "row", gap: 8 },
  choiceBtn: { flex: 1, height: 42, borderRadius: 10, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  choiceBtnText: { fontSize: 13, fontFamily: "Rubik_500Medium" },
  row2: { flexDirection: "row" },
  stageRow: { flexDirection: "row", gap: 8, marginBottom: 10 },
  stageBtn: { flex: 1, height: 48, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  stageBtnText: { fontSize: 16, fontFamily: "Rubik_700Bold" },
  stageHint: { fontSize: 12, fontFamily: "Rubik_400Regular", lineHeight: 18 },
  choiceCol: { gap: 8 },
  dialysisBtn: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 12, borderWidth: 1.5 },
  dialysisBtnText: { fontSize: 14, fontFamily: "Rubik_500Medium" },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
});
