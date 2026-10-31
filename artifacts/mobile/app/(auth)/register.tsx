import React, { useState } from "react";
import { ApiError } from "@/lib/apiError";
import { validateAccountDetails } from "@/lib/registrationValidation";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Platform,
  Modal,
  Pressable,
  FlatList,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useColors } from "@/hooks/useColors";
import { useAuth, type RegisterData } from "@/contexts/AuthContext";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";

const CKD_STAGES = [1, 2, 3, 4, 5] as const;
const DIALYSIS_TYPES = [
  { value: "none" as const, label: "I do not get dialysis" },
  { value: "hemodialysis" as const, label: "Hemodialysis" },
  { value: "home" as const, label: "Home Hemodialysis" },
  { value: "peritoneal" as const, label: "Peritoneal dialysis" },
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
     hint: "Ask your care team how much protein is right for you",
     levels: { low: "0.6", standard: "Set for your kidney care plan", high: "1.2" },
  },
  {
    key: "potassium_level",
    label: "Potassium",
     unit: "mg/day",
    icon: "droplet",
     hint: "Your blood test helps guide your limit",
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
     unit: "mL/day",
    icon: "coffee",
     hint: "Only limit drinks if your care team tells you to",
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

// Goals are calculated in kilograms; people enter pounds.
const KG_PER_LB = 0.45359237;
const MAX_AGE = 100;
const AGE_OPTIONS = Array.from({ length: MAX_AGE }, (_, i) => i + 1);

function ageLabel(age: number): string {
  return age === MAX_AGE ? `${MAX_AGE} or older` : String(age);
}

interface Comorbidity {
  comorbidity_name: string;
  severity: "mild" | "moderate" | "severe";
}

interface FormData {
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
  age: number;
  gender: "male" | "female" | "other";
  weight_lb: string;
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
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState<FormData>({
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
    age: 0,
    gender: "male",
    weight_lb: "",
     ckd_stage: 0,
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
    setFormError(null);
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function showError(title: string, message: string) {
    setFormError(message);
    if (!isWeb) Alert.alert(title, message);
  }

  function validateStep1(): string | null {
    return validateAccountDetails(form);
  }

  function validateStep2(): string | null {
    if (!form.age) return "Choose your age from the list.";
    if (!form.weight_lb || !Number.isFinite(Number(form.weight_lb)) || Number(form.weight_lb) <= 0) return "Enter a valid weight in pounds";
    return null;
  }

  function validateStep5(): string | null {
    if (form.top_cuisines.length < 1) return "Please select at least 1 cuisine preference";
    if (form.top_cuisines.length > 3) return "Please select up to 3 cuisines";
    return null;
  }

  function handleNext() {
    setFormError(null);
    if (step === 1) {
      const err = validateStep1();
      if (err) { showError("Invalid Input", err); return; }
      setStep(2);
    } else if (step === 2) {
      const err = validateStep2();
      if (err) { showError("Invalid Input", err); return; }
      setStep(3);
     } else if (step === 3) {
       if (!form.ckd_stage) { showError("Choose your kidney disease stage", "Choose your kidney disease stage. Find it in your doctor's notes, or ask your care team if you are not sure."); return; }
      setStep(4);
    } else if (step === 4) {
      setStep(5);
    }
  }

  async function handleSubmit() {
    if (isLoading) return;
    setFormError(null);
    const err = validateStep5();
    if (err) { showError("Invalid Input", err); return; }
    setIsLoading(true);
    try {
      const data: RegisterData = {
        username: form.username.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        age: form.age,
        gender: form.gender,
        weight_kg: Number(form.weight_lb) * KG_PER_LB,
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
      if (!isWeb) await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.replace("/(tabs)" as never);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 400) {
        const fieldSteps: Record<string, Step> = {
          username: 1, email: 1, password: 1,
          age: 2, gender: 2, weight_kg: 2,
          ckd_stage: 3, dialysis_type: 3,
          calories_level: 4, protein_level: 4, potassium_level: 4,
          phosphorus_level: 4, sodium_level: 4, fluid_level: 4, food_exclusions: 4,
          top_cuisines: 5, comorbidity_name: 5, severity: 5,
        };
        const invalidStep = err.validationFields.map((field) => fieldSteps[field]).find(Boolean);
        if (invalidStep) setStep(invalidStep);
      }
      if (!isWeb) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      const msg = err instanceof Error ? err.message : "Registration failed";
       showError("Could not create account", msg);
    } finally {
      setIsLoading(false);
    }
  }

  const TOTAL_STEPS = 5;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAwareScrollViewCompat
        contentContainerStyle={[styles.scroll, { paddingTop: topPad + 16, paddingBottom: isWeb ? 34 : insets.bottom + 20 }]}
        bottomOffset={20}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topRow}>
          {step > 1 ? (
             <TouchableOpacity onPress={() => { setFormError(null); setStep((s) => (s - 1) as Step); }} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go to previous step">
              <Feather name="arrow-left" size={22} color={colors.foreground} />
            </TouchableOpacity>
          ) : (
             <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Close registration">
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
         <Text style={[styles.progressText, { color: colors.mutedForeground }]}>Step {step} of {TOTAL_STEPS}</Text>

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
            onCuisineToggle={(cuisine) => {
              if (form.top_cuisines.includes(cuisine)) {
                update("top_cuisines", form.top_cuisines.filter((c) => c !== cuisine));
              } else if (form.top_cuisines.length < 3) {
                update("top_cuisines", [...form.top_cuisines, cuisine]);
              }
            }}
          />
        )}

        {formError ? (
          <Text testID="register-error" accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.formError, { color: colors.destructive }]}>
            {formError}
          </Text>
        ) : null}

        {step < 5 ? (
          <TouchableOpacity
            style={[styles.nextBtn, { backgroundColor: colors.primary }]}
            onPress={handleNext}
             accessibilityRole="button"
             accessibilityLabel={`Continue to step ${step + 1}`}
          >
            <Text style={styles.nextBtnText}>Continue</Text>
            <Feather name="arrow-right" size={18} color="#ffffff" />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.nextBtn, { backgroundColor: colors.primary, opacity: isLoading ? 0.7 : 1 }]}
            onPress={handleSubmit}
            disabled={isLoading}
             accessibilityRole="button"
             accessibilityLabel="Create account"
             accessibilityState={{ disabled: isLoading, busy: isLoading }}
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
             <TouchableOpacity onPress={() => router.push("/(auth)/login")} style={styles.loginLinkButton} accessibilityRole="button" accessibilityLabel="Sign in to an existing account">
              <Text style={[styles.loginLink, { color: colors.primary }]}> Sign In</Text>
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAwareScrollViewCompat>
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
   value, onChangeText, placeholder, keyboardType, secureTextEntry, icon, colors, onPressIcon, selectTextOnFocus, autoComplete, label,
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
   label: string;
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
         accessibilityLabel={label}
         allowFontScaling
      />
      {onPressIcon && (
         <TouchableOpacity onPress={onPressIcon} style={fStyles.iconButton} accessibilityRole="button" accessibilityLabel={secureTextEntry ? "Show password" : "Hide password"}>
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
       <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>First, add the details you will use to sign in.</Text>
      <Field label="Your Name">
         <InputBox label="Your name" value={form.username} onChangeText={(v) => update("username", v)} placeholder="Your name" icon="user" colors={colors} />
      </Field>
      <Field label="Email Address">
         <InputBox label="Email address" value={form.email} onChangeText={(v) => update("email", v)} placeholder="you@example.com" keyboardType="email-address" icon="mail" colors={colors} />
      </Field>
      <Field label="Password">
         <InputBox label="Password" value={form.password} onChangeText={(v) => update("password", v)} placeholder="At least 8 characters" secureTextEntry={!showPwd} icon="lock" colors={colors} onPressIcon={() => setShowPwd(!showPwd)} />
      </Field>
      <Field label="Confirm Password">
         <InputBox label="Type password again" value={form.confirmPassword} onChangeText={(v) => update("confirmPassword", v)} placeholder="Type password again" secureTextEntry={!showPwd} icon="lock" colors={colors} />
      </Field>
    </View>
  );
}

function AgeDropdown({ colors, value, onChange }: { colors: ReturnType<typeof useColors>; value: number; onChange: (age: number) => void }) {
  const [open, setOpen] = useState(false);
  const rowHeight = 56;

  return (
    <>
      <TouchableOpacity
        style={[fStyles.inputWrap, { borderColor: colors.border, backgroundColor: colors.background }]}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={value ? `Age: ${ageLabel(value)}. Change age` : "Choose your age"}
      >
        <Feather name="user" size={15} color={colors.mutedForeground} style={{ marginRight: 8 }} />
        <Text style={[fStyles.input, styles.dropdownText, { color: value ? colors.foreground : colors.mutedForeground }]}>
          {value ? ageLabel(value) : "Choose your age"}
        </Text>
        <Feather name="chevron-down" size={20} color={colors.mutedForeground} />
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setOpen(false)} accessibilityLabel="Close age list">
          <Pressable style={[styles.modalSheet, { backgroundColor: colors.background, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.sectionLabel, { color: colors.foreground, marginBottom: 0 }]}>Your age</Text>
              <TouchableOpacity onPress={() => setOpen(false)} style={fStyles.iconButton} accessibilityRole="button" accessibilityLabel="Close age list">
                <Feather name="x" size={22} color={colors.foreground} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={AGE_OPTIONS}
              keyExtractor={(age) => String(age)}
              getItemLayout={(_, index) => ({ length: rowHeight, offset: rowHeight * index, index })}
              initialScrollIndex={value ? value - 1 : 0}
              renderItem={({ item: age }) => (
                <TouchableOpacity
                  style={[styles.ageRow, { height: rowHeight, backgroundColor: age === value ? colors.secondary : "transparent" }]}
                  onPress={() => { onChange(age); setOpen(false); }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: age === value }}
                  accessibilityLabel={ageLabel(age)}
                >
                  <Text style={[styles.choiceBtnText, { color: age === value ? colors.primary : colors.foreground }]}>{ageLabel(age)}</Text>
                  {age === value && <Feather name="check" size={20} color={colors.primary} />}
                </TouchableOpacity>
              )}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

function Step2({ colors, form, update }: { colors: ReturnType<typeof useColors>; form: FormData; update: (k: keyof FormData, v: number | string) => void }) {
  return (
    <View>
      <Text style={[styles.stepTitle, { color: colors.foreground }]}>About you</Text>
       <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>We use this information to help show food goals. Your care team should check your goals.</Text>
      <Field label="Age">
        <AgeDropdown colors={colors} value={form.age} onChange={(age) => update("age", age)} />
      </Field>
      <Field label="Gender">
        <View style={styles.choiceRow}>
          {GENDERS.map((g) => (
            <TouchableOpacity
              key={g.value}
              style={[styles.choiceBtn, { borderColor: form.gender === g.value ? colors.primary : colors.border, backgroundColor: form.gender === g.value ? colors.secondary : colors.background }]}
               onPress={() => update("gender", g.value)}
               accessibilityRole="radio"
               accessibilityState={{ checked: form.gender === g.value }}
               accessibilityLabel={g.label}
            >
              <Text style={[styles.choiceBtnText, { color: form.gender === g.value ? colors.primary : colors.mutedForeground }]}>{g.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </Field>
      <Field label="Weight in pounds">
        <InputBox label="Weight in pounds" value={form.weight_lb} onChangeText={(v) => update("weight_lb", v)} placeholder="155" keyboardType="decimal-pad" icon="droplet" colors={colors} selectTextOnFocus autoComplete="off" />
      </Field>
    </View>
  );
}

function Step3({ colors, form, update }: { colors: ReturnType<typeof useColors>; form: FormData; update: (k: keyof FormData, v: number | string) => void }) {
  return (
    <View>
       <Text style={[styles.stepTitle, { color: colors.foreground }]}>Kidney care</Text>
       <Field label="CKD stage:">
        <View style={styles.stageRow}>
          {CKD_STAGES.map((s) => (
            <TouchableOpacity
              key={s}
              style={[styles.stageBtn, { borderColor: form.ckd_stage === s ? colors.primary : colors.border, backgroundColor: form.ckd_stage === s ? colors.primary : colors.background }]}
              onPress={() => update("ckd_stage", s)}
               accessibilityRole="radio"
               accessibilityState={{ checked: form.ckd_stage === s }}
               accessibilityLabel={`Kidney disease stage ${s}`}
            >
              <Text style={[styles.stageBtnText, { color: form.ckd_stage === s ? "#ffffff" : colors.mutedForeground }]}>{s}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={[styles.stageHint, { color: colors.mutedForeground }]}>
          {form.ckd_stage ? "Confirm your goals with your care team." : "Not sure? Ask your care team."}
        </Text>
      </Field>
       <Field label="Do you get dialysis?">
        <View style={styles.choiceCol}>
          {DIALYSIS_TYPES.map((d) => (
            <TouchableOpacity
              key={d.value}
              style={[styles.dialysisBtn, { borderColor: form.dialysis_type === d.value ? colors.primary : colors.border, backgroundColor: form.dialysis_type === d.value ? colors.secondary : colors.background }]}
              onPress={() => update("dialysis_type", d.value)}
               accessibilityRole="radio"
               accessibilityState={{ checked: form.dialysis_type === d.value }}
               accessibilityLabel={d.label}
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
  const levelLabels: Record<NutrientLevel, string> = { low: "Low", standard: "Normal", high: "High" };

  return (
    <View>
       <Text style={[styles.stepTitle, { color: colors.foreground }]}>Food and drink goals</Text>
       <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>Set these starting goals with your kidney care team.</Text>

      <View style={[styles.stageBanner, { backgroundColor: colors.secondary, borderColor: colors.primary }]}>
        <Feather name="info" size={14} color={colors.primary} />
        <Text style={[styles.stageBannerText, { color: colors.primary }]}>
          CKD stage: {form.ckd_stage}
        </Text>
      </View>

       <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Daily goals</Text>
       <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>Choose low, normal, or high with your care team.</Text>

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
                 {nutrient.levels[currentLevel]} <Text style={{ fontSize: 16 }}>{nutrient.unit}</Text>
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
                   accessibilityRole="radio"
                   accessibilityState={{ checked: currentLevel === level }}
                   accessibilityLabel={`${nutrient.label}, ${level === "standard" ? "normal" : level}, ${nutrient.levels[level]} ${nutrient.unit}`}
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
       <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Foods to leave out</Text>
        {form.food_exclusions.length > 0 && (
          <View style={[styles.exclusionBadge, { backgroundColor: colors.primary }]}>
            <Text style={styles.exclusionBadgeText}>{form.food_exclusions.length} selected</Text>
          </View>
        )}
      </View>
      <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>
         Choose foods you cannot eat. Tap a group to choose all foods in that group.
      </Text>

      {EXCLUSION_CATEGORIES.map(({ category, items }) => {
        const allSelected = items.every((item) => form.food_exclusions.includes(item));
        const someSelected = items.some((item) => form.food_exclusions.includes(item));
        return (
          <View key={category} style={styles.exclusionGroup}>
            <TouchableOpacity
              style={styles.categoryRow}
              onPress={() => onCategoryToggle(items)}
               accessibilityRole="checkbox"
               accessibilityState={{ checked: allSelected }}
               accessibilityLabel={`${category} group, ${allSelected ? "all selected" : someSelected ? "some selected" : "none selected"}`}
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
                   accessibilityRole="checkbox"
                   accessibilityState={{ checked: selected }}
                   accessibilityLabel={item}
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
  colors, form, onComorbidityToggle, onCuisineToggle,
}: {
  colors: ReturnType<typeof useColors>;
  form: FormData;
  onComorbidityToggle: (name: string) => void;
  onCuisineToggle: (cuisine: string) => void;
}) {
  return (
    <View>
       <Text style={[styles.stepTitle, { color: colors.foreground }]}>Your health and favorite foods</Text>
       <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>This helps us suggest foods you may like. Check food advice with your care team.</Text>

      <Text style={[styles.sectionLabel, { color: colors.foreground }]}>Other health conditions (optional)</Text>
      <View style={styles.chipGrid}>
        {COMORBIDITY_OPTIONS.map((name) => {
          const selected = form.comorbidities.find((c) => c.comorbidity_name === name);
          return (
            <TouchableOpacity
              key={name}
              style={[styles.chip, { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.secondary : colors.background }]}
              onPress={() => onComorbidityToggle(name)}
               accessibilityRole="checkbox"
               accessibilityState={{ checked: !!selected }}
               accessibilityLabel={name === "Hypertension" ? "High blood pressure" : name}
            >
               <Text style={[styles.chipText, { color: selected ? colors.primary : colors.mutedForeground }]}>{name === "Hypertension" ? "High blood pressure" : name}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={[styles.sectionLabel, { color: colors.foreground, marginTop: 20 }]}>
        Favorite kinds of food <Text style={{ color: colors.primary }}>({form.top_cuisines.length} of 3)</Text>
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
               accessibilityRole="checkbox"
               accessibilityState={{ checked: selected, disabled: isMaxed }}
               accessibilityLabel={`${cuisine} food`}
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
   label: { fontSize: 17, fontFamily: "Rubik_500Medium", marginBottom: 8 },
   inputWrap: { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 12, minHeight: 56 },
   input: { flex: 1, fontSize: 17, minHeight: 54, fontFamily: "Rubik_400Regular" },
   iconButton: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
});

const styles = StyleSheet.create({
  container: { flex: 1 },
  formError: { fontFamily: "Rubik_400Regular", fontSize: 16, lineHeight: 24, marginTop: 8, marginBottom: 16 },
   scroll: { flexGrow: 1, paddingHorizontal: 20 },
   topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
   backBtn: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
   progressText: { fontSize: 17, fontFamily: "Rubik_500Medium", marginBottom: 20 },
  progressWrap: { flexDirection: "row", gap: 6 },
  progressDot: { width: 20, height: 4, borderRadius: 2 },
   stepTitle: { fontSize: 26, fontFamily: "Rubik_700Bold", marginBottom: 8 },
   stepSubtitle: { fontSize: 17, fontFamily: "Rubik_400Regular", lineHeight: 25, marginBottom: 24 },
  nextBtn: {
     minHeight: 56, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 8, marginBottom: 16,
    shadowColor: "#0891b2", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4,
  },
   nextBtnText: { fontSize: 18, fontFamily: "Rubik_600SemiBold", color: "#ffffff" },
   loginRow: { justifyContent: "center", alignItems: "center" },
   loginText: { fontSize: 17, fontFamily: "Rubik_400Regular" },
   loginLinkButton: { minHeight: 52, justifyContent: "center" },
   loginLink: { fontSize: 18, fontFamily: "Rubik_600SemiBold" },
   choiceRow: { gap: 8 },
   choiceBtn: { minHeight: 50, borderRadius: 10, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
   choiceBtnText: { fontSize: 17, fontFamily: "Rubik_500Medium" },
  stageRow: { flexDirection: "row", gap: 8, marginBottom: 10 },
   stageBtn: { flex: 1, minHeight: 52, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
   stageBtnText: { fontSize: 18, fontFamily: "Rubik_700Bold" },
   stageHint: { fontSize: 17, fontFamily: "Rubik_400Regular", lineHeight: 25, marginBottom: 16 },
  choiceCol: { gap: 8 },
  dialysisBtn: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 12, borderWidth: 1.5 },
   dialysisBtnText: { fontSize: 17, fontFamily: "Rubik_500Medium" },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
   sectionLabel: { fontSize: 20, fontFamily: "Rubik_600SemiBold", marginBottom: 8 },
   sectionHint: { fontSize: 17, fontFamily: "Rubik_400Regular", lineHeight: 25, marginBottom: 14 },
  chipGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
   chip: { paddingHorizontal: 16, minHeight: 50, justifyContent: "center", borderRadius: 20, borderWidth: 1.5 },
   chipText: { fontSize: 17, fontFamily: "Rubik_500Medium" },
  dropdownText: { minHeight: 0, lineHeight: 24 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", alignItems: "center", justifyContent: "center", padding: 20 },
  modalSheet: { width: "100%", maxWidth: 420, maxHeight: "80%", borderRadius: 16, borderWidth: 1.5, paddingHorizontal: 12, paddingBottom: 12 },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 8 },
  ageRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, borderRadius: 10 },
  nutrientCard: { borderWidth: 1.5, borderRadius: 14, padding: 14, marginBottom: 10 },
   nutrientHeader: { gap: 8, marginBottom: 12 },
  nutrientIconWrap: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
   nutrientLabel: { fontSize: 18, fontFamily: "Rubik_600SemiBold" },
   nutrientHint: { fontSize: 16, lineHeight: 23, fontFamily: "Rubik_400Regular", marginTop: 4 },
   nutrientValue: { fontSize: 17, fontFamily: "Rubik_700Bold" },
  levelBtns: { flexDirection: "row", gap: 6 },
   levelBtn: { flex: 1, minHeight: 52, borderRadius: 8, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
   levelBtnText: { fontSize: 17, fontFamily: "Rubik_600SemiBold" },
  exclusionHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6 },
  exclusionBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
   exclusionBadgeText: { fontSize: 16, fontFamily: "Rubik_600SemiBold", color: "#ffffff" },
  exclusionGroup: { marginBottom: 16 },
  stageBanner: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 16 },
   stageBannerText: { flex: 1, fontSize: 17, fontFamily: "Rubik_500Medium", lineHeight: 25 },
   categoryRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8, minHeight: 52 },
   categoryLabel: { fontSize: 17, fontFamily: "Rubik_600SemiBold" },
  categoryToggle: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
});
