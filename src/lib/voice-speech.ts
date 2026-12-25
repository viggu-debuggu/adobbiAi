export type VoiceLanguageMode = "hi-IN" | "en-IN" | "hinglish";

export interface VoiceLanguageOption {
  id: VoiceLanguageMode;
  label: string;
  shortLabel: string;
  recognitionLang: string;
  synthesisLang: string;
  samplePrompt: string;
}

export const VOICE_LANGUAGE_OPTIONS: Record<
  VoiceLanguageMode,
  VoiceLanguageOption
> = {
  "hi-IN": {
    id: "hi-IN",
    label: "हिंदी (भारत) – hi-IN",
    shortLabel: "hi-IN",
    recognitionLang: "hi-IN",
    synthesisLang: "hi-IN",
    samplePrompt: "मुझे एक मसाला डोसा और एक फिल्टर कॉफी चाहिए।",
  },
  "en-IN": {
    id: "en-IN",
    label: "English (India) – en-IN",
    shortLabel: "en-IN",
    recognitionLang: "en-IN",
    synthesisLang: "en-IN",
    samplePrompt: "I want two paneer biryanis under ₹500.",
  },
  hinglish: {
    id: "hinglish",
    label: "Hinglish – Mix",
    shortLabel: "Hinglish",
    recognitionLang: "en-IN",
    synthesisLang: "en-IN",
    samplePrompt: "Mujhe ek dosa aur filter coffee chahiye, kam teekha.",
  },
};

export interface VoiceUiStrings {
  badge: string;
  languageSelectorLabel: string;
  heading: string;
  description: string;
  startVoiceOrder: string;
  stopListening: string;
  voiceOutputOn: string;
  voiceOutputMuted: string;
  stopSpeaking: string;
  readyStatus: string;
  listeningStatus: string;
  speakingStatus: string;
  safetyNote: string;
  unsupportedFallback: string;
  transcriptHeading: string;
  liveCapturing: string;
  transcriptPlaceholder: string;
  sendToGenie: string;
  clear: string;
  examplesHeading: string;
  samplePhrases: string[];
  toolbarButton: string;
  toolbarListening: string;
  composerMicStartTitle: string;
  composerMicStopTitle: string;
  composerPlaceholder: string;
  composerPlaceholderListening: string;
  composerSend: string;
  composerSending: string;
  confirmRequiredLabel: string;
  highValueConfirmHint: string;
  confirmHint: string;
  confirmButton: string;
  approveHighValueButton: string;
  confirmMessage: string;
  approveHighValueMessage: string;
  dismissLabel: string;
  micStartFailed: string;
}

