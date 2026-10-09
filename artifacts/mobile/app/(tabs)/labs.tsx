import React, { useState, useCallback, useRef } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Modal,
  TextInput,
  ActivityIndicator,
  Platform,
  Dimensions,
  Animated as RNAnimated,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useUpdateThresholds, type UpdateThresholdsRequest } from "@workspace/api-client-react";
import { useColors } from "@/hooks/useColors";
import { apiFetch, apiFetchMultipart } from "@/lib/apiClient";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import Svg, { Polyline, Line, Circle, Text as SvgText } from "react-native-svg";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

const LAB_DISPLAY_NAMES: Record<string, string> = {
  potassium: "Potassium",
  sodium: "Sodium",
  creatinine: "Creatinine",
  phosphorus: "Phosphorus",
  albumin: "Albumin",
  hemoglobin: "Hemoglobin",
  bun: "Blood urea nitrogen",
  calcium: "Calcium",
  gfr: "Estimated kidney filtering rate",
};

const LAB_EXPLANATIONS: Record<string, string> = {
  potassium: "A mineral in your blood that helps your heart and muscles work.",
  sodium: "A mineral that can affect blood pressure and fluid in your body.",
  creatinine: "A waste product used to help check how your kidneys work.",
  phosphorus: "A mineral in food and blood that can affect bones.",
  albumin: "A protein in your blood.",
  hemoglobin: "The part of your blood that carries oxygen.",
  bun: "A measure of waste from protein in your blood.",
  calcium: "A mineral that helps keep bones strong.",
  gfr: "An estimate of how well your kidneys filter your blood.",
};

const LAB_UNITS: Record<string, string> = {
  potassium: "mmol/L",
  sodium: "mmol/L",
  creatinine: "mg/dL",
  phosphorus: "mg/dL",
  albumin: "g/dL",
  hemoglobin: "g/dL",
  bun: "mg/dL",
  calcium: "mg/dL",
  gfr: "mL/min/1.73m²",
};

const readableUnit = (unit?: string | null) => ({
  "mmol/L": "millimoles per liter",
  "mg/dL": "milligrams per deciliter",
  "g/dL": "grams per deciliter",
  "mL/min": "milliliters per minute",
  "mL/min/1.73m²": "milliliters per minute per 1.73 square meters",
  mg: "milligrams",
  g: "grams",
  ml: "milliliters",
}[unit ?? ""] ?? unit ?? "");

const LAB_COLORS: Record<string, string> = {
  potassium: "#8b5cf6",
  sodium: "#f59e0b",
  creatinine: "#ef4444",
  phosphorus: "#ec4899",
  albumin: "#10b981",
  hemoglobin: "#3b82f6",
  bun: "#f97316",
  calcium: "#06b6d4",
  gfr: "#6366f1",
};

const ALERT_COLORS = {
  normal: "#10b981",
  warning: "#f59e0b",
  critical: "#ef4444",
};

const ALERT_LABELS = {
  normal: "In range",
  warning: "Near range limit",
  critical: "Outside range",
};

const MANUAL_LAB_TYPES = ["potassium", "sodium", "creatinine", "phosphorus", "albumin", "hemoglobin", "bun", "calcium", "gfr"];

interface DataPoint { date: string; value: number; lab_report_id: string }
interface LabTrend {
  lab_type: string;
  current_value: number;
  unit: string | null;
  reference_range: string | null;
  trend: "increasing" | "decreasing" | "stable";
  alert_level: "normal" | "warning" | "critical";
  data_points: DataPoint[];
  ref_min?: number;
  ref_max?: number;
}

interface ThresholdSuggestion {
  nutrient: string;
  current_max: number | null;
  suggested_max: number;
  reason: string;
}

interface UploadResponse {
  ocr_status: "success" | "low_confidence" | "failed" | "manual";
  lab_date?: string;
  analyses?: Array<{ lab_type: string; value: number; unit?: string; trend: string; alert_level: string }>;
  threshold_suggestions?: ThresholdSuggestion[];
  message: string;
  threshold_suggestion?: ThresholdSuggestion;
}

