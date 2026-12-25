"use client";

import {
  VOICE_LANGUAGE_OPTIONS,
  VOICE_UI_COPY,
  type VoiceLanguageMode,
} from "@/lib/voice-speech";
import { MicrophoneIcon, StopSquareIcon } from "./MicrophoneIcon";

interface VoiceOrderPanelProps {
  language: VoiceLanguageMode;
  supported: boolean;
  ttsSupported: boolean;
  listening: boolean;
  speaking: boolean;
  muted: boolean;
  transcript: string;
  voiceError: string | null;
  disabled?: boolean;
  onChangeLanguage: (lang: VoiceLanguageMode) => void;
  onStartListening: () => void;
  onStopListening: () => void;
  onCancelTranscript: () => void;
  onTranscriptChange: (next: string) => void;
  onSendTranscript: (text: string) => void;
  onToggleMute: () => void;
  onStopSpeaking: () => void;
}

const ORDERED_LANGUAGES: VoiceLanguageMode[] = ["hi-IN", "en-IN", "hinglish"];

export function VoiceOrderPanel({
  language,
  supported,
  ttsSupported,
  listening,
  speaking,
  muted,
  transcript,
  voiceError,
  disabled = false,
  onChangeLanguage,
  onStartListening,
  onStopListening,
  onCancelTranscript,
  onTranscriptChange,
  onSendTranscript,
  onToggleMute,
  onStopSpeaking,
}: VoiceOrderPanelProps) {
  const activeOption = VOICE_LANGUAGE_OPTIONS[language];
  const copy = VOICE_UI_COPY[language];

  return (
    <section
      aria-label="Voice Order Agent"
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4"
    >
      {/* 1. Prominent Language Selector FIRST at the TOP */}
      <div
        role="group"
        aria-label={copy.languageSelectorLabel}
        className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-orange-200 bg-orange-50/50 px-3.5 py-2.5"
      >
        <span className="text-xs font-semibold text-slate-800">
          {copy.languageSelectorLabel}:
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {ORDERED_LANGUAGES.map((key) => {
            const opt = VOICE_LANGUAGE_OPTIONS[key];
            const isSelected = language === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={isSelected}
                disabled={listening || disabled}
                onClick={() => onChangeLanguage(key)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  isSelected
                    ? "border-orange-600 bg-orange-600 text-white shadow-2xs"
                    : "border-slate-200 bg-white text-slate-700 hover:border-orange-300"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Localized Heading, Description, and Audio Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-semibold text-orange-700">
              {copy.badge}
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
              {activeOption.shortLabel}
            </span>
          </div>
          <h3 className="font-display mt-2 text-base font-semibold text-slate-900">
            {copy.heading}
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
            {copy.description}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {ttsSupported && (
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? copy.voiceOutputMuted : copy.voiceOutputOn}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                muted
                  ? "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                  : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
              }`}
            >
              {muted ? copy.voiceOutputMuted : copy.voiceOutputOn}
            </button>
          )}
          {speaking && (
            <button
              type="button"
              onClick={onStopSpeaking}
              className="rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100"
            >
              {copy.stopSpeaking}
            </button>
          )}
        </div>
      </div>

      {/* 3. Microphone CTA + Listening Status */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
        {supported ? (
          <button
            type="button"
            disabled={disabled}
            onClick={listening ? onStopListening : onStartListening}
            aria-label={listening ? copy.stopListening : copy.startVoiceOrder}
            className={`relative flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-2xs transition disabled:opacity-50 ${
              listening
                ? "bg-rose-600 text-white hover:bg-rose-700"
                : "bg-slate-900 text-white hover:bg-slate-800"
            }`}
          >
            {listening ? (
              <>
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 animate-ping rounded-full bg-white"
                />
                <StopSquareIcon className="h-3.5 w-3.5" />
                <span>{copy.stopListening}</span>
              </>
            ) : (
              <>
                <MicrophoneIcon className="h-4 w-4" />
                <span>{copy.startVoiceOrder}</span>
              </>
            )}
          </button>
        ) : (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {copy.unsupportedFallback}
          </div>
        )}

        <div className="min-w-0 flex-1 text-xs">
          <div className="font-medium text-slate-800">
            {listening
              ? copy.listeningStatus
              : speaking
                ? copy.speakingStatus
                : copy.readyStatus}
          </div>
          <div className="text-[11px] text-slate-500">{copy.safetyNote}</div>
        </div>
      </div>

      {voiceError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
        >
          {voiceError}
        </div>
      )}

      {/* 4. Recognized Speech Transcript + Send / Clear */}
      {(transcript || listening) && (
        <div className="rounded-xl border border-orange-200 bg-orange-50/40 p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-orange-800">
            <span>{copy.transcriptHeading}</span>
            {listening && (
              <span className="animate-pulse">{copy.liveCapturing}</span>
            )}
          </div>
          <textarea
            rows={2}
            aria-label={copy.transcriptHeading}
            value={transcript}
            onChange={(e) => onTranscriptChange(e.target.value)}
            placeholder={copy.transcriptPlaceholder}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-orange-500"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!transcript.trim() || disabled}
              onClick={() => onSendTranscript(transcript.trim())}
              className="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              {copy.sendToGenie}
            </button>
            <button
              type="button"
              onClick={onCancelTranscript}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              {copy.clear}
            </button>
          </div>
        </div>
      )}

      {/* 5. Example Voice Commands in Active Language */}
      <div>
        <div className="mb-1.5 text-[11px] font-medium text-slate-500">
          {copy.examplesHeading}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {copy.samplePhrases.map((phrase) => (
            <button
              key={phrase}
              type="button"
              disabled={disabled}
              onClick={() => onSendTranscript(phrase)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-orange-300 hover:bg-orange-50/60"
            >
              &ldquo;{phrase}&rdquo;
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
