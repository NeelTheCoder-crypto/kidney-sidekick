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
  { value: "home" as const, label: "Home Hemodialysis" },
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

type NutrientLevel = "low" | "standard" | "high";

const NUTRIENT_CONFIGS: Array<{
  key: keyof Pick<FormData, "calories_level" | "protein_level" | "potassium_level" | "phosphorus_level" | "sodium_level" | "fluid_level">;
  label: string;
  unit: string;
  icon: keyof typeof Feather.glyphMap;
  hint: string;
  levels: { low: string; standard: string; high: string };
}> = [
  {
    key: "calories_level",
    label: "Calories",
    unit: "kcal/day",
    icon: "zap",
    hint: "Total daily energy intake",
    levels: { low: "1,600", standard: "2,000", high: "2,400" },
  },
  {
    key: "protein_level",
    label: "Protein",
    unit: "g/kg/day",
    icon: "trending-up",
    hint: "Central to CKD management",
    levels: { low: "0.6", standard: "KDOQI auto", high: "1.2" },
  },
  {
    key: "potassium_level",
    label: "Potassium",
    unit: "mg/day",
    icon: "droplet",
    hint: "Can be dangerous at high levels in CKD",
    levels: { low: "1,500", standard: "2,500", high: "3,500" },
  },
  {
    key: "phosphorus_level",
    label: "Phosphorus",
    unit: "mg/day",
    icon: "shield",
    hint: "Linked to bone and heart health",
    levels: { low: "700", standard: "900", high: "1,200" },
  },
  {
    key: "sodium_level",
    label: "Sodium",
    unit: "mg/day",
    icon: "wind",
    hint: "Controls blood pressure and fluid balance",
    levels: { low: "1,500", standard: "2,300", high: "3,000" },
  },
  {
    key: "fluid_level",
    label: "Fluid",
    unit: "ml/day",
    icon: "coffee",
    hint: "Critical for hemodialysis patients",
    levels: { low: "1,000", standard: "1,500", high: "2,500" },
  },
];

const EXCLUSION_CATEGORIES: Array<{ category: string; items: string[] }> = [
  { category: "Allergens", items: ["Gluten", "Peanuts", "Eggs", "Fish", "Tree Nuts", "Dairy", "Soy", "Shellfish", "Sesame"] },
  { category: "Dairy", items: ["Milk", "Cream", "Cheese", "Yogurt", "Cottage Cheese", "Whey Powder"] },
  { category: "Eggs", items: ["Eggs"] },
  { category: "Grains", items: ["Breakfast Cereals", "Pastas", "Breads", "Rice", "Oatmeal", "Sugar"] },
  { category: "Soy", items: ["Tofu", "Soy Milk"] },
  { category: "Red Meat", items: ["Beef", "Pork/Bacon", "Lamb", "Veal"] },
  { category: "Poultry", items: ["Chicken", "Turkey"] },
  { category: "Fish", items: ["Salmon", "Tuna", "Tilapia", "Sardines", "Trout & Snapper"] },
  { category: "Shellfish", items: ["Shellfish", "Mayo"] },
  { category: "Fats & Nuts", items: ["Avocado", "Peanuts", "Almonds", "Pecans", "Walnuts", "Tree Nuts"] },
  { category: "Legumes", items: ["Peas", "Lentils", "Beans"] },
  { category: "Fruits", items: ["Apples", "Bananas", "Grapes", "Oranges", "Strawberries", "Pineapple", "Blueberries", "Fruit Juice"] },
  { category: "Vegetables", items: ["Artichoke", "Asparagus", "Beets", "Broccoli", "Carrots", "Sprouts", "Celery", "Peppers", "Tomatoes", "Onion", "Garlic", "Eggplant"] },
  { category: "Starchy Vegetables", items: ["Corn", "Potatoes & Yam"] },
  { category: "Other", items: ["Honey", "Non-Kosher Meats"] },
];