function SparkLine({
  dataPoints,
  color,
  refMin,
  refMax,
}: {
  dataPoints: DataPoint[];
  color: string;
  refMin?: number;
  refMax?: number;
}) {
  const W = Math.min(SCREEN_WIDTH - 80, 360);
  const H = 90;
  const PAD = { l: 36, r: 12, t: 12, b: 24 };

  if (dataPoints.length === 0) return null;

  const values = dataPoints.map((d) => d.value);
  const allValues = refMin != null && refMax != null ? [...values, refMin, refMax] : values;
  const minV = Math.min(...allValues) * 0.9;
  const maxV = Math.max(...allValues) * 1.1;
  const range = maxV - minV || 1;

  const toX = (i: number) =>
    dataPoints.length === 1
      ? PAD.l + (W - PAD.l - PAD.r) / 2
      : PAD.l + (i / (dataPoints.length - 1)) * (W - PAD.l - PAD.r);
  const toY = (v: number) => PAD.t + ((maxV - v) / range) * (H - PAD.t - PAD.b);

  const points = dataPoints.map((d, i) => `${toX(i)},${toY(d.value)}`).join(" ");
  const refMinY = refMin != null ? toY(refMin) : null;
  const refMaxY = refMax != null ? toY(refMax) : null;

  const yLabels = [minV, (minV + maxV) / 2, maxV].map((v) => ({
    val: Math.round(v * 10) / 10,
    y: toY(v),
  }));

  return (
    <Svg width={W} height={H}>
      {refMinY != null && (
        <Line x1={PAD.l} y1={refMinY} x2={W - PAD.r} y2={refMinY} stroke="#10b981" strokeWidth={1} strokeDasharray="4,3" opacity={0.7} />
      )}
      {refMaxY != null && (
        <Line x1={PAD.l} y1={refMaxY} x2={W - PAD.r} y2={refMaxY} stroke="#f59e0b" strokeWidth={1} strokeDasharray="4,3" opacity={0.7} />
      )}
      <Polyline points={points} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
      {dataPoints.map((d, i) => (
        <Circle key={i} cx={toX(i)} cy={toY(d.value)} r={3.5} fill={color} />
      ))}
      {yLabels.map((l, i) => (
        <SvgText key={i} x={PAD.l - 2} y={l.y + 4} fontSize={9} fill="#94a3b8" textAnchor="end">
          {l.val}
        </SvgText>
      ))}
    </Svg>
  );
}