export const VOICE_UI_COPY: Record<VoiceLanguageMode, VoiceUiStrings> = {
  "hi-IN": {
    badge: "आवाज़ ऑर्डर एजेंट",
    languageSelectorLabel: "आवाज़ की भाषा चुनें",
    heading: "आवाज़ से अपना ऑर्डर दें",
    description:
      "हिंदी में बोलकर अपना खाना ऑर्डर करें। Genie आपकी बात समझकर सही रेस्टोरेंट और डिश खोजेगा।",
    startVoiceOrder: "बोलना शुरू करें",
    stopListening: "सुनना बंद करें",
    voiceOutputOn: "आवाज़ चालू है",
    voiceOutputMuted: "आवाज़ बंद है",
    stopSpeaking: "बोलना रोकें",
    readyStatus: "तैयार है। अपना ऑर्डर बोलें।",
    listeningStatus: "सुन रहे हैं... अब हिंदी में अपना ऑर्डर बोलें।",
    speakingStatus: "Genie आपका जवाब सुना रहा है...",
    safetyNote:
      "आवाज़ से ऑर्डर करने पर भी प्रीव्यू, डायट, एलर्जी और ₹2,000 से अधिक की दोहरी पुष्टि लागू रहती है।",
    unsupportedFallback:
      "इस ब्राउज़र में हिंदी वॉइस पहचान उपलब्ध नहीं है। आप नीचे लिखकर आसानी से ऑर्डर कर सकते हैं।",
    transcriptHeading: "आपका पहचाना गया संदेश",
    liveCapturing: "सीधे सुना जा रहा है...",
    transcriptPlaceholder: "आपकी आवाज़ यहाँ दिखाई देगी...",
    sendToGenie: "Genie को भेजें",
    clear: "साफ़ करें",
    examplesHeading: "बोलकर या चुनकर आज़माएँ:",
    samplePhrases: [
      "मुझे एक मसाला डोसा और एक फिल्टर कॉफी चाहिए।",
      "मुझे दो पनीर बिरयानी चाहिए।",
      "बिना प्याज़ का शाकाहारी खाना ₹300 के अंदर दिखाओ।",
      "बिरयानी को थोड़ा कम तीखा कर दो।",
      "मेरी कार्ट में अभी क्या है?",
    ],
    toolbarButton: "आवाज़ ऑर्डर",
    toolbarListening: "सुन रहे हैं...",
    composerMicStartTitle: "हिंदी में बोलने के लिए माइक चालू करें (hi-IN)",
    composerMicStopTitle: "सुनना बंद करें",
    composerPlaceholder: "हिंदी में बोलें या अपना ऑर्डर लिखें...",
    composerPlaceholderListening: "हिंदी में सुन रहे हैं (hi-IN)...",
    composerSend: "भेजें",
    composerSending: "भेज रहे हैं...",
    confirmRequiredLabel: "ऑर्डर की पुष्टि ज़रूरी है",
    highValueConfirmHint:
      "₹2,000 से अधिक के ऑर्डर के लिए चैट में दूसरी स्पष्ट पुष्टि आवश्यक है।",
    confirmHint: "ऑर्डर देने के लिए कृपया चैट में स्पष्ट पुष्टि करें।",
    confirmButton: "ऑर्डर पक्का करें",
    approveHighValueButton: "₹2,000+ ऑर्डर स्वीकृत करें",
    confirmMessage: "हाँ, ऑर्डर पक्का करें।",
    approveHighValueMessage: "हाँ, मैं यह उच्च-मूल्य ऑर्डर पक्का करता हूँ।",
    dismissLabel: "हटाएँ",
    micStartFailed:
      "माइक्रोफ़ोन शुरू नहीं हो सका। कृपया ब्राउज़र अनुमति जाँचें या नीचे लिखकर ऑर्डर करें।",
  },
  "en-IN": {
    badge: "Voice Order Agent",
    languageSelectorLabel: "Select voice language",
    heading: "Speak naturally to build your safe order",
    description:
      "Speak your meal request in Indian English. Genie checks open restaurants, backend dietary rules, and allergens before adding items.",
    startVoiceOrder: "Start Voice Order",
    stopListening: "Stop Listening",
    voiceOutputOn: "Voice Output: On",
    voiceOutputMuted: "Voice Output: Muted",
    stopSpeaking: "Stop Speaking",
    readyStatus: "Ready (en-IN). Speak your order when ready.",
    listeningStatus: "Listening (en-IN)... Speak your order now.",
    speakingStatus: "Genie is speaking your order summary...",
    safetyNote:
      "Voice confirmation obeys identical order preview, diet, allergen, and > ₹2,000 double-confirmation safeguards.",
    unsupportedFallback:
      "Browser Speech Recognition is not available here. You can still type your order in the text box below.",
    transcriptHeading: "Recognized Speech Transcript",
    liveCapturing: "Capturing live...",
    transcriptPlaceholder: "Listening for speech...",
    sendToGenie: "Send to Genie",
    clear: "Clear",
    examplesHeading: "Try saying or selecting:",
    samplePhrases: [
      "I want two paneer biryanis.",
      "Find spicy veg food under ₹300.",
      "Make the biryani less spicy.",
      "Show me cheaper alternatives.",
      "What is in my cart?",
    ],
    toolbarButton: "Voice Order",
    toolbarListening: "Listening...",
    composerMicStartTitle: "Start voice input (en-IN)",
    composerMicStopTitle: "Stop recording",
    composerPlaceholder: "Speak or type in English (India)...",
    composerPlaceholderListening: "Listening (en-IN)...",
    composerSend: "Send",
    composerSending: "Sending...",
    confirmRequiredLabel: "Order confirmation required",
    highValueConfirmHint:
      "Orders above ₹2,000 require explicit double approval before placing.",
    confirmHint: "Reply explicitly in chat to place this order.",
    confirmButton: "Confirm via chat",
    approveHighValueButton: "Approve > ₹2,000 order",
    confirmMessage: "Yes, place the order.",
    approveHighValueMessage: "Yes, I approve placing this high-value order.",
    dismissLabel: "Dismiss",
    micStartFailed:
      "Unable to start microphone capture. Check microphone permissions or type below.",
  },
  hinglish: {
    badge: "Voice Order Agent (Hinglish)",
    languageSelectorLabel: "Voice language chunein",
    heading: "Hinglish mein bolkar apna order banayein",
    description:
      "Apni pasand ke hisaab se Hindi-English mix mein bolein. Genie open restaurants, diet aur allergen rules verify karke items add karega.",
    startVoiceOrder: "Bolna Shuru Karein",
    stopListening: "Listening Band Karein",
    voiceOutputOn: "Voice Output: On",
    voiceOutputMuted: "Voice Output: Muted",
    stopSpeaking: "Bolna Rokein",
    readyStatus: "Ready hai. Apna Hinglish order bolein.",
    listeningStatus: "Sun rahe hain (Hinglish)... Ab apna order bolein.",
    speakingStatus: "Genie aapka summary suna raha hai...",
    safetyNote:
      "Voice order par bhi preview, diet, allergens aur > ₹2,000 double confirmation rules laagu hote hain.",
    unsupportedFallback:
      "Is browser mein speech recognition support nahi hai. Aap neeche text box mein type karke order kar sakte hain.",
    transcriptHeading: "Recognized Voice Transcript",
    liveCapturing: "Live sun rahe hain...",
    transcriptPlaceholder: "Bolne ki pratiksha hai...",
    sendToGenie: "Genie ko Bhejein",
    clear: "Clear",
    examplesHeading: "Yeh bolkar ya click karke try karein:",
    samplePhrases: [
      "Mujhe ek dosa aur filter coffee chahiye.",
      "Ek veg burger add karo, but no onion.",
      "Biryani ko thoda kam teekha kar do.",
      "300 ke andar kuch veg options dikhao.",
      "Mere cart mein kya hai?",
    ],
    toolbarButton: "Voice Order",
    toolbarListening: "Sun rahe hain...",
    composerMicStartTitle: "Hinglish voice input shuru karein",
    composerMicStopTitle: "Recording rokein",
    composerPlaceholder: "Hinglish mein bolein ya type karein...",
    composerPlaceholderListening: "Listening (Hinglish)...",
    composerSend: "Send",
    composerSending: "Sending...",
    confirmRequiredLabel: "Order confirmation zaroori hai",
    highValueConfirmHint:
      "₹2,000 se zyada ke orders ke liye chat mein double approval zaroori hai.",
    confirmHint: "Order place karne ke liye chat mein explicit confirm karein.",
    confirmButton: "Order Confirm Karein",
    approveHighValueButton: "₹2,000+ Order Approve Karein",
    confirmMessage: "Haan order confirm karo.",
    approveHighValueMessage: "Haan, main yeh ₹2,000+ order approve karta hoon.",
    dismissLabel: "Dismiss",
    micStartFailed:
      "Microphone start nahi ho paya. Browser permission check karein ya neeche type karein.",
  },
};

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

export interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.speechSynthesis !== "undefined" &&
    typeof window.SpeechSynthesisUtterance !== "undefined"
  );
}

export function mapSpeechErrorMessage(
  errorCode: string,
  language: VoiceLanguageMode = "hi-IN"
): string {
  if (language === "hi-IN") {
    switch (errorCode) {
      case "not-allowed":
      case "service-not-allowed":
        return "माइक्रोफ़ोन की अनुमति नहीं मिली। ब्राउज़र सेटिंग से माइक की अनुमति दें या नीचे लिखकर ऑर्डर करें।";
      case "audio-capture":
        return "इस डिवाइस में माइक्रोफ़ोन नहीं मिला। आप नीचे लिखकर भी अपना ऑर्डर दे सकते हैं।";
      case "no-speech":
        return "कोई आवाज़ सुनाई नहीं दी। कृपया फिर से बोलना शुरू करें या नीचे टाइप करें।";
      case "network":
        return "स्पीच पहचान नेटवर्क में समस्या आई। इंटरनेट कनेक्शन जाँचें या टेक्स्ट बॉक्स का उपयोग करें।";
      case "aborted":
        return "वॉइस रिकॉर्डिंग रोक दी गई।";
      default:
        return "वॉइस पहचान पूरी नहीं हो सकी। कृपया दोबारा प्रयास करें या नीचे टाइप करें।";
    }
  }

  switch (errorCode) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission was denied. Allow microphone access in browser settings or type your order below.";
    case "audio-capture":
      return "No microphone was detected on this device. You can still type your order below.";
    case "no-speech":
      return "No speech detected. Tap the microphone again and speak clearly, or type your request.";
    case "network":
      return "Speech recognition network error occurred. Check your connection or use text input.";
    case "aborted":
      return "Voice capture stopped.";
    default:
      return "Voice recognition could not complete. Please try again or type your message.";
  }
}

/**
 * Strips Markdown tokens and verbose formatting so spoken responses sound clear and concise.
 */
export function formatSpokenResponseSummary(markdownText: string): string {
  const plain = markdownText
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!plain) return "";
  if (plain.length <= 280) return plain;

  const sentences = plain.split(/(?<=[.!?।])\s+/);
  let acc = "";
  for (const s of sentences) {
    if ((acc + " " + s).trim().length > 260) break;
    acc = (acc + " " + s).trim();
  }
  return acc || `${plain.slice(0, 260).trim()}...`;
}

export function speakText(
  text: string,
  lang: string,
  options?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: () => void;
  }
): boolean {
  if (!isSpeechSynthesisSupported()) return false;
  const clean = formatSpokenResponseSummary(text);
  if (!clean) return false;

  try {
    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(clean);
    utterance.lang = lang;
    utterance.rate = 1.0;
    utterance.onstart = () => options?.onStart?.();
    utterance.onend = () => options?.onEnd?.();
    utterance.onerror = () => options?.onError?.();
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    options?.onError?.();
    return false;
  }
}

export function stopSpeaking(): void {
  if (
    typeof window !== "undefined" &&
    typeof window.speechSynthesis !== "undefined"
  ) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser synthesis stop errors cleanly
    }
  }
}
