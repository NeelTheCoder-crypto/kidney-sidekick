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
const COMORBIDITY_OPTIONS = [
  "Diabetes", "Hypertension", "Heart Disease", "Anemia",
  "Obesity", "Gout", "Liver Disease", "Osteoporosis",
];
const CUISINE_OPTIONS = [
  "American", "Mediterranean", "Asian", "Mexican",
  "Indian", "Italian", "Middle Eastern", "Caribbean",
  "Japanese", "Chinese", "Thai", "Greek",
];
const SEVERITY_OPTIONS = [
  { value: "mild" as const, label: "Mild" },
  { value: "moderate" as const, label: "Moderate" },
  { value: "severe" as const, label: "Severe" },
];

type Step = 1 | 2 | 3 | 4;

interface Comorbidity {
  comorbidity_name: string;
  severity: "mild" | "moderate" | "severe";
}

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
  comorbidities: Comorbidity[];
  top_cuisines: string[];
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
    comorbidities: [],
    top_cuisines: [],
  });

  function update<K extends keyof FormData>(key: K, value: FormData[K]) {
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

  function validateStep4(): string | null {
    if (form.top_cuisines.length < 1) return "Please select at least 1 cuisine preference";
    if (form.top_cuisines.length > 3) return "Please select up to 3 cuisines";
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
    } else if (step === 3) {
      setStep(4);
    }
  }

  async function handleSubmit() {
    const err = validateStep4();
    if (err) { Alert.alert("Invalid Input", err); return; }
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
        comorbidities: form.comorbidities.length > 0 ? form.comorbidities : undefined,
        top_cuisines: form.top_cuisines.map((c, i) => ({ cuisine_name: c, priority_rank: i + 1 })),
      };
      await register(data);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace("/(tabs)" as never);
    } catch (err: unknown) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const msg = err instanceof Error ? err.message : "Registration failed";
      Alert.alert("Registration Failed", msg);
    } finally {
      setIsLoading(false);
    }
  }

  const TOTAL_STEPS = 4;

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

        {step === 1 && <Step1 colors={colors} form={form} update={(k, v) => update(k, v as never)} />}
        {step === 2 && <Step2 colors={colors} form={form} update={(k, v) => update(k, v as never)} />}
        {step === 3 && <Step3 colors={colors} form={form} update={(k, v) => update(k, v as never)} />}
        {step === 4 && (
          <Step4
            colors={colors}
            form={form}
            onComorbidityToggle={(name) => {
              const existing = form.comorbidities.find((c) => c.comorbidity_name === name);
              if (existing) {
                update("comorbidities", form.comorbidities.filter((c) => c.comorbidity_name !== name));
              } else {
                update("comorbidities", [...form.comorbidities, { comorbidity_name: name, severity: "mild" }]);
              }
            }}
            onSeverityChange={(name, severity) => {
              update("comorbidities", form.comorbidities.map((c) =>
                c.comorbidity_name === name ? { ...c, severity } : c
              ));
            }}
            onCuisineToggle={(cuisine) => {
              if (form.top_cuisines.includes(cuisine)) {
                update("top_cuisines", form.top_cuisines.filter((c) => c !== cuisine));
              } else if (form.top_cuisines.length < 3) {
                update("top_cuisines", [...form.top_cuisines, cuisine]);
              }
            }}
          />
        )}

        {step < 4 ? (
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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={[fStyles.label, { color: colors.mutedForeground }]}>{label}</Text>
      {children}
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
      <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>Start your CKD food safety journey</Text>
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

function computeAge(dob: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const birth = new Date(dob);
  if (isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age > 0 && age < 130 ? age : null;
}

function formatDateInput(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

function Step2({ colors, form, update }: { colors: ReturnType<typeof useColors>; form: FormData; update: (k: keyof FormData, v: string) => void }) {
  const age = computeAge(form.date_of_birth);

  function handleDateChange(raw: string) {
    update("date_of_birth", formatDateInput(raw));
  }

  return (
    <View>
      <Text style={[styles.stepTitle, { color: colors.foreground }]}>About you</Text>
      <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>Used to calculate personalized nutrient limits</Text>
      <Field label="Date of Birth">
        <View style={[fStyles.inputWrap, { borderColor: colors.border, backgroundColor: colors.background }]}>
          <Feather name="calendar" size={15} color={colors.mutedForeground} style={{ marginRight: 8 }} />
          <TextInput
            style={[fStyles.input, { color: colors.foreground }]}
            value={form.date_of_birth}
            onChangeText={handleDateChange}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.mutedForeground}
            keyboardType="numeric"
            maxLength={10}
          />
          {form.date_of_birth.length > 0 && (
            <Text style={[fStyles.dateMask, { color: colors.mutedForeground }]}>
              {form.date_of_birth.length < 10 ? "YYYY-MM-DD".slice(form.date_of_birth.length) : ""}
            </Text>
          )}
        </View>
        {age !== null && (
          <View style={[styles.ageBadge, { backgroundColor: colors.secondary }]}>
            <Feather name="user" size={13} color={colors.primary} />
            <Text style={[styles.ageText, { color: colors.primary }]}>Age: {age} years</Text>
          </View>
        )}
      </Field>
      <Field label="Gender">
        <View style={styles.choiceRow}>
          {GENDERS.map((g) => (
            <TouchableOpacity
              key={g.value}
              style={[styles.choiceBtn, { borderColor: form.gender === g.value ? colors.primary : colors.border, backgroundColor: form.gender === g.value ? colors.secondary : colors.background }]}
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

function Step3({ colors, form, update }: { colors: ReturnType<typeof useColors>; form: FormData; update: (k: keyof FormData, v: number | string) => void }) {
  return (
    <View>
      <Text style={[styles.stepTitle, { color: colors.foreground }]}>Your CKD profile</Text>
      <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>We'll set your nutrient thresholds based on NKF/KDOQI guidelines</Text>
      <Field label="CKD Stage">
        <View style={styles.stageRow}>
          {CKD_STAGES.map((s) => (
            <TouchableOpacity
              key={s}
              style={[styles.stageBtn, { borderColor: form.ckd_stage === s ? colors.primary : colors.border, backgroundColor: form.ckd_stage === s ? colors.primary : colors.background }]}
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
              style={[styles.dialysisBtn, { borderColor: form.dialysis_type === d.value ? colors.primary : colors.border, backgroundColor: form.dialysis_type === d.value ? colors.secondary : colors.background }]}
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

function Step4({
  colors, form, onComorbidityToggle, onSeverityChange, onCuisineToggle,
}: {
  colors: ReturnType<typeof useColors>;
  form: FormData;
  onComorbidityToggle: (name: string) => void;
  onSeverityChange: (name: string, severity: "mild" | "moderate" | "severe") => void;
  onCuisineToggle: (cuisine: string) => void;
}) {
  return (
    <View>
      <Text style={[styles.stepTitle, { color: colors.foreground }]}>Health & Food Preferences</Text>
      <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>Helps us personalize your food recommendations</Text>

      <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Other health conditions (optional)</Text>
      <View style={styles.chipGrid}>
        {COMORBIDITY_OPTIONS.map((name) => {
          const selected = form.comorbidities.find((c) => c.comorbidity_name === name);
          return (
            <TouchableOpacity
              key={name}
              style={[styles.chip, { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.secondary : colors.background }]}
              onPress={() => onComorbidityToggle(name)}
            >
              <Text style={[styles.chipText, { color: selected ? colors.primary : colors.mutedForeground }]}>{name}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {form.comorbidities.length > 0 && (
        <View style={[styles.severityContainer, { borderColor: colors.border }]}>
          <Text style={[styles.sectionLabel, { color: colors.foreground, marginBottom: 10 }]}>Severity</Text>
          {form.comorbidities.map((c) => (
            <View key={c.comorbidity_name} style={styles.severityRow}>
              <Text style={[styles.comorbiditName, { color: colors.foreground }]}>{c.comorbidity_name}</Text>
              <View style={styles.severityBtns}>
                {SEVERITY_OPTIONS.map((s) => (
                  <TouchableOpacity
                    key={s.value}
                    style={[styles.severityBtn, { borderColor: c.severity === s.value ? colors.primary : colors.border, backgroundColor: c.severity === s.value ? colors.secondary : "transparent" }]}
                    onPress={() => onSeverityChange(c.comorbidity_name, s.value)}
                  >
                    <Text style={[styles.severityBtnText, { color: c.severity === s.value ? colors.primary : colors.mutedForeground }]}>{s.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ))}
        </View>
      )}

      <Text style={[styles.sectionLabel, { color: colors.foreground, marginTop: 20 }]}>
        Top 3 cuisine preferences <Text style={{ color: colors.primary }}>({form.top_cuisines.length}/3)</Text>
      </Text>
      <Text style={[styles.stepSubtitle, { color: colors.mutedForeground, marginTop: -4 }]}>Select up to 3 favorites</Text>
      <View style={styles.chipGrid}>
        {CUISINE_OPTIONS.map((cuisine) => {
          const selected = form.top_cuisines.includes(cuisine);
          const rank = form.top_cuisines.indexOf(cuisine) + 1;
          const isMaxed = form.top_cuisines.length >= 3 && !selected;
          return (
            <TouchableOpacity
              key={cuisine}
              style={[styles.chip, {
                borderColor: selected ? colors.primary : colors.border,
                backgroundColor: selected ? colors.secondary : colors.background,
                opacity: isMaxed ? 0.5 : 1,
              }]}
              onPress={() => onCuisineToggle(cuisine)}
              disabled={isMaxed}
            >
              <Text style={[styles.chipText, { color: selected ? colors.primary : colors.mutedForeground }]}>
                {selected ? `${rank}. ` : ""}{cuisine}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const fStyles = StyleSheet.create({
  label: { fontSize: 13, fontFamily: "Rubik_500Medium", marginBottom: 6 },
  inputWrap: { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 12, height: 48 },
  input: { flex: 1, fontSize: 15, fontFamily: "Rubik_400Regular" },
  dateMask: { fontSize: 15, fontFamily: "Rubik_400Regular", opacity: 0.35 },
});

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: 24 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 28 },
  backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  progressWrap: { flexDirection: "row", gap: 6 },
  progressDot: { width: 24, height: 4, borderRadius: 2 },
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
  stageHint: { fontSize: 12, fontFamily: "Rubik_400Regular", lineHeight: 18, marginBottom: 16 },
  choiceCol: { gap: 8 },
  dialysisBtn: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 12, borderWidth: 1.5 },
  dialysisBtnText: { fontSize: 14, fontFamily: "Rubik_500Medium" },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  sectionLabel: { fontSize: 15, fontFamily: "Rubik_600SemiBold", marginBottom: 12 },
  chipGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1.5 },
  chipText: { fontSize: 13, fontFamily: "Rubik_500Medium" },
  severityContainer: { borderWidth: 1, borderRadius: 12, padding: 16, marginBottom: 8 },
  severityRow: { marginBottom: 12 },
  comorbiditName: { fontSize: 13, fontFamily: "Rubik_500Medium", marginBottom: 6 },
  severityBtns: { flexDirection: "row", gap: 6 },
  severityBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1.5 },
  severityBtnText: { fontSize: 12, fontFamily: "Rubik_500Medium" },
  ageBadge: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, alignSelf: "flex-start" },
  ageText: { fontSize: 13, fontFamily: "Rubik_500Medium" },
});