type Step = 1 | 2 | 3 | 4 | 5;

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
  calories_level: NutrientLevel;
  protein_level: NutrientLevel;
  potassium_level: NutrientLevel;
  phosphorus_level: NutrientLevel;
  sodium_level: NutrientLevel;
  fluid_level: NutrientLevel;
  food_exclusions: string[];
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
    calories_level: "standard",
    protein_level: "standard",
    potassium_level: "standard",
    phosphorus_level: "standard",
    sodium_level: "standard",
    fluid_level: "standard",
    food_exclusions: [],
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

  function applyStageDefaults(stage: number) {
    const map: Record<number, {
      calories_level: NutrientLevel;
      potassium_level: NutrientLevel;
      phosphorus_level: NutrientLevel;
      sodium_level: NutrientLevel;
      fluid_level: NutrientLevel;
    }> = {
      1: { calories_level: "high",     potassium_level: "high",     phosphorus_level: "high",     sodium_level: "high",     fluid_level: "high"     },
      2: { calories_level: "high",     potassium_level: "high",     phosphorus_level: "high",     sodium_level: "standard", fluid_level: "high"     },
      3: { calories_level: "standard", potassium_level: "standard", phosphorus_level: "standard", sodium_level: "standard", fluid_level: "standard" },
      4: { calories_level: "standard", potassium_level: "low",      phosphorus_level: "low",      sodium_level: "low",      fluid_level: "standard" },
      5: { calories_level: "low",      potassium_level: "low",      phosphorus_level: "low",      sodium_level: "low",      fluid_level: "low"      },
    };
    const defaults = map[stage] ?? map[3];
    setForm((prev) => ({ ...prev, ...defaults }));
  }

  function validateStep5(): string | null {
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
      applyStageDefaults(form.ckd_stage);
      setStep(4);
    } else if (step === 4) {
      setStep(5);
    }
  }

  async function handleSubmit() {
    const err = validateStep5();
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
        calories_level: form.calories_level,
        protein_level: form.protein_level,
        potassium_level: form.potassium_level,
        phosphorus_level: form.phosphorus_level,
        sodium_level: form.sodium_level,
        fluid_level: form.fluid_level,
        food_exclusions: form.food_exclusions.length > 0 ? form.food_exclusions : undefined,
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

  const TOTAL_STEPS = 5;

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
            onLevelChange={(key, level) => update(key, level)}
            onExclusionToggle={(item) => {
              if (form.food_exclusions.includes(item)) {
                update("food_exclusions", form.food_exclusions.filter((e) => e !== item));
              } else {
                update("food_exclusions", [...form.food_exclusions, item]);
              }
            }}
            onCategoryToggle={(items) => {
              const allSelected = items.every((i) => form.food_exclusions.includes(i));
              if (allSelected) {
                update("food_exclusions", form.food_exclusions.filter((e) => !items.includes(e)));
              } else {
                const newExclusions = [...form.food_exclusions];
                for (const item of items) {
                  if (!newExclusions.includes(item)) newExclusions.push(item);
                }
                update("food_exclusions", newExclusions);
              }
            }}
          />
        )}
        {step === 5 && (
          <Step5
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

        {step < 5 ? (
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
  value, onChangeText, placeholder, keyboardType, secureTextEntry, icon, colors, onPressIcon, selectTextOnFocus, autoComplete,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  keyboardType?: "default" | "email-address" | "numeric" | "decimal-pad";
  secureTextEntry?: boolean;
  icon?: keyof typeof Feather.glyphMap;
  colors: ReturnType<typeof useColors>;
  onPressIcon?: () => void;
  selectTextOnFocus?: boolean;
  autoComplete?: string;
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
        selectTextOnFocus={selectTextOnFocus}
        autoComplete={autoComplete as never}
        autoCorrect={false}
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
            <InputBox value={form.height_cm} onChangeText={(v) => update("height_cm", v)} placeholder="170" keyboardType="numeric" icon="trending-up" colors={colors} selectTextOnFocus autoComplete="off" />
          </Field>
        </View>
        <View style={{ width: 12 }} />
        <View style={{ flex: 1 }}>
          <Field label="Weight (kg)">
            <InputBox value={form.weight_kg} onChangeText={(v) => update("weight_kg", v)} placeholder="70" keyboardType="numeric" icon="droplet" colors={colors} selectTextOnFocus autoComplete="off" />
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
  colors,
  form,
  onLevelChange,
  onExclusionToggle,
  onCategoryToggle,
}: {
  colors: ReturnType<typeof useColors>;
  form: FormData;
  onLevelChange: (key: keyof Pick<FormData, "calories_level" | "protein_level" | "potassium_level" | "phosphorus_level" | "sodium_level" | "fluid_level">, level: NutrientLevel) => void;
  onExclusionToggle: (item: string) => void;
  onCategoryToggle: (items: string[]) => void;
}) {
  const LEVELS: NutrientLevel[] = ["low", "standard", "high"];
  const levelLabels: Record<NutrientLevel, string> = { low: "Low", standard: "Standard", high: "High" };

  return (
    <View>
      <Text style={[styles.stepTitle, { color: colors.foreground }]}>Dietary Goals & Restrictions</Text>
      <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>Personalize your nutrient targets and food exclusions</Text>

      <View style={[styles.stageBanner, { backgroundColor: colors.secondary, borderColor: colors.primary }]}>
        <Feather name="info" size={14} color={colors.primary} />
        <Text style={[styles.stageBannerText, { color: colors.primary }]}>
          Pre-filled for CKD Stage {form.ckd_stage} — adjust any target to fit your needs
        </Text>
      </View>

      <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Nutrient Goals</Text>
      <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>Adjust each nutrient target to match your needs. Standard follows NKF/KDOQI guidelines.</Text>

      {NUTRIENT_CONFIGS.map((nutrient) => {
        const currentLevel = form[nutrient.key] as NutrientLevel;
        return (
          <View key={nutrient.key} style={[styles.nutrientCard, { borderColor: colors.border, backgroundColor: colors.background }]}>
            <View style={styles.nutrientHeader}>
              <View style={[styles.nutrientIconWrap, { backgroundColor: colors.secondary }]}>
                <Feather name={nutrient.icon} size={14} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.nutrientLabel, { color: colors.foreground }]}>{nutrient.label}</Text>
                <Text style={[styles.nutrientHint, { color: colors.mutedForeground }]}>{nutrient.hint}</Text>
              </View>
              <Text style={[styles.nutrientValue, { color: colors.primary }]}>
                {nutrient.levels[currentLevel]} <Text style={{ fontSize: 10 }}>{nutrient.unit}</Text>
              </Text>
            </View>
            <View style={styles.levelBtns}>
              {LEVELS.map((level) => (
                <TouchableOpacity
                  key={level}
                  style={[
                    styles.levelBtn,
                    {
                      borderColor: currentLevel === level ? colors.primary : colors.border,
                      backgroundColor: currentLevel === level ? colors.primary : colors.background,
                    },
                  ]}
                  onPress={() => onLevelChange(nutrient.key, level)}
                >
                  <Text style={[styles.levelBtnText, { color: currentLevel === level ? "#ffffff" : colors.mutedForeground }]}>
                    {levelLabels[level]}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        );
      })}

      <View style={styles.exclusionHeader}>
        <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Food Exclusions</Text>
        {form.food_exclusions.length > 0 && (
          <View style={[styles.exclusionBadge, { backgroundColor: colors.primary }]}>
            <Text style={styles.exclusionBadgeText}>{form.food_exclusions.length} selected</Text>
          </View>
        )}
      </View>
      <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>
        Select foods you can't eat due to allergies, intolerances, or dietary restrictions. Tap a category to select all.
      </Text>

      {EXCLUSION_CATEGORIES.map(({ category, items }) => {
        const allSelected = items.every((item) => form.food_exclusions.includes(item));
        const someSelected = items.some((item) => form.food_exclusions.includes(item));
        return (
          <View key={category} style={styles.exclusionGroup}>
            <TouchableOpacity
              style={styles.categoryRow}
              onPress={() => onCategoryToggle(items)}
            >
              <Text style={[styles.categoryLabel, { color: colors.foreground }]}>{category}</Text>
              <View style={[
                styles.categoryToggle,
                {
                  borderColor: allSelected ? colors.primary : someSelected ? colors.primary : colors.border,
                  backgroundColor: allSelected ? colors.primary : "transparent",
                },
              ]}>
                {(allSelected || someSelected) && (
                  <Feather name={allSelected ? "check" : "minus"} size={10} color={allSelected ? "#ffffff" : colors.primary} />
                )}
              </View>
            </TouchableOpacity>
            <View style={styles.chipGrid}>
              {items.map((item) => {
                const selected = form.food_exclusions.includes(item);
                return (
                  <TouchableOpacity
                    key={item}
                    style={[styles.chip, {
                      borderColor: selected ? colors.primary : colors.border,
                      backgroundColor: selected ? colors.primary : colors.background,
                    }]}
                    onPress={() => onExclusionToggle(item)}
                  >
                    <Text style={[styles.chipText, { color: selected ? "#ffffff" : colors.mutedForeground }]}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Step5({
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
  progressDot: { width: 20, height: 4, borderRadius: 2 },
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
  sectionLabel: { fontSize: 15, fontFamily: "Rubik_600SemiBold", marginBottom: 6 },
  sectionHint: { fontSize: 12, fontFamily: "Rubik_400Regular", lineHeight: 18, marginBottom: 14 },
  chipGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, borderWidth: 1.5 },
  chipText: { fontSize: 12, fontFamily: "Rubik_500Medium" },
  severityContainer: { borderWidth: 1, borderRadius: 12, padding: 16, marginBottom: 8 },
  severityRow: { marginBottom: 12 },
  comorbiditName: { fontSize: 13, fontFamily: "Rubik_500Medium", marginBottom: 6 },
  severityBtns: { flexDirection: "row", gap: 6 },
  severityBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1.5 },
  severityBtnText: { fontSize: 12, fontFamily: "Rubik_500Medium" },
  ageBadge: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, alignSelf: "flex-start" },
  ageText: { fontSize: 13, fontFamily: "Rubik_500Medium" },
  nutrientCard: { borderWidth: 1.5, borderRadius: 14, padding: 14, marginBottom: 10 },
  nutrientHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 },
  nutrientIconWrap: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  nutrientLabel: { fontSize: 14, fontFamily: "Rubik_600SemiBold" },
  nutrientHint: { fontSize: 11, fontFamily: "Rubik_400Regular", marginTop: 1 },
  nutrientValue: { fontSize: 13, fontFamily: "Rubik_700Bold", textAlign: "right" },
  levelBtns: { flexDirection: "row", gap: 6 },
  levelBtn: { flex: 1, height: 34, borderRadius: 8, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  levelBtnText: { fontSize: 12, fontFamily: "Rubik_600SemiBold" },
  exclusionHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6 },
  exclusionBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  exclusionBadgeText: { fontSize: 11, fontFamily: "Rubik_600SemiBold", color: "#ffffff" },
  exclusionGroup: { marginBottom: 16 },
  stageBanner: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 16 },
  stageBannerText: { flex: 1, fontSize: 13, fontFamily: "Rubik_500Medium", lineHeight: 18 },
  categoryRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  categoryLabel: { fontSize: 13, fontFamily: "Rubik_600SemiBold" },
  categoryToggle: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
});
