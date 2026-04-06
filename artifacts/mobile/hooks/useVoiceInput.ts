import { useState, useRef, useCallback, useEffect } from "react";
import { Platform } from "react-native";
import { Audio } from "expo-av";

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
  onresult: ((event: { results: { [index: number]: { [index: number]: { transcript: string } } } }) => void) | null;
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
  if (typeof Ctor === "function") {
    return Ctor as new () => WebSpeechRecognition;
  }
  return null;
}

export function useVoiceInput(onResult?: (text: string) => void): UseVoiceInputResult {
  const [state, setState] = useState<VoiceState>("idle");
  const [transcript, setTranscript] = useState("");
  const [isSupported, setIsSupported] = useState(false);

  const webRecognitionRef = useRef<WebSpeechRecognition | null>(null);
  const nativeRecordingRef = useRef<Audio.Recording | null>(null);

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

    recognition.onerror = () => {
      setState("error");
    };

    recognition.onend = () => {
      setState((prev) => (prev === "listening" ? "idle" : prev));
    };

    setState("listening");
    recognition.start();
  }, [onResult]);

  const startNative = useCallback(async () => {
    try {
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        setState("error");
        return;
      }

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });

      const { recording } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
      );
      nativeRecordingRef.current = recording;
      setState("listening");

      recording.setOnRecordingStatusUpdate((status) => {
        if (status.isDoneRecording) {
          setState("idle");
        }
      });
    } catch {
      setState("error");
    }
  }, []);

  const stopNative = useCallback(async () => {
    const recording = nativeRecordingRef.current;
    if (!recording) {
      setState("idle");
      return;
    }

    setState("processing");
    try {
      await recording.stopAndUnloadAsync();
      nativeRecordingRef.current = null;
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false });
      setState("idle");
    } catch {
      setState("error");
    }
  }, []);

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
      await stopNative();
    }
  }, [stopNative]);

  const reset = useCallback(() => {
    if (Platform.OS === "web") {
      webRecognitionRef.current?.abort();
    } else {
      nativeRecordingRef.current?.stopAndUnloadAsync().catch(() => {});
      nativeRecordingRef.current = null;
    }
    setTranscript("");
    setState("idle");
  }, []);

  return { state, transcript, start, stop, reset, isSupported };
}
