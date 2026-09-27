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
  bun: "BUN",
  calcium: "Calcium",
  gfr: "GFR (eGFR)",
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
  gfr: "mL/min",
};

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
  normal: "Normal",
  warning: "Borderline",
  critical: "Out of Range",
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
      <TouchableOpacity onPress={toggle} style={labStyles.accordionHeader} activeOpacity={0.8}>
        <View style={[labStyles.labDot, { backgroundColor: labColor + "22" }]}>
          <View style={[labStyles.labDotInner, { backgroundColor: labColor }]} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[labStyles.labName, { color: colors.foreground }]}>{displayName}</Text>
          <View style={labStyles.metaRow}>
            <Text style={[labStyles.labValue, { color: labColor }]}>
              {trend.current_value}{" "}
              <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>{trend.unit}</Text>
            </Text>
            <View style={[labStyles.alertBadge, { backgroundColor: alertColor + "22" }]}>
              <View style={[labStyles.alertDot, { backgroundColor: alertColor }]} />
              <Text style={[labStyles.alertText, { color: alertColor }]}>{ALERT_LABELS[trend.alert_level]}</Text>
            </View>
            <Feather name={trendIconName} size={14} color={colors.mutedForeground} style={{ marginLeft: 4 }} />
          </View>
        </View>
        <RNAnimated.View style={{ transform: [{ rotate: chevronRotate }] }}>
          <Feather name="chevron-down" size={20} color={colors.mutedForeground} />
        </RNAnimated.View>
      </TouchableOpacity>

      {expanded && (
        <View style={labStyles.accordionBody}>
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
              Reference range: {trend.reference_range}
            </Text>
          )}

          {loadingInterp ? (
            <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 8 }} />
          ) : interpretation ? (
            <View style={[labStyles.interpBox, { backgroundColor: colors.muted }]}>
              <Feather name="info" size={13} color={colors.primary} style={{ marginTop: 2 }} />
              <Text style={[labStyles.interpText, { color: colors.foreground }]}>{interpretation}</Text>
            </View>
          ) : null}

          <Text style={[labStyles.historyTitle, { color: colors.mutedForeground }]}>History</Text>
          {[...trend.data_points].reverse().map((dp, i) => (
            <View key={i} style={[labStyles.historyRow, { borderColor: colors.border }]}>
              <Text style={[labStyles.historyDate, { color: colors.mutedForeground }]}>{dp.date}</Text>
              <Text style={[labStyles.historyValue, { color: labColor }]}>
                {dp.value} {trend.unit}
              </Text>
              <TouchableOpacity
                onPress={() => onDelete(dp.lab_report_id, trend.lab_type)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Feather name="trash-2" size={14} color={colors.mutedForeground} />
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
            <TouchableOpacity onPress={onClose} disabled={loading} accessibilityRole="button" accessibilityLabel="Close manual lab entry">
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>

          <View style={manualStyles.columnHeaders}>
            <Text style={[manualStyles.label, manualStyles.labTypeColumn, { color: colors.mutedForeground }]}>Lab Type</Text>
            <Text style={[manualStyles.label, manualStyles.valueColumn, { color: colors.mutedForeground }]}>Value</Text>
          </View>
          {MANUAL_LAB_TYPES.map((type) => (
            <View key={type} style={[manualStyles.entryRow, { borderBottomColor: colors.border }]}>
              <View style={manualStyles.labTypeColumn}>
                <Text style={[manualStyles.labTypeText, { color: colors.foreground }]}>{LAB_DISPLAY_NAMES[type] ?? type}</Text>
                <Text style={[manualStyles.unitText, { color: colors.mutedForeground }]}>{LAB_UNITS[type]}</Text>
              </View>
              <TextInput
                value={values[type] ?? ""}
                onChangeText={(value) => {
                  setValues((current) => ({ ...current, [type]: value }));
                  setSaveError(null);
                }}
                keyboardType="decimal-pad"
                placeholder="Enter value"
                accessibilityLabel={`${LAB_DISPLAY_NAMES[type] ?? type} value`}
                placeholderTextColor={colors.mutedForeground}
                style={[manualStyles.valueInput, manualStyles.valueColumn, { backgroundColor: colors.muted, color: colors.foreground, borderColor: colors.border }]}
              />
            </View>
          ))}

          <Text style={[manualStyles.label, { color: colors.mutedForeground }]}>Date (YYYY-MM-DD)</Text>
          <TextInput
            value={labDate}
            onChangeText={setLabDate}
            accessibilityLabel="Lab date"
            placeholder="2025-01-15"
            placeholderTextColor={colors.mutedForeground}
            style={[manualStyles.dateInput, { backgroundColor: colors.muted, color: colors.foreground, borderColor: colors.border }]}
          />

          <TouchableOpacity
            onPress={handleSubmit}
            disabled={!filledTypes.length || !validValues || !validDate || loading}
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
          {!validDate && labDate.length > 0 && <Text style={[manualStyles.formError, { color: colors.destructive }]}>Enter a valid date (YYYY-MM-DD).</Text>}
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
          Suggested daily {nutrientLabel} limit: {suggestion.suggested_max}{unit}
          {suggestion.current_max != null ? ` (currently ${suggestion.current_max}${unit})` : ""}
        </Text>
      </View>
      <View style={{ gap: 4 }}>
        <TouchableOpacity onPress={onAccept} disabled={accepting} style={[bannerStyles.btn, { backgroundColor: "#f59e0b" }]}>
          {accepting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={bannerStyles.btnText}>Apply</Text>}
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onDismiss}
          style={[bannerStyles.btn, { backgroundColor: "transparent", borderColor: "#f59e0b", borderWidth: 1 }]}
        >
          <Text style={[bannerStyles.btnText, { color: "#92400e" }]}>Dismiss</Text>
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
  const bottomPad = isWeb ? 34 + 84 : insets.bottom + 84;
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
        setOcrStatus({ message: "Nutrient threshold updated.", type: "success" });
      },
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
        setOcrStatus({ message: "Could not read the image. Please try manual entry.", type: "error" });
        setShowManual(true);
        return;
      }

      if (data.ocr_status === "low_confidence") {
        setOcrStatus({ message: data.message ?? "Some values may be unclear. Please verify below.", type: "warning" });
        setShowManual(true);
      } else {
        const count = data.analyses?.length ?? 0;
        setOcrStatus({ message: `${count} lab value${count !== 1 ? "s" : ""} extracted successfully!`, type: "success" });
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
      "Delete Entry",
      `Remove this ${LAB_DISPLAY_NAMES[lab_type] ?? lab_type} result?`,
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
        <Text style={[styles.title, { color: colors.foreground }]}>Lab Results</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={() => { setShowManual(true); setManualPrefillDate(undefined); }}
            style={[styles.iconBtn, { backgroundColor: colors.muted }]}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Feather name="edit-3" size={18} color={colors.primary} />
          </TouchableOpacity>
          {Platform.OS !== "web" && (
            <TouchableOpacity
              onPress={handleTakePhoto}
              disabled={uploadLoading}
              style={[styles.iconBtn, { backgroundColor: colors.muted, marginLeft: 8 }]}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Feather name="camera" size={18} color={colors.primary} />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={handlePickImage}
            disabled={uploadLoading}
            style={[styles.uploadBtn, { backgroundColor: colors.primary }]}
          >
            {uploadLoading ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Feather name="upload" size={16} color="#fff" />
                <Text style={styles.uploadBtnText}>Upload Report</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottomPad }}
        showsVerticalScrollIndicator={false}
      >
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
            <TouchableOpacity onPress={() => setOcrStatus(null)}>
              <Feather name="x" size={14} color="#94a3b8" />
            </TouchableOpacity>
          </View>
        )}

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
            <Text style={[styles.errorText, { color: colors.danger }]}>Failed to load lab results</Text>
            <TouchableOpacity onPress={() => trendsQuery.refetch()} style={[styles.retryBtn, { backgroundColor: colors.primary }]}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : trends.length === 0 ? (
          <View style={styles.emptyState}>
            <View style={[styles.emptyIcon, { backgroundColor: "#fee2e2" }]}>
              <Feather name="activity" size={32} color={colors.phosphorus} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No Lab Results Yet</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Upload a photo of your lab report or enter values manually to start tracking your CKD markers.
            </Text>
            <View style={styles.emptyActions}>
              <TouchableOpacity
                onPress={handlePickImage}
                disabled={uploadLoading}
                style={[styles.emptyBtn, { backgroundColor: colors.primary }]}
              >
                {uploadLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Feather name="upload" size={16} color="#fff" />
                    <Text style={styles.emptyBtnText}>Upload Report</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setShowManual(true)}
                style={[styles.emptyBtn, { backgroundColor: colors.muted, borderWidth: 1, borderColor: colors.border }]}
              >
                <Feather name="edit-3" size={16} color={colors.foreground} />
                <Text style={[styles.emptyBtnText, { color: colors.foreground }]}>Enter Manually</Text>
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  title: { fontSize: 22, fontFamily: "Rubik_700Bold" },
  headerActions: { flexDirection: "row", alignItems: "center" },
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
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    marginLeft: 8,
  },
  uploadBtnText: { color: "#fff", fontSize: 14, fontFamily: "Rubik_500Medium" },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 12,
  },
  statusText: { flex: 1, fontSize: 13, fontFamily: "Rubik_400Regular" },
  centered: { alignItems: "center", justifyContent: "center", paddingTop: 60, gap: 12 },
  loadingText: { fontSize: 14, fontFamily: "Rubik_400Regular" },
  errorText: { fontSize: 14, fontFamily: "Rubik_500Medium" },
  retryBtn: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 10 },
  retryBtnText: { color: "#fff", fontSize: 14, fontFamily: "Rubik_500Medium" },
  emptyState: { alignItems: "center", paddingTop: 60, gap: 16, paddingHorizontal: 16 },
  emptyIcon: { width: 80, height: 80, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 20, fontFamily: "Rubik_700Bold" },
  emptyText: { fontSize: 14, fontFamily: "Rubik_400Regular", textAlign: "center", lineHeight: 22 },
  emptyActions: { flexDirection: "row", gap: 12, flexWrap: "wrap", justifyContent: "center" },
  emptyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  emptyBtnText: { color: "#fff", fontSize: 14, fontFamily: "Rubik_500Medium" },
});

