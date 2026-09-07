import { useState, useRef, useCallback, useEffect } from "react";
import { Platform } from "react-native";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import { File } from "expo-file-system";
import { apiFetchMultipart } from "@/lib/apiClient";

type VoiceState = "idle" | "listening" | "processing" | "error";

export interface UseVoiceInputResult {
  state: VoiceState;
  transcript: string;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  reset: () => void;
  isSupported: boolean;
}

interface WebSpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: {
    results: { [index: number]: { [index: number]: { transcript: string } } };
  }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function getWebSpeechCtor(): (new () => WebSpeechRecognition) | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as Record<string, unknown>;
  const Ctor = win["SpeechRecognition"] ?? win["webkitSpeechRecognition"];
  return typeof Ctor === "function" ? (Ctor as new () => WebSpeechRecognition) : null;
}

export function useVoiceInput(onResult?: (text: string) => void): UseVoiceInputResult {
  const [state, setState] = useState<VoiceState>("idle");
  const [transcript, setTranscript] = useState("");
  const [isSupported, setIsSupported] = useState(false);

  const webRecognitionRef = useRef<WebSpeechRecognition | null>(null);
  const nativeRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const nativeRecordingActiveRef = useRef(false);

  useEffect(() => {
    if (Platform.OS === "web") {
      setIsSupported(getWebSpeechCtor() !== null);
    } else {
      setIsSupported(true);
    }
  }, []);

  const startWeb = useCallback(async () => {
    const Ctor = getWebSpeechCtor();
    if (!Ctor) {
      setState("error");
      return;
    }

    const recognition = new Ctor();
    webRecognitionRef.current = recognition;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "en-US";

    recognition.onresult = (event) => {
      const text = event.results[0]?.[0]?.transcript ?? "";
      setTranscript(text);
      setState("idle");
      onResult?.(text);
    };

    recognition.onerror = () => setState("error");

    recognition.onend = () => {
      setState((prev) => (prev === "listening" ? "idle" : prev));
    };

    setState("listening");
    recognition.start();
  }, [onResult]);

  const startNative = useCallback(async () => {
    try {
      if (nativeRecordingActiveRef.current) return;

      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setState("error");
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await nativeRecorder.prepareToRecordAsync();
      nativeRecorder.record();
      nativeRecordingActiveRef.current = true;
      setState("listening");
    } catch (error) {
      console.error("[voice] Failed to start native recording", error);
      nativeRecordingActiveRef.current = false;
      setState("error");
    }
  }, [nativeRecorder]);

  const transcribeNative = useCallback(async (): Promise<string | null> => {
    if (!nativeRecordingActiveRef.current) return null;
    nativeRecordingActiveRef.current = false;

    try {
      await nativeRecorder.stop();
      await setAudioModeAsync({ allowsRecording: false });

      const uri = nativeRecorder.uri;

      if (!uri) return null;

      const formData = new FormData();
      const audioFile = new File(uri);
      formData.append(
        "audio",
        audioFile.slice(0, audioFile.size, "audio/m4a"),
        "voice.m4a"
      );

      const result = await apiFetchMultipart<{ transcript: string }>(
        "/api/voice/transcribe",
        formData
      );

      return result.transcript ?? null;
    } catch (error) {
      console.error("[voice] Failed to stop or transcribe native recording", error);
      return null;
    }
  }, [nativeRecorder]);

  const start = useCallback(async () => {
    if (Platform.OS === "web") {
      await startWeb();
    } else {
      await startNative();
    }
  }, [startWeb, startNative]);

  const stop = useCallback(async () => {
    if (Platform.OS === "web") {
      webRecognitionRef.current?.stop();
      setState("idle");
    } else {
      setState("processing");
      const text = await transcribeNative();
      if (text) {
        setTranscript(text);
        onResult?.(text);
      }
      setState("idle");
    }
  }, [transcribeNative, onResult]);

  const reset = useCallback(() => {
    if (Platform.OS === "web") {
      webRecognitionRef.current?.abort();
    } else {
      if (nativeRecordingActiveRef.current) {
        nativeRecordingActiveRef.current = false;
        nativeRecorder
          .stop()
          .then(() => setAudioModeAsync({ allowsRecording: false }))
          .catch(() => {});
      }
    }
    setTranscript("");
    setState("idle");
  }, [nativeRecorder]);

  return { state, transcript, start, stop, reset, isSupported };
}
