import { useState, useRef, useCallback, useEffect } from "react";
import { Platform } from "react-native";

type VoiceState = "idle" | "listening" | "processing" | "error";

interface UseVoiceInputResult {
  state: VoiceState;
  transcript: string;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  reset: () => void;
  isSupported: boolean;
}

export function useVoiceInput(onResult?: (text: string) => void): UseVoiceInputResult {
  const [state, setState] = useState<VoiceState>("idle");
  const [transcript, setTranscript] = useState("");
  const recognitionRef = useRef<any>(null);
  const [isSupported, setIsSupported] = useState(false);

  useEffect(() => {
    if (Platform.OS !== "web") {
      setIsSupported(false);
      return;
    }
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    setIsSupported(!!SpeechRecognition);
  }, []);

  const start = useCallback(async () => {
    if (Platform.OS !== "web") {
      setState("error");
      return;
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setState("error");
      return;
    }

    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "en-US";

    setState("listening");

    recognition.onresult = (event: any) => {
      const text = event.results[0]?.[0]?.transcript ?? "";
      setTranscript(text);
      setState("idle");
      onResult?.(text);
    };

    recognition.onerror = () => {
      setState("error");
    };

    recognition.onend = () => {
      if (state === "listening") setState("idle");
    };

    recognition.start();
  }, [onResult, state]);

  const stop = useCallback(async () => {
    recognitionRef.current?.stop();
    setState("idle");
  }, []);

  const reset = useCallback(() => {
    recognitionRef.current?.abort();
    setTranscript("");
    setState("idle");
  }, []);

  return { state, transcript, start, stop, reset, isSupported };
}
