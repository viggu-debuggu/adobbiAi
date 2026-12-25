"use client";

import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import type { PreviewState, ToolTraceEntry } from "@/agent/types";
import {
  extractMenuPreviewDishes,
  fetchContextualSuggestionsApi,
  formatToolDisplayName,
  summarizeToolPayload,
  type ToolActivityItem,
  type UiCart,
  type UiContextualSuggestions,
  type UiMessage,
  type UiOrderPreview,
  type UiUser,
} from "@/lib/frontend-api";
import {
  getSpeechRecognitionConstructor,
  isSpeechSynthesisSupported,
  mapSpeechErrorMessage,
  speakText,
  stopSpeaking,
  VOICE_LANGUAGE_OPTIONS,
  VOICE_UI_COPY,
  type SpeechRecognitionInstance,
  type VoiceLanguageMode,
} from "@/lib/voice-speech";
import { ChatMessageContent } from "./ChatMessageContent";
import { MicrophoneIcon, StopSquareIcon } from "./MicrophoneIcon";
import { ToolActivityTimeline } from "./ToolActivityTimeline";
import { VoiceOrderPanel } from "./VoiceOrderPanel";

interface ChatWorkspaceProps {
  user: UiUser;
  conversationTitle: string | null;
  messages: UiMessage[];
  loadingHistory: boolean;
  isStreaming: boolean;
  streamingText: string;
  streamingStatus: string | null;
  streamingTools: ToolActivityItem[];
  chatError: string | null;
  orderNotice?: { type: "success" | "error"; message: string } | null;
  canRetry: boolean;
  cart: UiCart | null;
  pendingPreview: PreviewState | null;
  manualPreview: UiOrderPreview | null;
  voiceLanguage?: VoiceLanguageMode;
  activeModal?: "split" | "nutrition" | "taste" | "compare" | null;
  unreadNotificationsCount?: number;
  onChangeVoiceLanguage?: (lang: VoiceLanguageMode) => void;
  onOpenNotifications?: () => void;
  onOpenSplitBill?: () => void;
  onOpenNutrition?: () => void;
  onOpenTasteProfile?: () => void;
  onOpenCompareDishes?: () => void;
  onSendMessage: (text: string, language?: VoiceLanguageMode) => void;
  onRetryLast: () => void;
  onDismissOrderNotice?: () => void;
  onOpenMobileSidebar: () => void;
  onOpenMobileCart: () => void;
}

function traceToActivityItems(trace?: ToolTraceEntry[]): ToolActivityItem[] {
  if (!trace || trace.length === 0) return [];
  return trace.map((entry, index) => ({
    id: `hist-${index}-${entry.tool}`,
    tool: entry.tool,
    label: formatToolDisplayName(entry.tool),
    status: entry.ok ? "success" : "error",
    summary: summarizeToolPayload(entry.tool, entry.resultSummary),
    errorMessage: entry.ok
      ? undefined
      : summarizeToolPayload(entry.tool, entry.resultSummary) ??
        entry.errorCode,
    menuDishes: entry.ok
      ? extractMenuPreviewDishes(entry.tool, entry.resultSummary)
      : undefined,
  }));
}