function LabAccordion({
  trend,
  colors,
  onDelete,
}: {
  trend: LabTrend;
  colors: ReturnType<typeof useColors>;
  onDelete: (labReportId: string, labType: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [interpretation, setInterpretation] = useState<string | null>(null);
  const [loadingInterp, setLoadingInterp] = useState(false);
  const rotAnim = useRef(new RNAnimated.Value(0)).current;

  const displayName = LAB_DISPLAY_NAMES[trend.lab_type] ?? trend.lab_type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const labColor = LAB_COLORS[trend.lab_type] ?? "#64748b";
  const alertColor = ALERT_COLORS[trend.alert_level];

  const trendIconName: keyof typeof Feather.glyphMap =
    trend.trend === "increasing" ? "trending-up" : trend.trend === "decreasing" ? "trending-down" : "minus";

  const toggle = useCallback(async () => {
    const next = !expanded;
    setExpanded(next);
    RNAnimated.timing(rotAnim, { toValue: next ? 1 : 0, duration: 200, useNativeDriver: true }).start();
    if (next && interpretation === null && !loadingInterp) {
      setLoadingInterp(true);
      try {
        const data = await apiFetch<{ interpretation: string }>(`/api/labs/interpretation?lab_type=${trend.lab_type}`);
        setInterpretation(data.interpretation);
      } catch {
        setInterpretation(`Your ${displayName} is ${trend.current_value} ${trend.unit ?? ""}. ${trend.alert_level !== "normal" ? "Please discuss with your care team." : ""}`);
      } finally {
        setLoadingInterp(false);
      }
    }
  }, [expanded, interpretation, loadingInterp, trend, displayName, rotAnim]);

  const chevronRotate = rotAnim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] });

  return (
    <View style={[labStyles.accordion, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <TouchableOpacity onPress={toggle} style={labStyles.accordionHeader} activeOpacity={0.8} accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={`${displayName}, ${trend.current_value} ${readableUnit(trend.unit)}, ${ALERT_LABELS[trend.alert_level]}. ${expanded ? "Hide" : "Show"} details`} testID={`lab-${trend.lab_type}`}>
        <View style={[labStyles.labDot, { backgroundColor: labColor + "22" }]}>
          <View style={[labStyles.labDotInner, { backgroundColor: labColor }]} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[labStyles.labName, { color: colors.foreground }]}>{displayName}</Text>
          <View style={labStyles.metaRow}>
            <Text style={[labStyles.labValue, { color: labColor }]}>
              {trend.current_value}{" "}
              <Text style={{ color: colors.mutedForeground, fontSize: 16 }}>{readableUnit(trend.unit)}</Text>
            </Text>
            <View style={[labStyles.alertBadge, { backgroundColor: alertColor + "22" }]}>
              <View style={[labStyles.alertDot, { backgroundColor: alertColor }]} />
              <Text style={[labStyles.alertText, { color: alertColor }]}>{ALERT_LABELS[trend.alert_level]}</Text>
            </View>
            <Feather name={trendIconName} size={20} color={colors.mutedForeground} style={{ marginLeft: 4 }} />
          </View>
        </View>
        <RNAnimated.View style={{ transform: [{ rotate: chevronRotate }] }}>
          <Feather name="chevron-down" size={20} color={colors.mutedForeground} />
        </RNAnimated.View>
      </TouchableOpacity>

      {expanded && (
        <View style={labStyles.accordionBody}>
           {LAB_EXPLANATIONS[trend.lab_type] && <Text style={[labStyles.refRange, { color: colors.foreground }]}>{LAB_EXPLANATIONS[trend.lab_type]}</Text>}
          <Text style={[labStyles.refRange, { color: colors.mutedForeground }]}>This result is {trend.trend === "increasing" ? "going up" : trend.trend === "decreasing" ? "going down" : "staying about the same"}. A change is not always good or bad. Ask your care team what it means for you.</Text>
          {trend.data_points.length > 0 && (
            <SparkLine
              dataPoints={trend.data_points}
              color={labColor}
              refMin={trend.ref_min}
              refMax={trend.ref_max}
            />
          )}

          {trend.reference_range && (
            <Text style={[labStyles.refRange, { color: colors.mutedForeground }]}>
              Lab's reference range: {trend.reference_range}
            </Text>
          )}

          {loadingInterp ? (
            <Text style={[labStyles.interpText, { color: colors.foreground }]}>Loading more information…</Text>
          ) : interpretation ? (
            <View style={[labStyles.interpBox, { backgroundColor: colors.muted }]}>
               <Feather name="info" size={20} color={colors.primary} style={{ marginTop: 2 }} />
              <Text style={[labStyles.interpText, { color: colors.foreground }]}>{interpretation}</Text>
            </View>
          ) : null}

          <Text style={[labStyles.historyTitle, { color: colors.mutedForeground }]}>History</Text>
          {[...trend.data_points].reverse().map((dp, i) => (
            <View key={i} style={[labStyles.historyRow, { borderColor: colors.border }]}>
              <Text style={[labStyles.historyDate, { color: colors.mutedForeground }]}>{dp.date}</Text>
              <Text style={[labStyles.historyValue, { color: labColor }]}>
                 {dp.value} {readableUnit(trend.unit)}
              </Text>
              <TouchableOpacity
                onPress={() => onDelete(dp.lab_report_id, trend.lab_type)}
                 style={{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }}
                 accessibilityRole="button"
                 accessibilityLabel={`Delete ${displayName} result from ${dp.date}`}
              >
                 <Feather name="trash-2" size={22} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

type ManualLabEntry = { lab_type: string; value: string; unit: string; lab_date: string };
type ManualSaveResult = { savedTypes: string[]; failedTypes: string[] };

function ManualEntryModal({
  visible,
  colors,
  onClose,
  onSubmit,
  loading,
  prefillDate,
}: {
  visible: boolean;
  colors: ReturnType<typeof useColors>;
  onClose: () => void;
  onSubmit: (data: ManualLabEntry[]) => Promise<ManualSaveResult>;
  loading: boolean;
  prefillDate?: string;
}) {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const [values, setValues] = useState<Record<string, string>>({});
  const [labDate, setLabDate] = useState(prefillDate ?? todayStr);
  const [saveError, setSaveError] = useState<string | null>(null);

  React.useEffect(() => {
    if (!visible) return;
    setValues({});
    setLabDate(prefillDate ?? todayStr);
    setSaveError(null);
  }, [visible, prefillDate]);

  const filledTypes = MANUAL_LAB_TYPES.filter((type) => values[type]?.trim());
  const validValues = filledTypes.every((type) => {
    const value = Number(values[type].trim());
    return Number.isFinite(value) && value > 0;
  });
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(labDate) && !Number.isNaN(Date.parse(`${labDate}T00:00:00Z`))
    && new Date(`${labDate}T00:00:00Z`).toISOString().slice(0, 10) === labDate;

  const handleSubmit = async () => {
    if (!filledTypes.length || !validValues || !validDate || loading) return;
    setSaveError(null);
    const entries = filledTypes.map((type) => ({
      lab_type: type,
      value: values[type].trim(),
      unit: LAB_UNITS[type],
      lab_date: labDate,
    }));
    try {
      const { savedTypes, failedTypes } = await onSubmit(entries);
      if (failedTypes.length) {
        setValues((current) => {
          const next = { ...current };
          savedTypes.forEach((type) => delete next[type]);
          return next;
        });
        setSaveError(`Couldn’t save ${failedTypes.map((type) => LAB_DISPLAY_NAMES[type] ?? type).join(", ")}. Other results were saved. Please try again.`);
      } else {
        onClose();
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Couldn’t save lab results. Please try again.");
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={manualStyles.overlay}>
        <KeyboardAwareScrollViewCompat
          style={[manualStyles.sheet, { backgroundColor: colors.card }]}
          contentContainerStyle={manualStyles.sheetContent}
          bottomOffset={20}
          keyboardShouldPersistTaps="handled"
        >
          <View style={manualStyles.header}>
            <Text style={[manualStyles.title, { color: colors.foreground }]}>Enter Lab Results</Text>
             <TouchableOpacity onPress={onClose} disabled={loading} style={{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }} accessibilityRole="button" accessibilityLabel="Close lab entry">
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>

           <Text style={[manualStyles.label, { color: colors.mutedForeground }]}>Enter only the results shown on your lab report. Leave the others blank.</Text>
          {MANUAL_LAB_TYPES.map((type) => (
            <View key={type} style={[manualStyles.entryRow, { borderBottomColor: colors.border }]}>
              <View style={manualStyles.labTypeColumn}>
                <Text style={[manualStyles.labTypeText, { color: colors.foreground }]}>{LAB_DISPLAY_NAMES[type] ?? type}</Text>
                 <Text style={[manualStyles.unitText, { color: colors.mutedForeground }]}>{readableUnit(LAB_UNITS[type])}</Text>
              </View>
              <TextInput
                value={values[type] ?? ""}
                onChangeText={(value) => {
                  setValues((current) => ({ ...current, [type]: value }));
                  setSaveError(null);
                }}
                keyboardType="decimal-pad"
                placeholder="Enter value"
                 accessibilityLabel={`${LAB_DISPLAY_NAMES[type] ?? type} result in ${readableUnit(LAB_UNITS[type])}`}
                placeholderTextColor={colors.mutedForeground}
                style={[manualStyles.valueInput, manualStyles.valueColumn, { backgroundColor: colors.muted, color: colors.foreground, borderColor: colors.border }]}
              />
            </View>
          ))}

           <Text style={[manualStyles.label, { color: colors.mutedForeground }]}>Date of test (year-month-day, such as 2025-01-15)</Text>
          <TextInput
            value={labDate}
            onChangeText={setLabDate}
             accessibilityLabel="Date of lab test, year-month-day"
            placeholder="2025-01-15"
            placeholderTextColor={colors.mutedForeground}
            style={[manualStyles.dateInput, { backgroundColor: colors.muted, color: colors.foreground, borderColor: colors.border }]}
          />

          <TouchableOpacity
            onPress={handleSubmit}
            disabled={!filledTypes.length || !validValues || !validDate || loading}
             accessibilityRole="button"
             accessibilityLabel="Save lab results"
             accessibilityState={{ disabled: !filledTypes.length || !validValues || !validDate || loading }}
             style={[manualStyles.submitBtn, { backgroundColor: !filledTypes.length || !validValues || !validDate || loading ? colors.muted : colors.primary }]}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={manualStyles.submitBtnText}>Save Lab {filledTypes.length === 1 ? "Result" : "Results"}</Text>
            )}
          </TouchableOpacity>
          {saveError && <Text style={[manualStyles.formError, { color: colors.destructive }]}>{saveError}</Text>}
          {filledTypes.length > 0 && !validValues && <Text style={[manualStyles.formError, { color: colors.destructive }]}>Enter a positive number for each filled lab value.</Text>}
           {!validDate && labDate.length > 0 && <Text style={[manualStyles.formError, { color: colors.destructive }]}>Enter a real date as year-month-day, for example 2025-01-15.</Text>}
        </KeyboardAwareScrollViewCompat>
      </View>
    </Modal>
  );
}

function ThresholdBanner({
  suggestion,
  colors,
  onAccept,
  onDismiss,
  accepting,
}: {
  suggestion: ThresholdSuggestion;
  colors: ReturnType<typeof useColors>;
  onAccept: () => void;
  onDismiss: () => void;
  accepting: boolean;
}) {
  const nutrientLabel = suggestion.nutrient
    .replace(/_mg_max|_g_max|_ml_max/g, "")
    .replace(/_/g, " ");
  const unit = suggestion.nutrient.includes("_mg") ? "mg" : suggestion.nutrient.includes("_g") ? "g" : "ml";
  return (
    <View style={[bannerStyles.container, { backgroundColor: "#fef3c7", borderColor: "#f59e0b" }]}>
      <Feather name="alert-triangle" size={16} color="#f59e0b" style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}>
        <Text style={bannerStyles.reason}>{suggestion.reason}</Text>
        <Text style={bannerStyles.detail}>
           Suggested daily {nutrientLabel} limit: {suggestion.suggested_max} {readableUnit(unit)}
           {suggestion.current_max != null ? ` (current limit: ${suggestion.current_max} ${readableUnit(unit)})` : ""}
        </Text>
      </View>
       <View style={{ gap: 8 }}>
         <TouchableOpacity onPress={onAccept} disabled={accepting} accessibilityRole="button" accessibilityLabel={`Use suggested daily ${nutrientLabel} limit of ${suggestion.suggested_max} ${readableUnit(unit)}`} style={[bannerStyles.btn, { backgroundColor: "#a35405" }]}>
           {accepting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={bannerStyles.btnText}>Use limit</Text>}
        </TouchableOpacity>
        <TouchableOpacity
           onPress={onDismiss}
           accessibilityRole="button"
           accessibilityLabel={`Keep current ${nutrientLabel} limit`}
          style={[bannerStyles.btn, { backgroundColor: "transparent", borderColor: "#f59e0b", borderWidth: 1 }]}
        >
           <Text style={[bannerStyles.btnText, { color: "#92400e" }]}>Keep mine</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function LabsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === "web";
  const topPad = isWeb ? 67 : insets.top;
   const bottomPad = isWeb ? 116 : insets.bottom + 96;
  const queryClient = useQueryClient();

  const [showManual, setShowManual] = useState(false);
  const [manualPrefillDate, setManualPrefillDate] = useState<string | undefined>(undefined);
  const [pendingSuggestions, setPendingSuggestions] = useState<ThresholdSuggestion[]>([]);
  const [ocrStatus, setOcrStatus] = useState<{ message: string; type: "success" | "warning" | "error" } | null>(null);
  const [uploadLoading, setUploadLoading] = useState(false);

  const trendsQuery = useQuery({
    queryKey: ["labs-trends"],
    queryFn: () => apiFetch<{ trends: LabTrend[]; count: number }>("/api/labs/trends"),
  });

  const deleteMutation = useMutation({
    mutationFn: (lab_report_id: string) =>
      apiFetch(`/api/labs/${lab_report_id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["labs-trends"] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
  });

  const manualMutation = useMutation({
    mutationFn: async (entries: ManualLabEntry[]) => {
      const results = await Promise.allSettled(entries.map((data) =>
        apiFetch<UploadResponse>("/api/labs/upload", {
          method: "POST",
          body: JSON.stringify({
            lab_type: data.lab_type,
            value: Number(data.value),
            unit: data.unit,
            lab_date: data.lab_date,
          }),
        })
      ));
      const savedTypes: string[] = [];
      const failedTypes: string[] = [];
      const suggestions: ThresholdSuggestion[] = [];
      results.forEach((result, index) => {
        const type = entries[index].lab_type;
        if (result.status === "fulfilled") {
          savedTypes.push(type);
          if (result.value.threshold_suggestion) suggestions.push(result.value.threshold_suggestion);
        } else {
          failedTypes.push(type);
        }
      });
      return { savedTypes, failedTypes, suggestions };
    },
    onSuccess: ({ savedTypes, suggestions }) => {
      if (!savedTypes.length) return;
      queryClient.invalidateQueries({ queryKey: ["labs-trends"] });
      if (suggestions.length) setPendingSuggestions((prev) => [...prev, ...suggestions]);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setOcrStatus({ message: `${savedTypes.length} lab result${savedTypes.length === 1 ? "" : "s"} saved successfully.`, type: "success" });
    },
    onError: (err: Error) => {
      setOcrStatus({ message: err.message ?? "Failed to save lab result.", type: "error" });
    },
  });

  const applyThresholdMutation = useUpdateThresholds({
    mutation: {
      onSuccess: (_data, variables) => {
        const nutrient = Object.keys(variables.data)[0];
        if (!nutrient) return;
        setPendingSuggestions((prev) => prev.filter((s) => s.nutrient !== nutrient));
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
         setOcrStatus({ message: "Your daily limit was updated.", type: "success" });
      },
       onError: () => setOcrStatus({ message: "We could not update your daily limit. Please try again.", type: "error" }),
    },
  });

  const handlePickImage = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (Platform.OS !== "web") {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission needed", "Please allow access to your photo library to upload lab reports.");
        return;
      }
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.8,
      allowsEditing: false,
      base64: false,
    });
    if (result.canceled || !result.assets?.[0]) return;
    await uploadImage(result.assets[0].uri, result.assets[0].mimeType ?? "image/jpeg");
  }, []);

  const handleTakePhoto = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (Platform.OS !== "web") {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission needed", "Please allow camera access to photograph your lab report.");
        return;
      }
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.8,
      allowsEditing: false,
      base64: false,
    });
    if (result.canceled || !result.assets?.[0]) return;
    await uploadImage(result.assets[0].uri, result.assets[0].mimeType ?? "image/jpeg");
  }, []);

  const uploadImage = useCallback(async (uri: string, originalMime: string) => {
    setUploadLoading(true);
    setOcrStatus(null);
    try {
      let finalUri = uri;
      let mimeType = "image/jpeg";

      if (Platform.OS !== "web") {
        try {
          const ImageManipulator = await import("expo-image-manipulator");
          const manipResult = await ImageManipulator.manipulateAsync(
            uri,
            [{ resize: { width: 1600 } }],
            { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG }
          );
          finalUri = manipResult.uri;
          mimeType = "image/jpeg";
        } catch {
          finalUri = uri;
          mimeType = "image/jpeg";
        }
      } else {
        mimeType = originalMime;
      }

      const form = new FormData();
      if (Platform.OS === "web") {
        const resp = await fetch(finalUri);
        const blob = await resp.blob();
        form.append("image", blob, "lab_report.jpg");
      } else {
        form.append("image", {
          uri: finalUri,
          name: "lab_report.jpg",
          type: mimeType,
        } as unknown as Blob);
      }

      const data = await apiFetchMultipart<UploadResponse>("/api/labs/upload", form);

      if (data.ocr_status === "failed") {
         setOcrStatus({ message: "We could not read the photo. Please enter your results from the report.", type: "error" });
        setShowManual(true);
        return;
      }

      if (data.ocr_status === "low_confidence") {
         setOcrStatus({ message: "Some numbers in the photo may be wrong. Check your report and enter the correct numbers below.", type: "warning" });
        setShowManual(true);
      } else {
        const count = data.analyses?.length ?? 0;
         setOcrStatus({ message: `${count} result${count !== 1 ? "s" : ""} read from your photo. Compare each number with your report before using it.`, type: "success" });
      }

      if (data.threshold_suggestions && data.threshold_suggestions.length > 0) {
        setPendingSuggestions((prev) => {
          const existing = new Set(prev.map((s) => s.nutrient));
          const newOnes = data.threshold_suggestions!.filter((s) => !existing.has(s.nutrient));
          return [...prev, ...newOnes];
        });
      }

      if (data.lab_date) setManualPrefillDate(data.lab_date);
      queryClient.invalidateQueries({ queryKey: ["labs-trends"] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Upload failed";
      setOcrStatus({ message: msg, type: "error" });
      setShowManual(true);
    } finally {
      setUploadLoading(false);
    }
  }, [queryClient]);

  const handleDelete = useCallback((lab_report_id: string, lab_type: string) => {
    Alert.alert(
       "Delete result?",
       `Remove this ${LAB_DISPLAY_NAMES[lab_type] ?? lab_type} result? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => deleteMutation.mutate(lab_report_id) },
      ]
    );
  }, [deleteMutation]);

  const trends = trendsQuery.data?.trends ?? [];

  return (
    <View style={[styles.container, { backgroundColor: colors.background, paddingTop: topPad }]}>
       <View style={[styles.header, { borderBottomColor: colors.border }]}>
         <Text style={[styles.title, { color: colors.foreground }]}>Lab results</Text>
         <Text style={[styles.intro, { color: colors.mutedForeground }]}>Keep your test results in one place. Check all numbers against your lab report. Ask your care team what they mean for you.</Text>
       </View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottomPad }}
        showsVerticalScrollIndicator={false}
      >
         <View style={styles.headerActions}>
           <TouchableOpacity onPress={() => { setShowManual(true); setManualPrefillDate(undefined); }} style={[styles.uploadBtn, { backgroundColor: colors.primary }]} accessibilityRole="button" accessibilityLabel="Type in lab results" testID="manual-labs">
             <Feather name="edit-3" size={20} color="#fff" /><Text style={styles.uploadBtnText}>Type results</Text>
           </TouchableOpacity>
           {Platform.OS !== "web" && <TouchableOpacity onPress={handleTakePhoto} disabled={uploadLoading} style={[styles.uploadBtn, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 }]} accessibilityRole="button" accessibilityLabel="Take photo of lab report" testID="photo-labs">
             <Feather name="camera" size={20} color={colors.foreground} /><Text style={[styles.uploadBtnText, { color: colors.foreground }]}>Take photo</Text>
           </TouchableOpacity>}
           <TouchableOpacity onPress={handlePickImage} disabled={uploadLoading} style={[styles.uploadBtn, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 }]} accessibilityRole="button" accessibilityLabel="Choose photo of lab report" testID="upload-labs">
             <Feather name="upload" size={20} color={colors.foreground} /><Text style={[styles.uploadBtnText, { color: colors.foreground }]}>{uploadLoading ? "Reading photo…" : "Choose photo"}</Text>
           </TouchableOpacity>
         </View>
        {ocrStatus && (
          <View style={[
            styles.statusBanner,
            {
              backgroundColor: ocrStatus.type === "success" ? "#d1fae5" : ocrStatus.type === "warning" ? "#fef3c7" : "#fee2e2",
              borderColor: ocrStatus.type === "success" ? "#10b981" : ocrStatus.type === "warning" ? "#f59e0b" : "#ef4444",
            },
          ]}>
            <Feather
              name={ocrStatus.type === "success" ? "check-circle" : ocrStatus.type === "warning" ? "alert-triangle" : "x-circle"}
              size={16}
              color={ocrStatus.type === "success" ? "#10b981" : ocrStatus.type === "warning" ? "#f59e0b" : "#ef4444"}
            />
            <Text style={[styles.statusText, {
              color: ocrStatus.type === "success" ? "#065f46" : ocrStatus.type === "warning" ? "#92400e" : "#991b1b",
            }]}>{ocrStatus.message}</Text>
             <TouchableOpacity onPress={() => setOcrStatus(null)} style={{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }} accessibilityRole="button" accessibilityLabel="Close message">
              <Feather name="x" size={14} color="#94a3b8" />
            </TouchableOpacity>
          </View>
        )}

         {pendingSuggestions.length > 0 && <Text style={[styles.intro, { color: colors.foreground, marginTop: 18 }]}>These limits are suggestions, not medical advice. Ask your kidney care team before changing your daily limits.</Text>}
         {pendingSuggestions.map((s) => (
          <ThresholdBanner
            key={s.nutrient}
            suggestion={s}
            colors={colors}
            accepting={applyThresholdMutation.isPending}
            onAccept={() =>
              applyThresholdMutation.mutate({
                data: { [s.nutrient]: s.suggested_max } as UpdateThresholdsRequest,
              })
            }
            onDismiss={() => setPendingSuggestions((prev) => prev.filter((x) => x.nutrient !== s.nutrient))}
          />
        ))}

        {trendsQuery.isLoading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>Loading lab results…</Text>
          </View>
        ) : trendsQuery.isError ? (
          <View style={styles.centered}>
            <Feather name="alert-circle" size={36} color={colors.danger} />
            <Text style={[styles.errorText, { color: colors.danger }]}>We could not load your results. Check your connection and try again.</Text>
            <TouchableOpacity onPress={() => trendsQuery.refetch()} style={[styles.retryBtn, { backgroundColor: colors.primary }]} accessibilityRole="button" accessibilityLabel="Try loading lab results again">
              <Text style={styles.retryBtnText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : trends.length === 0 ? (
          <View style={styles.emptyState}>
            <View style={[styles.emptyIcon, { backgroundColor: "#fee2e2" }]}>
              <Feather name="activity" size={32} color={colors.phosphorus} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No Lab Results Yet</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Take or choose a photo of your lab report, or type in your results.
            </Text>
            <View style={styles.emptyActions}>
               <TouchableOpacity
                onPress={handlePickImage}
                disabled={uploadLoading}
                accessibilityRole="button"
                accessibilityLabel="Choose a photo of your lab report"
                style={[styles.emptyBtn, { backgroundColor: colors.primary }]}
              >
                {uploadLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Feather name="upload" size={16} color="#fff" />
                    <Text style={styles.emptyBtnText}>Choose photo</Text>
                  </>
                )}
              </TouchableOpacity>
               <TouchableOpacity
                onPress={() => setShowManual(true)}
                accessibilityRole="button"
                accessibilityLabel="Type in lab results"
                style={[styles.emptyBtn, { backgroundColor: colors.muted, borderWidth: 1, borderColor: colors.border }]}
              >
                <Feather name="edit-3" size={16} color={colors.foreground} />
                <Text style={[styles.emptyBtnText, { color: colors.foreground }]}>Type results</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={{ gap: 12, paddingTop: 12 }}>
            {trends.map((t) => (
              <LabAccordion
                key={t.lab_type}
                trend={t}
                colors={colors}
                onDelete={handleDelete}
              />
            ))}
          </View>
        )}
      </ScrollView>

      <ManualEntryModal
        visible={showManual}
        colors={colors}
        onClose={() => { setShowManual(false); manualMutation.reset(); }}
        onSubmit={(data) => manualMutation.mutateAsync(data)}
        loading={manualMutation.isPending}
        prefillDate={manualPrefillDate}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: 1,
  },
  title: { fontSize: 28, fontFamily: "Rubik_700Bold" },
  intro: { fontSize: 17, lineHeight: 25, fontFamily: "Rubik_400Regular", marginTop: 8 },
  headerActions: { gap: 10, paddingTop: 16 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  uploadBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 18,
    minHeight: 54,
    borderRadius: 12,
  },
  uploadBtnText: { color: "#fff", fontSize: 17, fontFamily: "Rubik_600SemiBold" },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 12,
  },
  statusText: { flex: 1, fontSize: 16, lineHeight: 23, fontFamily: "Rubik_400Regular" },
  centered: { alignItems: "center", justifyContent: "center", paddingTop: 60, gap: 12 },
  loadingText: { fontSize: 17, fontFamily: "Rubik_400Regular" },
  errorText: { fontSize: 17, lineHeight: 25, textAlign: "center", fontFamily: "Rubik_500Medium" },
  retryBtn: { paddingHorizontal: 20, minHeight: 52, justifyContent: "center", borderRadius: 10 },
  retryBtnText: { color: "#fff", fontSize: 17, fontFamily: "Rubik_500Medium" },
  emptyState: { alignItems: "center", paddingTop: 60, gap: 16, paddingHorizontal: 16 },
  emptyIcon: { width: 80, height: 80, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 20, fontFamily: "Rubik_700Bold" },
  emptyText: { fontSize: 17, fontFamily: "Rubik_400Regular", textAlign: "center", lineHeight: 25 },
  emptyActions: { gap: 12, alignSelf: "stretch" },
  emptyBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 16,
    minHeight: 54,
    borderRadius: 10,
  },
  emptyBtnText: { color: "#fff", fontSize: 17, fontFamily: "Rubik_500Medium" },
});

