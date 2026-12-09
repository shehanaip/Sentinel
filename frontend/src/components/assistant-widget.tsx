"use client";

import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useAppLanguage } from "@/components/session-provider";
import { apiFetch, readApiJson } from "@/lib/api";

type AssistantPageContext = { section: string; summary?: string };
type ChatMessage = { role: "user" | "assistant"; content: string };
type AssistantActions = { openWithPrompt: (prompt: string) => void };
type SpeechResult = ArrayLike<{ transcript: string }>;
type SpeechResultEvent = { results: ArrayLike<SpeechResult>; resultIndex: number };

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => BrowserSpeechRecognition;
  webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
};

const AssistantActionsContext = createContext<AssistantActions | null>(null);

function sectionForPath(pathname: string) {
  if (pathname.startsWith("/seo")) return "SEO foundations";
  if (pathname.startsWith("/security")) return "Security signals";
  if (pathname.startsWith("/websites")) return "Websites";
  if (pathname.startsWith("/history")) return "Check history";
  if (pathname.startsWith("/email-marketing")) return "Email marketing";
  if (pathname.startsWith("/email-lookup")) return "Email lookup";
  if (pathname.startsWith("/settings")) return "Settings";
  return "Overview";
}

function starterPrompts(section: string) {
  if (section === "SEO foundations") return ["Explain my latest SEO findings", "What should I fix first?"];
  if (section === "Security signals") return ["Explain my latest security findings", "What is the safest next step?"];
  if (section === "Websites") return ["How do I verify a website?", "What does pending verification mean?"];
  if (section === "Check history") return ["Help me understand my latest checks", "What should I do about a failed check?"];
  if (section === "Email marketing") return ["How can I improve email deliverability?", "Explain consent and confirmation"];
  if (section === "Email lookup") return ["What does an email lookup result mean?", "How does a share request work?"];
  if (section === "Settings") return ["Explain my notification settings", "How do I change my preferences?"];
  return ["Help me understand my monitoring overview", "What can Sentinel help me with?"];
}

