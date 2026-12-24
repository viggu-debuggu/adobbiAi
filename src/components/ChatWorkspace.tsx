"use client";

import { FormEvent, KeyboardEvent, useState } from "react";
import type { PreviewState, ToolTraceEntry } from "@/agent/types";
import {
  formatToolDisplayName,
  summarizeToolPayload,
  type ToolActivityItem,
  type UiCart,
  type UiMessage,
  type UiOrderPreview,
  type UiUser,
} from "@/lib/frontend-api";
import { ToolActivityTimeline } from "./ToolActivityTimeline";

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
  canRetry: boolean;
  cart: UiCart | null;
  pendingPreview: PreviewState | null;
  manualPreview: UiOrderPreview | null;
  onSendMessage: (text: string) => void;
  onRetryLast: () => void;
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
  canRetry,
  cart,
  pendingPreview,
  manualPreview,
  onSendMessage,
  onRetryLast,
  onOpenMobileSidebar,
  onOpenMobileCart,
}: ChatWorkspaceProps) {
  const [draft, setDraft] = useState("");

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
    onSendMessage(trimmed);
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

        <button
          type="button"
          onClick={onOpenMobileCart}
          aria-label="Open cart drawer"
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 xl:hidden"
        >
          Cart ({cart?.itemCount ?? 0})
          {cart && cart.total > 0 ? ` · ₹${cart.total}` : ""}
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-2xl space-y-4">
          {loadingHistory ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              Loading conversation history...
            </div>
          ) : messages.length === 0 && !isStreaming ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
              <div className="inline-flex rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-700">
                Dietary-Safe Assistant
              </div>
              <h2 className="mt-3 text-lg font-semibold text-slate-900">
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
            </div>
          ) : null}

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
                    <div className="rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3 text-sm leading-relaxed text-slate-800 shadow-2xs whitespace-pre-wrap">
                      {msg.content}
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
                  <div className="rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3 text-sm leading-relaxed text-slate-800 shadow-2xs whitespace-pre-wrap">
                    {streamingText}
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
        </div>
      </div>

      <div className="border-t border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto max-w-2xl space-y-2.5">
          {needsConfirmationInChat && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-200 bg-orange-50/70 px-3.5 py-2 text-xs">
              <div className="text-slate-800">
                <span className="font-semibold">
                  Order confirmation required
                  {activePreviewAmount != null ? ` (₹${activePreviewAmount})` : ""}
                  :
                </span>{" "}
                {isHighValue
                  ? "Orders above ₹2,000 require explicit double approval before placing."
                  : "Reply explicitly in chat to place this order."}
              </div>
              <button
                type="button"
                disabled={isStreaming}
                onClick={() =>
                  onSendMessage(
                    pendingPreview?.highValuePrompted &&
                      !pendingPreview?.highValueConfirmed
                      ? "Yes, I approve placing this high-value order."
                      : "Yes, place the order."
                  )
                }
                className="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
              >
                {pendingPreview?.highValuePrompted &&
                !pendingPreview?.highValueConfirmed
                  ? "Approve > ₹2,000 order"
                  : "Confirm via chat"}
              </button>
            </div>
          )}

          <form onSubmit={handleFormSubmit} className="flex items-end gap-2">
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
              placeholder="Ask Genie for restaurants, safe meals, swaps, or order status..."
              className="max-h-32 min-h-[42px] flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={isStreaming || !draft.trim()}
              className="rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isStreaming ? "Sending..." : "Send"}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