const labStyles = StyleSheet.create({
  accordion: { borderRadius: 16, borderWidth: 1, overflow: "hidden" },
  accordionHeader: { flexDirection: "row", alignItems: "center", padding: 16, gap: 12 },
  labDot: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  labDotInner: { width: 14, height: 14, borderRadius: 7 },
  labName: { fontSize: 18, fontFamily: "Rubik_600SemiBold", marginBottom: 4 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  labValue: { fontSize: 20, fontFamily: "Rubik_700Bold" },
  alertBadge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  alertDot: { width: 6, height: 6, borderRadius: 3 },
  alertText: { fontSize: 16, fontFamily: "Rubik_500Medium" },
  accordionBody: { paddingHorizontal: 16, paddingBottom: 16, gap: 8 },
  refRange: { fontSize: 16, lineHeight: 23, fontFamily: "Rubik_400Regular" },
  interpBox: { flexDirection: "row", gap: 8, padding: 10, borderRadius: 10 },
  interpText: { flex: 1, fontSize: 16, fontFamily: "Rubik_400Regular", lineHeight: 24 },
  historyTitle: {
    fontSize: 17,
    fontFamily: "Rubik_500Medium",
    marginTop: 4,
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  historyRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  historyDate: { fontSize: 16, fontFamily: "Rubik_400Regular", flex: 1 },
  historyValue: { fontSize: 16, fontFamily: "Rubik_600SemiBold", marginRight: 12, flexShrink: 1 },
});

const manualStyles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" },
  sheet: { width: "100%", maxWidth: 680, alignSelf: "center", maxHeight: "90%", borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  sheetContent: { padding: 24, paddingBottom: 40 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 20 },
  title: { fontSize: 23, fontFamily: "Rubik_700Bold" },
  label: { fontSize: 16, lineHeight: 24, fontFamily: "Rubik_500Medium", marginBottom: 8 },
  columnHeaders: { flexDirection: "row", gap: 12 },
  entryRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, borderBottomWidth: 1 },
  labTypeColumn: { flex: 1 },
  valueColumn: { flex: 1 },
  labTypeText: { fontSize: 17, fontFamily: "Rubik_500Medium" },
  valueInput: {
    minHeight: 54,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: 17,
    fontFamily: "Rubik_400Regular",
    borderWidth: 1,
  },
  unitText: { fontSize: 16, fontFamily: "Rubik_400Regular", marginTop: 2 },
  dateInput: {
    minHeight: 54,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: 17,
    fontFamily: "Rubik_400Regular",
    borderWidth: 1,
    marginBottom: 20,
  },
  submitBtn: { minHeight: 54, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  submitBtnText: { color: "#fff", fontSize: 17, fontFamily: "Rubik_600SemiBold" },
  formError: { fontSize: 16, lineHeight: 23, fontFamily: "Rubik_400Regular", marginTop: 8 },
});

const bannerStyles = StyleSheet.create({
  container: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 12,
  },
  reason: { fontSize: 17, lineHeight: 25, fontFamily: "Rubik_500Medium", color: "#92400e", marginBottom: 6 },
  detail: { fontSize: 16, lineHeight: 24, fontFamily: "Rubik_400Regular", color: "#92400e" },
  btn: {
    paddingHorizontal: 12,
    minHeight: 50,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 68,
  },
  btnText: { fontSize: 17, fontFamily: "Rubik_600SemiBold", color: "#fff" },
});