export function AssistantProvider({
  children,
  pageContext,
  enabled,
}: {
  children: ReactNode;
  pageContext?: AssistantPageContext;
  enabled: boolean;
}) {
  const { language, t } = useAppLanguage();
  const pathname = usePathname();
  const section = pageContext?.section || sectionForPath(pathname);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [voiceReplies, setVoiceReplies] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const voiceModeRef = useRef(false);
  const busyRef = useRef(false);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceAudioContextRef = useRef<AudioContext | null>(null);
  const voiceSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const voiceAnalyserRef = useRef<AnalyserNode | null>(null);
  const voiceInterruptionFrameRef = useRef<number | null>(null);

  useEffect(() => () => {
    voiceModeRef.current = false;
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
    if (voiceInterruptionFrameRef.current !== null) cancelAnimationFrame(voiceInterruptionFrameRef.current);
    const recognition = recognitionRef.current;
    if (recognition) {
      recognition.onresult = null;
      if (recognition.abort) recognition.abort();
      else recognition.stop();
    }
    voiceSourceRef.current?.disconnect();
    voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (voiceAudioContextRef.current && voiceAudioContextRef.current.state !== "closed") {
      void voiceAudioContextRef.current.close();
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  function openWithPrompt(prompt: string) {
    setOpen(true);
    setDraft(prompt);
    setError("");
  }

  function scheduleVoiceListening(delay = 500) {
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null;
      if (!voiceModeRef.current || busyRef.current || recognitionRef.current) return;
      if ("speechSynthesis" in window && window.speechSynthesis.speaking) return;
      startListening();
    }, delay);
  }

  function stopVoiceInterruptionMonitor() {
    if (voiceInterruptionFrameRef.current !== null) {
      cancelAnimationFrame(voiceInterruptionFrameRef.current);
      voiceInterruptionFrameRef.current = null;
    }
  }

  function monitorForVoiceInterruption() {
    const analyser = voiceAnalyserRef.current;
    if (!analyser || !voiceModeRef.current) return;
    stopVoiceInterruptionMonitor();

    const samples = new Float32Array(analyser.fftSize);
    let activeFrames = 0;
    const checkMicrophoneLevel = () => {
      if (!voiceModeRef.current || !window.speechSynthesis.speaking) {
        stopVoiceInterruptionMonitor();
        return;
      }

      analyser.getFloatTimeDomainData(samples);
      const energy = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
      activeFrames = energy > 0.03 ? activeFrames + 1 : 0;
      if (activeFrames >= 3) {
        stopVoiceInterruptionMonitor();
        window.speechSynthesis.cancel();
        setSpeaking(false);
        startListening();
        return;
      }
      voiceInterruptionFrameRef.current = requestAnimationFrame(checkMicrophoneLevel);
    };

    voiceInterruptionFrameRef.current = requestAnimationFrame(checkMicrophoneLevel);
  }

  async function sendContent(value: string) {
    const content = value.trim();
    if (!content || busyRef.current) return;

    const nextMessages = [...messages, { role: "user" as const, content }];
    setMessages(nextMessages.slice(-20));
    setDraft("");
    setError("");
    busyRef.current = true;
    setBusy(true);
    let willSpeak = false;

    try {
      const response = await apiFetch("/api/assistant/chat/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages.slice(-10),
          section,
          context: pageContext?.summary || "",
          language,
        }),
      });
      const payload = await readApiJson(response);
      if (!response.ok) {
        throw new Error(typeof payload.detail === "string" ? payload.detail : t("The assistant could not answer right now."));
      }
      if (typeof payload.reply !== "string" || !payload.reply.trim()) {
        throw new Error(t("The assistant returned an empty response. Please try again."));
      }
      const assistantMessage: ChatMessage = { role: "assistant", content: payload.reply };
      setMessages([...nextMessages, assistantMessage].slice(-20));
      if ((voiceReplies || voiceModeRef.current) && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(payload.reply);
        utterance.lang = language === "bn" ? "bn-BD" : "en-US";
        utterance.onstart = () => {
          setSpeaking(true);
          if (voiceModeRef.current) monitorForVoiceInterruption();
        };
        utterance.onend = () => {
          stopVoiceInterruptionMonitor();
          setSpeaking(false);
          if (voiceModeRef.current) scheduleVoiceListening();
        };
        utterance.onerror = () => {
          stopVoiceInterruptionMonitor();
          setSpeaking(false);
          if (voiceModeRef.current) scheduleVoiceListening();
        };
        window.speechSynthesis.speak(utterance);
        willSpeak = true;
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : t("The assistant could not answer right now."));
    } finally {
      busyRef.current = false;
      setBusy(false);
      if (voiceModeRef.current && !willSpeak) scheduleVoiceListening();
    }
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendContent(draft);
  }

  function startListening() {
    setError("");
    if (recognitionRef.current) return;
    const browserWindow = window as SpeechWindow;
    const SpeechRecognition = browserWindow.SpeechRecognition || browserWindow.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError(t("Voice input isn't supported in this browser. You can still type."));
      if (voiceModeRef.current) stopVoiceMode();
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = language === "bn" ? "bn-BD" : "en-US";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .slice(event.resultIndex)
        .map((result) => result[0]?.transcript || "")
        .join(" ")
        .trim();
      if (transcript) {
        setListening(false);
        if (recognitionRef.current === recognition) recognitionRef.current = null;
        recognition.stop();
        void sendContent(transcript);
      }
    };
    recognition.onerror = (event) => {
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
        setListening(false);
      }
      if (event.error === "aborted") return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        stopVoiceMode();
        setError(t("Microphone access was denied. Allow microphone access or type your question."));
      } else if (event.error === "no-speech" && voiceModeRef.current) {
        setError("");
      } else {
        if (voiceModeRef.current) stopVoiceMode();
        setError(t("Could not recognize speech. Try again or type your question."));
      }
    };
    recognition.onend = () => {
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
        setListening(false);
      }
      if (voiceModeRef.current && !busyRef.current) scheduleVoiceListening();
    };
    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
        setListening(false);
      }
      if (voiceModeRef.current) stopVoiceMode();
      setError(t("Could not start voice input. Try again or type your question."));
    }
  }

  async function startVoiceMode() {
    setError("");
    const browserWindow = window as SpeechWindow;
    const SpeechRecognition = browserWindow.SpeechRecognition || browserWindow.webkitSpeechRecognition;
    if (!SpeechRecognition || !("speechSynthesis" in window)) {
      setError(t("Voice mode isn't supported in this browser. You can still chat by text."));
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      setError(t("Voice interruption isn't supported in this browser. Use one-shot voice input or text chat instead."));
      return;
    }

    stopListening();
    window.speechSynthesis.cancel();
    setSpeaking(false);
    voiceModeRef.current = true;
    setVoiceMode(true);
    setOpen(true);
    try {
      const audioContext = new AudioContext();
      voiceAudioContextRef.current = audioContext;
      await audioContext.resume();
      if (!voiceModeRef.current) return;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!voiceModeRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      voiceStreamRef.current = stream;
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      voiceSourceRef.current = source;
      voiceAnalyserRef.current = analyser;
      startListening();
    } catch (voiceError) {
      stopVoiceMode();
      const permissionDenied = voiceError instanceof DOMException
        && (voiceError.name === "NotAllowedError" || voiceError.name === "PermissionDeniedError");
      setError(t(permissionDenied
        ? "Microphone access was denied. Allow microphone access or type your question."
        : "Couldn't enable voice interruption. Check microphone access and try again."));
    }
  }

  function stopVoiceMode() {
    voiceModeRef.current = false;
    setVoiceMode(false);
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    stopVoiceInterruptionMonitor();
    stopListening();
    voiceSourceRef.current?.disconnect();
    voiceSourceRef.current = null;
    voiceAnalyserRef.current = null;
    voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
    voiceStreamRef.current = null;
    const audioContext = voiceAudioContextRef.current;
    voiceAudioContextRef.current = null;
    if (audioContext && audioContext.state !== "closed") void audioContext.close();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeaking(false);
  }

  function stopListening() {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const recognition = recognitionRef.current;
    if (recognition) {
      recognition.onresult = null;
      if (recognition.abort) recognition.abort();
      else recognition.stop();
    }
    recognitionRef.current = null;
    setListening(false);
  }

  function closeAssistant() {
    stopVoiceMode();
    setOpen(false);
  }

  const actions = { openWithPrompt };
  return <AssistantActionsContext.Provider value={enabled ? actions : null}>
    {children}
    {enabled && <div className="assistant-widget">
      {open && <section className="assistant-panel" aria-label={t("Sentinel AI assistant")} aria-live="polite">
        <header className="assistant-panel-header">
          <div><strong>{t("Sentinel AI")}</strong><span>{t(section)}</span></div>
          <div className="assistant-panel-actions">
            <button type="button" className="assistant-close" aria-label={t("Close assistant")} onClick={closeAssistant}>×</button>
          </div>
        </header>
        <div className="assistant-voice-controls">
          <span className="assistant-voice-controls-label">{t("Voice controls")}</span>
          <div className={`assistant-voice-controls-buttons ${voiceMode ? "voice-mode-active" : ""}`}>
            {!voiceMode && <button type="button" className={`assistant-voice-toggle ${voiceReplies ? "active" : ""}`} onClick={() => {
              setVoiceReplies((enabled) => {
                if (enabled && "speechSynthesis" in window) {
                  window.speechSynthesis.cancel();
                  setSpeaking(false);
                }
                return !enabled;
              });
            }} aria-pressed={voiceReplies}>{t(voiceReplies ? "Voice replies on" : "Voice replies off")}</button>}
            <button type="button" className={`assistant-voice-mode-toggle ${voiceMode ? "active" : ""}`} onClick={() => {
              if (voiceMode) stopVoiceMode();
              else void startVoiceMode();
            }} aria-pressed={voiceMode} disabled={busy && !voiceMode}>
              {t(voiceMode ? "Stop voice mode" : "Start voice mode")}
            </button>
          </div>
        </div>
        {voiceMode && <div className="assistant-voice-status" role="status">
          {t(listening ? "Listening for your reply..." : speaking ? "Speaking..." : busy ? "Thinking..." : "Voice mode is active")}
        </div>}
        <div className="assistant-messages" aria-live="polite">
          {messages.length === 0 && <div className="assistant-welcome">
            <p>{t("Ask a question about this section. I can explain findings and suggest practical next steps.")}</p>
            <div className="assistant-starters">{starterPrompts(section).map((prompt) => <button key={prompt} type="button" onClick={() => setDraft(prompt)}>{t(prompt)}</button>)}</div>
          </div>}
          {messages.map((message, index) => <div className={`assistant-message ${message.role}`} key={`${index}-${message.role}`}><span>{message.role === "user" ? t("You") : t("Sentinel AI")}</span><p>{message.content}</p></div>)}
          {busy && <div className="assistant-typing" role="status">{t("Thinking...")}</div>}
          {error && <div className="assistant-error" role="alert">{error}</div>}
        </div>
        <form className="assistant-composer" onSubmit={sendMessage}>
          <label className="visually-hidden" htmlFor="assistant-message">{t("Your question")}</label>
          <textarea id="assistant-message" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={4000} rows={2} placeholder={t("Ask Sentinel AI...")} onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }} />
          {!voiceMode && <button type="button" className={`assistant-mic-button ${listening ? "listening" : ""}`} onClick={listening ? stopListening : startListening} disabled={busy} aria-label={t(listening ? "Stop listening" : "Speak your question")} title={t(listening ? "Stop listening" : "Speak your question")}>
            {listening ? <span aria-hidden="true">■</span> : <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8"/></svg>}
          </button>}
          <button type="submit" disabled={busy || !draft.trim()} aria-label={t("Send message")}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-5 16-3-7-8-1Z"/><path d="m12 13 4-4"/></svg>
          </button>
        </form>
        <p className="assistant-disclaimer">{t("Voice input uses your browser's speech recognition and may be processed by its provider. Prompts and audit summaries are sent to Groq. Sentinel does not save chats. Avoid sharing secrets; AI can make mistakes.")}</p>
      </section>}
      <button type="button" className={`assistant-launcher ${open ? "active" : ""}`} onClick={open ? closeAssistant : () => setOpen(true)} aria-expanded={open} aria-label={t(open ? "Close Sentinel AI" : "Open Sentinel AI")}>
        {open ? <span aria-hidden="true">×</span> : <><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6a7.5 7.5 0 1 1 17-3.5Z"/><path d="M8 11h.01M12 11h.01M16 11h.01"/></svg><span>{t("Ask AI")}</span></>}
      </button>
    </div>}
  </AssistantActionsContext.Provider>;
}

export function AssistantPromptButton({ prompt, label }: { prompt: string; label: string }) {
  const actions = useContext(AssistantActionsContext);
  if (!actions) return null;
  return <button type="button" className="assistant-inline-trigger" onClick={() => actions.openWithPrompt(prompt)}>{label}</button>;
}