const labStyles = StyleSheet.create({
  accordion: { borderRadius: 16, borderWidth: 1, overflow: "hidden" },
  accordionHeader: { flexDirection: "row", alignItems: "center", padding: 16, gap: 12 },
  labDot: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  labDotInner: { width: 14, height: 14, borderRadius: 7 },
  labName: { fontSize: 15, fontFamily: "Rubik_600SemiBold", marginBottom: 4 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  labValue: { fontSize: 18, fontFamily: "Rubik_700Bold" },
  alertBadge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  alertDot: { width: 6, height: 6, borderRadius: 3 },
  alertText: { fontSize: 11, fontFamily: "Rubik_500Medium" },
  accordionBody: { paddingHorizontal: 16, paddingBottom: 16, gap: 8 },
  refRange: { fontSize: 11, fontFamily: "Rubik_400Regular" },
  interpBox: { flexDirection: "row", gap: 8, padding: 10, borderRadius: 10 },
  interpText: { flex: 1, fontSize: 13, fontFamily: "Rubik_400Regular", lineHeight: 20 },
  historyTitle: {
    fontSize: 11,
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
  historyDate: { fontSize: 13, fontFamily: "Rubik_400Regular", flex: 1 },
  historyValue: { fontSize: 13, fontFamily: "Rubik_600SemiBold", marginRight: 12 },
});

const manualStyles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" },
  sheet: { maxHeight: "90%", borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  sheetContent: { padding: 24, paddingBottom: 40 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 20 },
  title: { fontSize: 18, fontFamily: "Rubik_700Bold" },
  label: { fontSize: 12, fontFamily: "Rubik_500Medium", marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.8 },
  columnHeaders: { flexDirection: "row", gap: 12 },
  entryRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, borderBottomWidth: 1 },
  labTypeColumn: { flex: 1 },
  valueColumn: { flex: 1 },
  labTypeText: { fontSize: 14, fontFamily: "Rubik_500Medium" },
  valueInput: {
    height: 48,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: 16,
    fontFamily: "Rubik_400Regular",
    borderWidth: 1,
  },
  unitText: { fontSize: 12, fontFamily: "Rubik_400Regular", marginTop: 2 },
  dateInput: {
    height: 48,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: 16,
    fontFamily: "Rubik_400Regular",
    borderWidth: 1,
    marginBottom: 20,
  },
  submitBtn: { height: 52, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  submitBtnText: { color: "#fff", fontSize: 16, fontFamily: "Rubik_600SemiBold" },
  formError: { fontSize: 13, fontFamily: "Rubik_400Regular", marginTop: 8 },
});

const bannerStyles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 12,
  },
  reason: { fontSize: 13, fontFamily: "Rubik_500Medium", color: "#92400e", marginBottom: 2 },
  detail: { fontSize: 12, fontFamily: "Rubik_400Regular", color: "#92400e" },
  btn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 68,
  },
  btnText: { fontSize: 12, fontFamily: "Rubik_600SemiBold", color: "#fff" },
});
