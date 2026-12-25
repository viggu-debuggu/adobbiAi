# Voice Order Agent (`docs/VOICE_ORDER_AGENT.md`)

## Architecture & Purpose

Twiggy Genie replaces the Quick Order card with a browser-native **Voice Order Agent** integrated directly into the Genie chat workspace (`src/components/VoiceOrderPanel.tsx`, `src/components/ChatWorkspace.tsx`, `src/lib/voice-speech.ts`), reusing the existing `/api/chat` agent loop, 8 MCP tools, and backend safety pipeline.

- **Client Speech Recognition & Synthesis**: Uses browser `SpeechRecognition` / `webkitSpeechRecognition` for live capture and `window.speechSynthesis` (`SpeechSynthesisUtterance`) for spoken Genie summaries.
- **Privacy Guarantee**: Speech recognition runs locally in the user's browser. **Raw microphone audio recordings are never uploaded to or stored on the server.**
- **Zero Duplicate Ordering Logic**: Voice transcripts enter the exact same `/api/chat` -> Genie Gemini Agent -> official `@twiggy/mcp` 8-tool execution flow as typed text.

## Supported Languages

| Mode | Recognition Locale | Synthesis Locale | Examples |
| --- | --- | --- | --- |
| English (India) | `en-IN` | `en-IN` | `"I want two paneer biryanis."`, `"Make the biryani less spicy."` |
| Hindi | `hi-IN` | `hi-IN` | `"मुझे एक मसाला डोसा और फिल्टर कॉफी चाहिए"` |
| Hinglish (Mix) | `en-IN` | `en-IN` | `"Mujhe ek dosa aur filter coffee chahiye"`, `"Ek veg burger add karo, but no onion."` |

## Hindi & Hinglish NLU Enhancements

`src/agent/intent-parser.ts` parses Hindi/Hinglish numbers (`ek`, `do`, `teen`, `char`, `paanch`), spice modifiers (`kam teekha`, `kam mirch`, `teekha`), dietary/exclusion phrases (`bina pyaz`, `bina lehsun`, `no onion`, `shakahari`), allergen exclusions (`bina moongfali`, `doodh`), and budget phrasing (`300 ke andar`, `se kam`).

## Voice Controls & Error Fallbacks

- **Controls**: `Start Voice Order` / `Stop Listening` with animated ping indicator, inline composer `Mic` button, editable `Recognized Speech Transcript` box (`Send to Genie` / `Clear`), language selector tabs, and `Voice Output: On` / `Muted` + `Stop Speaking` toggle.
- **Permission & Hardware Handling**: `not-allowed` / `service-not-allowed`, `audio-capture`, `no-speech`, and `network` errors render clear `role="alert"` banners (`src/lib/voice-speech.ts`) while keeping the text composer ready.
- **Browser Compatibility**: Supported cleanly in Chromium-based browsers (Chrome, Edge, Android Chrome) supporting Web Speech API; unsupported browsers (e.g., Firefox or headless environments) automatically display a clear fallback notice and keep text input enabled.

## Confirmation & Safety Safeguards

- Voice confirmations are enforced identically to typed confirmations by `enforceAgentToolGuardrails()` (`src/agent/guardrails.ts`) and `placeOrderForUser()` (`src/lib/commerce-service.ts`).
- Saying `"Yes"` or `"Haan"` **never** skips `preview_order`, active cart-snapshot verification, expiry checks, or the second explicit confirmation required for orders above `₹2,000`.
- Standalone Hinglish fillers like `"haan"` or `"haan, shayad badlo"` never trigger `place_order`.

## Testing

Covered in [tests/unit/voice-order-agent.test.tsx](../tests/unit/voice-order-agent.test.tsx) and [tests/unit/frontend-ui.test.tsx](../tests/unit/frontend-ui.test.tsx).