export function ChatWorkspace({
  user,
  conversationTitle,
  messages,
  loadingHistory,
  isStreaming,
  streamingText,
  streamingStatus,
  streamingTools,
  chatError,
  orderNotice,
  canRetry,
  cart,
  pendingPreview,
  manualPreview,
  voiceLanguage: controlledLanguage,
  activeModal = null,
  unreadNotificationsCount = 0,
  onChangeVoiceLanguage,
  onOpenNotifications,
  onOpenSplitBill,
  onOpenNutrition,
  onOpenTasteProfile,
  onOpenCompareDishes,
  onSendMessage,
  onRetryLast,
  onDismissOrderNotice,
  onOpenMobileSidebar,
  onOpenMobileCart,
}: ChatWorkspaceProps) {
  const [draft, setDraft] = useState("");
  const [uncontrolledLanguage, setUncontrolledLanguage] =
    useState<VoiceLanguageMode>("hi-IN");
  const voiceLanguage = controlledLanguage ?? uncontrolledLanguage;
  const copy = VOICE_UI_COPY[voiceLanguage];

  function handleLanguageSelect(next: VoiceLanguageMode) {
    setVoiceError(null);
    if (onChangeVoiceLanguage) {
      onChangeVoiceLanguage(next);
    } else {
      setUncontrolledLanguage(next);
    }
  }
  const [voicePanelExpanded, setVoicePanelExpanded] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [ttsSupported, setTtsSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [contextualOpen, setContextualOpen] = useState(false);
  const [contextualLoading, setContextualLoading] = useState(false);
  const [contextualData, setContextualData] =
    useState<UiContextualSuggestions | null>(null);
  const [contextualError, setContextualError] = useState<string | null>(null);

  async function handleToggleContextualPicks() {
    if (contextualOpen) {
      setContextualOpen(false);
      return;
    }
    setContextualOpen(true);
    setContextualLoading(true);
    setContextualError(null);
    try {
      const tz =
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : "Asia/Kolkata";
      const data = await fetchContextualSuggestionsApi({
        city: user.city,
        timeZone: tz,
      });
      setContextualData(data);
    } catch {
      setContextualError("Could not load meal-time suggestions right now.");
    } finally {
      setContextualLoading(false);
    }
  }
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const endOfMessagesRef = useRef<HTMLDivElement | null>(null);
  const voicePanelSectionRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const lastWasStreamingRef = useRef(false);
  const lastSpokenMessageIdRef = useRef<string | null>(null);
  const voiceInitiatedTurnRef = useRef(false);

  useEffect(() => {
    setSpeechSupported(Boolean(getSpeechRecognitionConstructor()));
    setTtsSupported(isSpeechSynthesisSupported());
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore cleanup errors
      }
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    endOfMessagesRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }, [messages.length, streamingText, isStreaming]);

  useEffect(() => {
    const justFinished = lastWasStreamingRef.current && !isStreaming;
    lastWasStreamingRef.current = isStreaming;

    if (!justFinished || voiceMuted || !voiceInitiatedTurnRef.current) return;
    const latestAssistant = [...messages]
      .reverse()
      .find((m) => m.role === "assistant");
    if (!latestAssistant || latestAssistant.id === lastSpokenMessageIdRef.current) {
      return;
    }

    lastSpokenMessageIdRef.current = latestAssistant.id;
    voiceInitiatedTurnRef.current = false;
    const langOpt = VOICE_LANGUAGE_OPTIONS[voiceLanguage];
    speakText(latestAssistant.content, langOpt.synthesisLang, {
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
      onError: () => setSpeaking(false),
    });
  }, [isStreaming, messages, voiceLanguage, voiceMuted]);

  function startVoiceCapture() {
    setVoiceError(null);
    stopSpeaking();
    setSpeaking(false);

    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      setSpeechSupported(false);
      setVoiceError(copy.unsupportedFallback);
      return;
    }

    try {
      recognitionRef.current?.abort();
    } catch {
      // Safe reset before new session
    }

    try {
      const recognition = new RecognitionCtor();
      recognition.lang = VOICE_LANGUAGE_OPTIONS[voiceLanguage].recognitionLang;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setListening(true);
        setVoiceError(null);
      };

      recognition.onresult = (event) => {
        let combined = "";
        for (let i = 0; i < event.results.length; i++) {
          const segment = event.results[i]?.[0]?.transcript ?? "";
          combined += (combined ? " " : "") + segment;
        }
        const trimmed = combined.trim();
        setVoiceTranscript(trimmed);
        setDraft(trimmed);
      };

      recognition.onerror = (event) => {
        setListening(false);
        setVoiceError(mapSpeechErrorMessage(event.error, voiceLanguage));
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setListening(false);
      setVoiceError(copy.micStartFailed);
    }
  }

  function stopVoiceCapture() {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop failures cleanly
    }
    setListening(false);
  }

  function sendVoiceTranscript(text: string) {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;
    stopVoiceCapture();
    voiceInitiatedTurnRef.current = true;
    setVoiceTranscript("");
    setDraft("");
    setVoiceError(null);
    onSendMessage(trimmed, voiceLanguage);
  }

  function toggleVoiceMute() {
    setVoiceMuted((prev) => {
      const next = !prev;
      if (next) {
        stopSpeaking();
        setSpeaking(false);
      }
      return next;
    });
  }

  const suggestions = [
    `Find spicy ${user.diet === "nonveg" ? "food" : `${user.diet} food`} under ₹300 in ${user.city}`,
    `Show restaurants arriving within 30 minutes`,
    user.allergens.length > 0
      ? `Suggest safe dishes without ${user.allergens.join(", ")}`
      : `Show highly rated biryani restaurants`,
    `Show my current cart`,
  ];

  const activePreviewAmount =
    pendingPreview?.totalAmount ?? manualPreview?.total ?? null;
  const isHighValue =
    (activePreviewAmount != null && activePreviewAmount > 2000) ||
    Boolean(pendingPreview?.requiresDoubleCheck) ||
    Boolean(manualPreview?.requiresDoubleCheck);
  const needsConfirmationInChat = Boolean(pendingPreview || manualPreview);

  function submitCurrentDraft() {
    const trimmed = draft.trim();
    if (!trimmed || isStreaming) return;
    setDraft("");
    onSendMessage(trimmed, voiceLanguage);
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    submitCurrentDraft();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitCurrentDraft();
    }
  }

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            aria-label="Open conversations menu"
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 lg:hidden"
          >
            Menu
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-slate-900">
              {conversationTitle || "Genie Ordering Assistant"}
            </h1>
            <p className="truncate text-[11px] text-slate-500">
              Enforcing {user.diet} profile · {user.city}
              {user.allergens.length > 0
                ? ` · avoiding ${user.allergens.join(", ")}`
                : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label="Notifications"
              className="relative inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5"
                aria-hidden="true"
              >
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {unreadNotificationsCount > 0 && (
                <span
                  data-testid="unread-notifications-badge"
                  className="rounded-full bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white tabular-nums"
                >
                  {unreadNotificationsCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenMobileCart}
            aria-label="Open cart drawer"
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 xl:hidden"
          >
            Cart ({cart?.itemCount ?? 0})
            {cart && cart.total > 0 ? ` · ₹${cart.total}` : ""}
          </button>
        </div>
      </header>

      <nav
        aria-label="Smart food features"
        className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50/80 px-4 py-2"
      >
        <button
          type="button"
          aria-pressed={
            activeModal == null &&
            (listening || voicePanelExpanded || messages.length === 0)
          }
          onClick={() => {
            if (messages.length > 0) {
              setVoicePanelExpanded((prev) => !prev);
            } else {
              voicePanelSectionRef.current?.scrollIntoView?.({
                behavior: "smooth",
                block: "nearest",
              });
            }
          }}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
            listening
              ? "border-rose-500 bg-rose-600 text-white shadow-2xs"
              : activeModal == null &&
                  (voicePanelExpanded || messages.length === 0)
                ? "border-orange-600 bg-orange-600 text-white shadow-2xs"
                : "border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100/80"
          }`}
        >
          <MicrophoneIcon className="h-3.5 w-3.5 shrink-0" />
          <span>{listening ? copy.toolbarListening : copy.toolbarButton}</span>
        </button>
        {onOpenSplitBill && (
          <button
            type="button"
            aria-pressed={activeModal === "split"}
            onClick={onOpenSplitBill}
            className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
              activeModal === "split"
                ? "border-orange-500 bg-orange-50 text-orange-700"
                : "border-slate-200 bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700"
            }`}
          >
            Split Bill
          </button>
        )}
        {onOpenNutrition && (
          <button
            type="button"
            aria-pressed={activeModal === "nutrition"}
            onClick={onOpenNutrition}
            className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
              activeModal === "nutrition"
                ? "border-orange-500 bg-orange-50 text-orange-700"
                : "border-slate-200 bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700"
            }`}
          >
            Nutrition
          </button>
        )}
        {onOpenTasteProfile && (
          <button
            type="button"
            aria-pressed={activeModal === "taste"}
            onClick={onOpenTasteProfile}
            className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
              activeModal === "taste"
                ? "border-orange-500 bg-orange-50 text-orange-700"
                : "border-slate-200 bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700"
            }`}
          >
            My Taste Profile
          </button>
        )}
        {onOpenCompareDishes && (
          <button
            type="button"
            aria-pressed={activeModal === "compare"}
            onClick={onOpenCompareDishes}
            className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
              activeModal === "compare"
                ? "border-orange-500 bg-orange-50 text-orange-700"
                : "border-slate-200 bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700"
            }`}
          >
            Compare Dishes
          </button>
        )}
      </nav>

      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-2xl space-y-4">
          {loadingHistory ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              Loading conversation history...
            </div>
          ) : messages.length === 0 && !isStreaming ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
                <div className="inline-flex rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-700">
                  Dietary-Safe Assistant
                </div>
                <h2 className="font-display mt-3 text-xl font-semibold tracking-tight text-slate-900">
                  Hi {user.fullName || "there"}, what would you like to order in{" "}
                  {user.city}?
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  Tell me what you are craving. I check open restaurants, live
                  preparation and travel ETAs, and your{" "}
                  <span className="font-medium text-slate-800">{user.diet}</span>{" "}
                  and allergen preferences on the backend before adding anything.
                </p>

                <div className="mt-5 grid gap-2 sm:grid-cols-2">
                  {suggestions.map((promptText) => (
                    <button
                      key={promptText}
                      type="button"
                      onClick={() => onSendMessage(promptText)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:border-orange-300 hover:bg-orange-50/50 hover:text-slate-900"
                    >
                      {promptText}
                    </button>
                  ))}
                </div>

                <div className="mt-4 border-t border-slate-100 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-500">
                      Need inspiration for this time of day?
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleToggleContextualPicks()}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700"
                    >
                      {contextualOpen
                        ? "Hide Time & Weather Picks"
                        : "Time & Weather Picks"}
                    </button>
                  </div>

                  {contextualOpen && (
                    <div
                      aria-label="Time and weather safe picks"
                      className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-2.5"
                    >
                      {contextualLoading ? (
                        <p className="text-slate-500">
                          Checking meal window &amp; safe picks...
                        </p>
                      ) : contextualError ? (
                        <p className="text-rose-700">{contextualError}</p>
                      ) : contextualData ? (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {contextualData.mealSlotLabel} ({user.city})
                            </span>
                            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">
                              {contextualData.weather.available
                                ? `${contextualData.weather.conditionLabel}${
                                    contextualData.weather.temperatureC != null
                                      ? ` · ${contextualData.weather.temperatureC}°C`
                                      : ""
                                  }`
                                : "Live weather unavailable"}
                            </span>
                          </div>
                          {contextualData.suggestions.length === 0 ? (
                            <p className="text-[11px] text-slate-500">
                              No matching open dishes found right now for your{" "}
                              {user.diet} and allergen constraints.
                            </p>
                          ) : (
                            <div className="grid gap-2 sm:grid-cols-2">
                              {contextualData.suggestions.slice(0, 4).map((s) => (
                                <button
                                  key={s.dishId}
                                  type="button"
                                  onClick={() =>
                                    onSendMessage(
                                      `Order 1 ${s.name} from ${s.restaurantName}`
                                    )
                                  }
                                  className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white p-2 text-left hover:border-orange-300"
                                >
                                  <img
                                    src={s.imageUrl}
                                    alt={s.name}
                                    className="h-10 w-10 shrink-0 rounded-md object-cover bg-slate-100"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate font-semibold text-slate-900">
                                      {s.name}
                                    </div>
                                    <div className="truncate text-[10px] text-slate-500">
                                      {s.restaurantName} · ₹{s.price} · {s.reasonTag}
                                    </div>
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                          <p className="text-[10px] text-slate-500">
                            {contextualData.disclaimer}
                          </p>
                        </>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>

              <div ref={voicePanelSectionRef}>
                <VoiceOrderPanel
                  language={voiceLanguage}
                  supported={speechSupported}
                  ttsSupported={ttsSupported}
                  listening={listening}
                  speaking={speaking}
                  muted={voiceMuted}
                  transcript={voiceTranscript}
                  voiceError={voiceError}
                  disabled={isStreaming}
                  onChangeLanguage={handleLanguageSelect}
                  onStartListening={startVoiceCapture}
                  onStopListening={stopVoiceCapture}
                  onCancelTranscript={() => {
                    stopVoiceCapture();
                    setVoiceTranscript("");
                    setDraft("");
                  }}
                  onTranscriptChange={(next) => {
                    setVoiceTranscript(next);
                    setDraft(next);
                  }}
                  onSendTranscript={sendVoiceTranscript}
                  onToggleMute={toggleVoiceMute}
                  onStopSpeaking={() => {
                    stopSpeaking();
                    setSpeaking(false);
                  }}
                />
              </div>
            </div>
          ) : null}

          {messages.length > 0 && voicePanelExpanded && (
            <div ref={voicePanelSectionRef}>
              <VoiceOrderPanel
              language={voiceLanguage}
              supported={speechSupported}
              ttsSupported={ttsSupported}
              listening={listening}
              speaking={speaking}
              muted={voiceMuted}
              transcript={voiceTranscript}
              voiceError={voiceError}
              disabled={isStreaming}
              onChangeLanguage={handleLanguageSelect}
              onStartListening={startVoiceCapture}
              onStopListening={stopVoiceCapture}
              onCancelTranscript={() => {
                stopVoiceCapture();
                setVoiceTranscript("");
                setDraft("");
              }}
              onTranscriptChange={(next) => {
                setVoiceTranscript(next);
                setDraft(next);
              }}
              onSendTranscript={sendVoiceTranscript}
              onToggleMute={toggleVoiceMute}
              onStopSpeaking={() => {
                stopSpeaking();
                setSpeaking(false);
              }}
              />
            </div>
          )}

          {messages.map((msg) => {
            const isUser = msg.role === "user";
            const tools = traceToActivityItems(msg.toolTrace);
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
              >
                {isUser ? (
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 px-4 py-2.5 text-sm text-white shadow-2xs">
                    {msg.content}
                  </div>
                ) : (
                  <div className="w-full max-w-[92%] space-y-2">
                    {tools.length > 0 && <ToolActivityTimeline items={tools} />}
                    <div className="rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3.5 shadow-2xs">
                      <ChatMessageContent content={msg.content} />
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {isStreaming && (
            <div className="flex flex-col items-start">
              <div className="w-full max-w-[92%] space-y-2">
                <ToolActivityTimeline
                  items={streamingTools}
                  statusText={streamingStatus || "Working..."}
                />
                {streamingText && (
                  <div className="rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3.5 shadow-2xs">
                    <ChatMessageContent content={streamingText} />
                  </div>
                )}
              </div>
            </div>
          )}

          {chatError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
            >
              <span>{chatError}</span>
              {canRetry && !isStreaming && (
                <button
                  type="button"
                  onClick={onRetryLast}
                  className="rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {orderNotice && (
            <div
              role="status"
              className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs ${
                orderNotice.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-800"
              }`}
            >
              <span>{orderNotice.message}</span>
              {onDismissOrderNotice && (
                <button
                  type="button"
                  onClick={onDismissOrderNotice}
                  className="text-[11px] font-semibold opacity-75 hover:opacity-100"
                >
                  Dismiss
                </button>
              )}
            </div>
          )}
          <div ref={endOfMessagesRef} />
        </div>
      </div>

      <div className="border-t border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto max-w-2xl space-y-2.5">
          {needsConfirmationInChat && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-200 bg-orange-50/70 px-3.5 py-2 text-xs">
              <div className="text-slate-800">
                <span className="font-semibold">
                  {copy.confirmRequiredLabel}
                  {activePreviewAmount != null ? ` (₹${activePreviewAmount})` : ""}
                  :
                </span>{" "}
                {isHighValue ? copy.highValueConfirmHint : copy.confirmHint}
              </div>
              <button
                type="button"
                disabled={isStreaming}
                onClick={() =>
                  onSendMessage(
                    pendingPreview?.highValuePrompted &&
                      !pendingPreview?.highValueConfirmed
                      ? copy.approveHighValueMessage
                      : copy.confirmMessage,
                    voiceLanguage
                  )
                }
                className="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
              >
                {pendingPreview?.highValuePrompted &&
                !pendingPreview?.highValueConfirmed
                  ? copy.approveHighValueButton
                  : copy.confirmButton}
              </button>
            </div>
          )}

          {voiceError && !voicePanelExpanded && messages.length > 0 && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700"
            >
              <span>{voiceError}</span>
              <button
                type="button"
                onClick={() => setVoiceError(null)}
                className="text-[11px] font-semibold opacity-75 hover:opacity-100"
              >
                {copy.dismissLabel}
              </button>
            </div>
          )}

          <form onSubmit={handleFormSubmit} className="flex items-end gap-2">
            <button
              type="button"
              disabled={isStreaming}
              onClick={listening ? stopVoiceCapture : startVoiceCapture}
              aria-label={listening ? copy.stopListening : copy.startVoiceOrder}
              title={
                speechSupported
                  ? listening
                    ? copy.composerMicStopTitle
                    : copy.composerMicStartTitle
                  : copy.unsupportedFallback
              }
              className={`flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border transition disabled:opacity-50 ${
                listening
                  ? "border-rose-300 bg-rose-600 text-white hover:bg-rose-700 animate-pulse"
                  : "border-slate-300 bg-white text-slate-700 hover:border-orange-400 hover:bg-orange-50 hover:text-orange-700"
              }`}
            >
              {listening ? (
                <StopSquareIcon className="h-4 w-4" />
              ) : (
                <MicrophoneIcon className="h-5 w-5" />
              )}
            </button>

            {ttsSupported && (
              <button
                type="button"
                onClick={toggleVoiceMute}
                aria-label={
                  voiceMuted ? copy.voiceOutputMuted : copy.voiceOutputOn
                }
                title={
                  voiceMuted
                    ? copy.voiceOutputMuted
                    : copy.voiceOutputOn
                }
                className={`h-[42px] shrink-0 rounded-xl border px-2.5 text-xs font-medium transition ${
                  voiceMuted
                    ? "border-slate-200 bg-slate-100 text-slate-500"
                    : "border-emerald-200 bg-emerald-50 text-emerald-700"
                }`}
              >
                {voiceMuted ? copy.voiceOutputMuted : copy.voiceOutputOn}
              </button>
            )}

            <label htmlFor="chat-message-input" className="sr-only">
              Message Genie
            </label>
            <textarea
              id="chat-message-input"
              rows={1}
              value={draft}
              disabled={isStreaming}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                listening
                  ? copy.composerPlaceholderListening
                  : copy.composerPlaceholder
              }
              className="max-h-32 min-h-[42px] flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={isStreaming || !draft.trim()}
              className="rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isStreaming ? copy.composerSending : copy.composerSend}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
