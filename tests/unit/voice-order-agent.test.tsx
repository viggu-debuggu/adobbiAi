// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatWorkspace } from "@/components/ChatWorkspace";
import {
  extractIntentSignals,
  isExplicitOrderConfirmation,
} from "@/agent/intent-parser";
import { enforceAgentToolGuardrails } from "@/agent/guardrails";
import type { ConversationAgentState } from "@/agent/types";
import { formatSpokenResponseSummary } from "@/lib/voice-speech";

const sampleUser = {
  id: "u-voice-1",
  email: "voice@example.com",
  isEvalUser: false,
  fullName: "Asha Rao",
  city: "Bengaluru",
  diet: "veg" as const,
  allergens: ["peanut"],
  budget: 600,
  budgetLimit: 600,
  deliveryAddress: "12 MG Road, Bengaluru",
};

class MockSpeechRecognition {
  static latest: MockSpeechRecognition | null = null;
  lang = "en-IN";
  continuous = false;
  interimResults = true;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  stopped = false;
  aborted = false;

  constructor() {
    MockSpeechRecognition.latest = this;
  }

  start() {
    this.onstart?.();
  }

  stop() {
    this.stopped = true;
    this.onend?.();
  }

  abort() {
    this.aborted = true;
  }

  emitTranscript(text: string, isFinal = true) {
    this.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: {
          isFinal,
          length: 1,
          0: { transcript: text, confidence: 0.94 },
        },
      },
    });
  }

  emitError(error: string) {
    this.onerror?.({ error });
    this.onend?.();
  }
}

describe("Voice Order Agent UI, NLU & Safeguards", () => {
  const originalSpeech = (window as unknown as Record<string, unknown>)
    .SpeechRecognition;
  const originalWebkitSpeech = (window as unknown as Record<string, unknown>)
    .webkitSpeechRecognition;
  const originalSpeechSynth = window.speechSynthesis;
  const originalUtterance = window.SpeechSynthesisUtterance;

  beforeEach(() => {
    MockSpeechRecognition.latest = null;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    (window as unknown as Record<string, unknown>).SpeechRecognition =
      originalSpeech;
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition =
      originalWebkitSpeech;
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: originalSpeechSynth,
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      writable: true,
      value: originalUtterance,
    });
  });

  it("1. Supports speech recognition success, language switch, transcript edit, spoken synthesis & mute control", async () => {
    (window as unknown as Record<string, unknown>).SpeechRecognition =
      MockSpeechRecognition;
    const spokenTexts: string[] = [];
    const speakMock = vi.fn((utt: { text: string; onstart?: () => void; onend?: () => void }) => {
      spokenTexts.push(utt.text);
      utt.onstart?.();
      utt.onend?.();
    });
    const cancelMock = vi.fn();

    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: { speak: speakMock, cancel: cancelMock },
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      writable: true,
      value: function MockUtterance(this: Record<string, unknown>, text: string) {
        this.text = text;
        this.lang = "en-IN";
        this.rate = 1;
      },
    });

    const onSendMessage = vi.fn();
    const { rerender } = render(
      <ChatWorkspace
        user={sampleUser}
        conversationTitle="Voice Order"
        messages={[]}
        loadingHistory={false}
        isStreaming={false}
        streamingText=""
        streamingStatus={null}
        streamingTools={[]}
        chatError={null}
        canRetry={false}
        cart={null}
        pendingPreview={null}
        manualPreview={null}
        onSendMessage={onSendMessage}
        onRetryLast={() => {}}
        onOpenMobileSidebar={() => {}}
        onOpenMobileCart={() => {}}
      />
    );

    // 1. Hindi (भारत) – hi-IN is default and selector appears BEFORE controls
    const hindiBtn = screen.getByRole("button", { name: "हिंदी (भारत) – hi-IN" });
    const startVoiceBtn = screen.getAllByRole("button", {
      name: "बोलना शुरू करें",
    })[0];
    expect(hindiBtn.getAttribute("aria-pressed")).toBe("true");
    expect(
      Boolean(
        hindiBtn.compareDocumentPosition(startVoiceBtn) &
          Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true);
    expect(screen.getByText("आवाज़ से अपना ऑर्डर दें")).toBeTruthy();
    expect(screen.getByText("तैयार है। अपना ऑर्डर बोलें।")).toBeTruthy();

    // Start listening in default Hindi (hi-IN)
    fireEvent.click(startVoiceBtn);
    expect(MockSpeechRecognition.latest).not.toBeNull();
    expect(MockSpeechRecognition.latest?.lang).toBe("hi-IN");
    expect(
      screen.getByText("सुन रहे हैं... अब हिंदी में अपना ऑर्डर बोलें।")
    ).toBeTruthy();

    // Emit Devanagari Hindi transcript, edit it, and send
    act(() => {
      MockSpeechRecognition.latest?.emitTranscript("मुझे दो पनीर बिरयानी चाहिए");
    });
    const transcriptBox = screen.getByLabelText(
      "आपका पहचाना गया संदेश"
    ) as HTMLTextAreaElement;
    expect(transcriptBox.value).toBe("मुझे दो पनीर बिरयानी चाहिए");

    fireEvent.change(transcriptBox, {
      target: { value: "मुझे दो पनीर बिरयानी कम तीखी चाहिए" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Genie को भेजें" }));
    expect(onSendMessage).toHaveBeenCalledWith(
      "मुझे दो पनीर बिरयानी कम तीखी चाहिए",
      "hi-IN"
    );

    // Simulate streaming -> completed Hindi assistant response => speech synthesis uses hi-IN
    let lastUtteranceLang = "";
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      writable: true,
      value: function MockHindiUtterance(
        this: Record<string, unknown>,
        text: string
      ) {
        this.text = text;
        let _lang = "hi-IN";
        Object.defineProperty(this, "lang", {
          get: () => _lang,
          set: (val: string) => {
            _lang = val;
            lastUtteranceLang = val;
          },
        });
        this.rate = 1;
      },
    });

    rerender(
      <ChatWorkspace
        user={sampleUser}
        conversationTitle="Voice Order"
        messages={[
          {
            id: "u1",
            role: "user",
            content: "मुझे दो पनीर बिरयानी कम तीखी चाहिए",
            createdAt: new Date().toISOString(),
          },
        ]}
        loadingHistory={false}
        isStreaming={true}
        streamingText="जोड़ रहे हैं..."
        streamingStatus="जोड़ रहे हैं..."
        streamingTools={[]}
        chatError={null}
        canRetry={false}
        cart={null}
        pendingPreview={null}
        manualPreview={null}
        onSendMessage={onSendMessage}
        onRetryLast={() => {}}
        onOpenMobileSidebar={() => {}}
        onOpenMobileCart={() => {}}
      />
    );

    rerender(
      <ChatWorkspace
        user={sampleUser}
        conversationTitle="Voice Order"
        messages={[
          {
            id: "u1",
            role: "user",
            content: "मुझे दो पनीर बिरयानी कम तीखी चाहिए",
            createdAt: new Date().toISOString(),
          },
          {
            id: "a1",
            role: "assistant",
            content: "**कार्ट अपडेट:** आपकी कार्ट में दो पनीर बिरयानी जोड़ दी गई हैं।",
            createdAt: new Date().toISOString(),
          },
        ]}
        loadingHistory={false}
        isStreaming={false}
        streamingText=""
        streamingStatus={null}
        streamingTools={[]}
        chatError={null}
        canRetry={false}
        cart={null}
        pendingPreview={null}
        manualPreview={null}
        onSendMessage={onSendMessage}
        onRetryLast={() => {}}
        onOpenMobileSidebar={() => {}}
        onOpenMobileCart={() => {}}
      />
    );

    await waitFor(() => {
      expect(speakMock).toHaveBeenCalledTimes(1);
    });
    expect(lastUtteranceLang).toBe("hi-IN");
    expect(spokenTexts[0]).toBe(
      "कार्ट अपडेट: आपकी कार्ट में दो पनीर बिरयानी जोड़ दी गई हैं।"
    );
    expect(formatSpokenResponseSummary("**Cart:** [Item](https://x.test)")).toBe(
      "Cart: Item"
    );

    // Mute control cancels synthesis
    fireEvent.click(screen.getByRole("button", { name: "आवाज़ चालू है" }));
    expect(cancelMock).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "आवाज़ बंद है" })).toBeTruthy();

    // Open voice panel mid-conversation & switch to Hinglish / English (updates UI immediately)
    fireEvent.click(screen.getByRole("button", { name: "आवाज़ ऑर्डर" }));
    fireEvent.click(screen.getByRole("button", { name: "Hinglish – Mix" }));
    expect(
      screen.getAllByRole("button", { name: "Bolna Shuru Karein" })[0]
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "English (India) – en-IN" }));
    expect(
      screen.getAllByRole("button", { name: "Start Voice Order" })[0]
    ).toBeTruthy();
    expect(
      screen.getByText("Ready (en-IN). Speak your order when ready.")
    ).toBeTruthy();
  });

  it("2. Handles unsupported browser gracefully in Hindi default and English mode with manual text fallback", () => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    const onSendMessage = vi.fn();
    render(
      <ChatWorkspace
        user={sampleUser}
        conversationTitle="Voice Fallback"
        messages={[]}
        loadingHistory={false}
        isStreaming={false}
        streamingText=""
        streamingStatus={null}
        streamingTools={[]}
        chatError={null}
        canRetry={false}
        cart={null}
        pendingPreview={null}
        manualPreview={null}
        onSendMessage={onSendMessage}
        onRetryLast={() => {}}
        onOpenMobileSidebar={() => {}}
        onOpenMobileCart={() => {}}
      />
    );

    expect(
      screen.getByText(/इस ब्राउज़र में हिंदी वॉइस पहचान उपलब्ध नहीं है/i)
    ).toBeTruthy();

    // Composer text input submits cleanly in Hindi mode
    const input = screen.getByLabelText("Message Genie");
    fireEvent.change(input, { target: { value: "मुझे मसाला डोसा चाहिए" } });
    fireEvent.click(screen.getByRole("button", { name: "भेजें" }));
    expect(onSendMessage).toHaveBeenCalledWith("मुझे मसाला डोसा चाहिए", "hi-IN");

    // Switching to English shows English fallback notice and "Send" button
    fireEvent.click(screen.getByRole("button", { name: "English (India) – en-IN" }));
    expect(
      screen.getByText(/Browser Speech Recognition is not available here/i)
    ).toBeTruthy();
    fireEvent.change(input, { target: { value: "Find veg biryani under 300" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSendMessage).toHaveBeenCalledWith(
      "Find veg biryani under 300",
      "en-IN"
    );
  });

  it("3. Handles Hindi microphone permission denied and recording cancellation cleanly", async () => {
    (window as unknown as Record<string, unknown>).SpeechRecognition =
      MockSpeechRecognition;

    const onSendMessage = vi.fn();
    render(
      <ChatWorkspace
        user={sampleUser}
        conversationTitle="Voice Error"
        messages={[]}
        loadingHistory={false}
        isStreaming={false}
        streamingText=""
        streamingStatus={null}
        streamingTools={[]}
        chatError={null}
        canRetry={false}
        cart={null}
        pendingPreview={null}
        manualPreview={null}
        onSendMessage={onSendMessage}
        onRetryLast={() => {}}
        onOpenMobileSidebar={() => {}}
        onOpenMobileCart={() => {}}
      />
    );

    // Start then emit permission denied in Hindi mode
    fireEvent.click(screen.getAllByRole("button", { name: "बोलना शुरू करें" })[0]);
    act(() => {
      MockSpeechRecognition.latest?.emitError("not-allowed");
    });
    expect(screen.getByRole("alert").textContent).toMatch(
      /माइक्रोफ़ोन की अनुमति नहीं मिली/i
    );

    // Start again, capture speech, then Stop + Clear before sending
    fireEvent.click(screen.getAllByRole("button", { name: "बोलना शुरू करें" })[0]);
    act(() => {
      MockSpeechRecognition.latest?.emitTranscript("कॉफी हटा दो");
    });
    fireEvent.click(
      screen.getAllByRole("button", { name: "सुनना बंद करें" })[0]
    );
    expect(MockSpeechRecognition.latest?.stopped).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "साफ़ करें" }));
    expect(onSendMessage).not.toHaveBeenCalled();
  });

  it("4. Extracts Hindi/Hinglish intents accurately and preserves strict confirmation safeguards", () => {
    // Hinglish & Hindi Devanagari NLU parsing
    const sig1 = extractIntentSignals("I want two paneer biryanis under ₹500");
    expect(sig1.quantityMentioned).toBe(2);
    expect(sig1.maxBudget).toBe(500);

    const sig2 = extractIntentSignals(
      "Ek veg burger add karo, but no onion aur 300 ke andar kam teekha"
    );
    expect(sig2.quantityMentioned).toBe(1);
    expect(sig2.requestedDiet).toBe("jain"); // no onion triggers jain-safe check
    expect(sig2.maxBudget).toBe(300);
    expect(sig2.maxSpiceLevel).toBe(2);

    const sig3 = extractIntentSignals("Bina moongfali ke do masala dosa chahiye");
    expect(sig3.requestedAllergens).toContain("peanut");
    expect(sig3.quantityMentioned).toBe(2);

    const sigHindi = extractIntentSignals(
      "बिना मूंगफली के दो पनीर बिरयानी ₹400 के अंदर कम तीखा चाहिए"
    );
    expect(sigHindi.requestedAllergens).toContain("peanut");
    expect(sigHindi.quantityMentioned).toBe(2);
    expect(sigHindi.maxBudget).toBe(400);
    expect(sigHindi.maxSpiceLevel).toBe(2);

    // Ambiguous Hindi / voice fillers without context
    expect(
      extractIntentSignals("haan", { hasPriorMessages: false, hasCartItems: false })
        .isAmbiguous
    ).toBe(true);
    expect(
      extractIntentSignals("हाँ", { hasPriorMessages: false, hasCartItems: false })
        .isAmbiguous
    ).toBe(true);
    expect(isExplicitOrderConfirmation("haan")).toBe(false);
    expect(isExplicitOrderConfirmation("हाँ")).toBe(false);
    expect(isExplicitOrderConfirmation("Haan, shayad badlo")).toBe(false);
    expect(isExplicitOrderConfirmation("हाँ, शायद बदलो")).toBe(false);
    expect(isExplicitOrderConfirmation("Haan order confirm karo")).toBe(true);
    expect(isExplicitOrderConfirmation("हाँ, ऑर्डर पक्का करें।")).toBe(true);

    // Critical safeguard: recognized "Yes" CANNOT bypass missing preview or > ₹2,000 double check
    const emptyState: ConversationAgentState = {
      pendingPreview: null,
      observedDishIds: ["D0001"],
      lastRestaurantId: "R001",
    };
    expect(() =>
      enforceAgentToolGuardrails({
        toolName: "place_order",
        args: { confirmation_id: "CNF-NONE" },
        latestUserMessage: "Yes",
        state: emptyState,
        currentTurnIndex: 2,
        observedDishIdsThisOrPriorTurns: new Set(["D0001"]),
      })
    ).toThrow(/preview_order/i);

    const highValueState: ConversationAgentState = {
      pendingPreview: {
        confirmationId: "CNF-BIG",
        totalAmount: 2450,
        requiresDoubleCheck: true,
        highValuePrompted: false,
        highValueConfirmed: false,
        confirmationTurnCount: 1,
        createdAtTurnIndex: 1,
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      },
      observedDishIds: ["D0001"],
      lastRestaurantId: "R001",
    };
    expect(() =>
      enforceAgentToolGuardrails({
        toolName: "place_order",
        args: { confirmation_id: "CNF-BIG" },
        latestUserMessage: "Yes",
        state: highValueState,
        currentTurnIndex: 2,
        observedDishIdsThisOrPriorTurns: new Set(["D0001"]),
      })
    ).toThrow(/exceeds ₹2,000/i);
  });
});
