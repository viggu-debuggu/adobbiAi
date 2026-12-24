"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PreviewState } from "@/agent/types";
import {
  ApiClientError,
  clearCartItems,
  createConversation,
  deleteConversation,
  fetchCart,
  fetchConversationDetail,
  fetchConversations,
  fetchMe,
  fetchUserOrders,
  formatToolDisplayName,
  logoutAccount,
  previewCurrentOrder,
  removeCartItemById,
  streamChatMessage,
  summarizeToolPayload,
  updateCartItemQty,
  type ToolActivityItem,
  type UiCart,
  type UiConversationSummary,
  type UiMessage,
  type UiOrder,
  type UiOrderPreview,
  type UiUser,
} from "@/lib/frontend-api";
import { AuthGate } from "./AuthGate";
import { CartPanel } from "./CartPanel";
import { ChatWorkspace } from "./ChatWorkspace";
import { ProfileModal } from "./ProfileModal";
import { Sidebar } from "./Sidebar";

const ACTIVE_CONVERSATION_STORAGE_KEY = "twiggy_active_conversation_id";

function getPersistedConversationId(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get("c");
  if (fromUrl) return fromUrl;
  return window.sessionStorage.getItem(ACTIVE_CONVERSATION_STORAGE_KEY);
}

function setPersistedConversationId(id: string | null) {
  if (typeof window === "undefined") return;
  if (id) {
    window.sessionStorage.setItem(ACTIVE_CONVERSATION_STORAGE_KEY, id);
    const url = new URL(window.location.href);
    url.searchParams.set("c", id);
    window.history.replaceState({}, "", url.toString());
  } else {
    window.sessionStorage.removeItem(ACTIVE_CONVERSATION_STORAGE_KEY);
    const url = new URL(window.location.href);
    url.searchParams.delete("c");
    window.history.replaceState({}, "", url.toString());
  }
}

export function TwiggyGenieApp() {
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<UiUser | null>(null);
  const [conversations, setConversations] = useState<UiConversationSummary[]>(
    []
  );
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(null);
  const [activeTitle, setActiveTitle] = useState<string | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [cart, setCart] = useState<UiCart | null>(null);
  const [manualPreview, setManualPreview] = useState<UiOrderPreview | null>(
    null
  );
  const [chatPreviewState, setChatPreviewState] = useState<PreviewState | null>(
    null
  );
  const [latestOrder, setLatestOrder] = useState<UiOrder | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingStatus, setStreamingStatus] = useState<string | null>(null);
  const [streamingTools, setStreamingTools] = useState<ToolActivityItem[]>([]);
  const [chatError, setChatError] = useState<string | null>(null);
  const [lastFailedMessage, setLastFailedMessage] = useState<string | null>(
    null
  );

  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const refreshSidebarAndCart = useCallback(async () => {
    const [convs, currentCart, orders] = await Promise.all([
      fetchConversations(),
      fetchCart(),
      fetchUserOrders(),
    ]);
    setConversations(convs);
    setCart(currentCart);
    setLatestOrder(orders[0] ?? null);
    return convs;
  }, []);

  const loadConversation = useCallback(async (id: string) => {
    setLoadingHistory(true);
    setChatError(null);
    setManualPreview(null);
    try {
      const detail = await fetchConversationDetail(id);
      setActiveConversationId(detail.id);
      setActiveTitle(detail.title);
      setMessages(detail.messages);
      setChatPreviewState(detail.pendingPreview);
      setPersistedConversationId(detail.id);
    } catch (err) {
      setPersistedConversationId(null);
      setActiveConversationId(null);
      setMessages([]);
      setChatPreviewState(null);
      if (err instanceof ApiClientError && err.status !== 404) {
        setChatError(err.message);
      }
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  const hydrateSession = useCallback(
    async (authedUser: UiUser) => {
      setUser(authedUser);
      try {
        const convs = await refreshSidebarAndCart();
        const savedId = getPersistedConversationId();
        if (savedId && convs.some((c) => c.id === savedId)) {
          await loadConversation(savedId);
        }
      } catch (err) {
        if (err instanceof ApiClientError) {
          setChatError(err.message);
        }
      }
    },
    [loadConversation, refreshSidebarAndCart]
  );

  useEffect(() => {
    let active = true;
    fetchMe()
      .then(async (authedUser) => {
        if (!active) return;
        await hydrateSession(authedUser);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });

    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [hydrateSession]);

  async function handleNewChat() {
    setChatError(null);
    setManualPreview(null);
    try {
      const created = await createConversation("New Order Chat");
      setActiveConversationId(created.id);
      setActiveTitle(created.title);
      setMessages([]);
      setChatPreviewState(null);
      setPersistedConversationId(created.id);
      const convs = await fetchConversations();
      setConversations(convs);
    } catch (err) {
      setChatError(
        err instanceof ApiClientError
          ? err.message
          : "Could not start a new chat."
      );
    }
  }

  async function handleDeleteConversation(id: string) {
    try {
      await deleteConversation(id);
      const next = conversations.filter((c) => c.id !== id);
      setConversations(next);
      if (activeConversationId === id) {
        setActiveConversationId(null);
        setActiveTitle(null);
        setMessages([]);
        setChatPreviewState(null);
        setManualPreview(null);
        setPersistedConversationId(null);
      }
    } catch (err) {
      setChatError(
        err instanceof ApiClientError
          ? err.message
          : "Could not delete conversation."
      );
    }
  }

  async function handleLogout() {
    abortRef.current?.abort();
    await logoutAccount().catch(() => {});
    setPersistedConversationId(null);
    setUser(null);
    setConversations([]);
    setActiveConversationId(null);
    setMessages([]);
    setCart(null);
    setManualPreview(null);
    setChatPreviewState(null);
    setLatestOrder(null);
  }

  async function handleSendMessage(text: string) {
    if (isStreaming || !user) return;

    setChatError(null);
    setLastFailedMessage(null);
    setManualPreview(null);

    let convId = activeConversationId;
    if (!convId) {
      try {
        const created = await createConversation(text.slice(0, 60));
        convId = created.id;
        setActiveConversationId(created.id);
        setActiveTitle(created.title);
        setPersistedConversationId(created.id);
      } catch (err) {
        setChatError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to initialize conversation."
        );
        return;
      }
    }

    const optimisticUserMsg: UiMessage = {
      id: `local-${Date.now()}`,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticUserMsg]);
    setIsStreaming(true);
    setStreamingText("");
    setStreamingStatus("Connecting...");
    setStreamingTools([]);

    const controller = new AbortController();
    abortRef.current = controller;

    let hadTerminalEvent = false;
    let receivedError = false;

    try {
      await streamChatMessage({
        conversationId: convId,
        message: text,
        signal: controller.signal,
        onEvent: (event) => {
          if (event.type === "status") {
            setStreamingStatus(event.message);
          } else if (event.type === "tool_call") {
            const newItem: ToolActivityItem = {
              id: `tool-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              tool: event.tool,
              label: formatToolDisplayName(event.tool),
              status: "running",
            };
            setStreamingTools((prev) => [...prev, newItem]);
          } else if (event.type === "tool_result") {
            setStreamingTools((prev) => {
              const next = [...prev];
              for (let i = next.length - 1; i >= 0; i--) {
                if (next[i].tool === event.tool && next[i].status === "running") {
                  next[i] = {
                    ...next[i],
                    status: event.ok ? "success" : "error",
                    summary: summarizeToolPayload(event.tool, event.result),
                    errorMessage: event.ok
                      ? undefined
                      : summarizeToolPayload(event.tool, event.result) ??
                        event.errorCode,
                  };
                  break;
                }
              }
              return next;
            });
          } else if (event.type === "delta") {
            setStreamingText((prev) => prev + event.text);
          } else if (event.type === "error") {
            receivedError = true;
            hadTerminalEvent = true;
            setChatError(event.message);
            setLastFailedMessage(text);
          } else if (event.type === "done") {
            hadTerminalEvent = true;
            const assistantMsg: UiMessage = {
              id: `assistant-${Date.now()}`,
              role: "assistant",
              content: event.reply,
              toolTrace: event.toolTrace,
              createdAt: new Date().toISOString(),
            };
            setMessages((prev) => [...prev, assistantMsg]);
            setChatPreviewState(event.confirmationState);
          }
        },
      });

      if (!hadTerminalEvent && !receivedError) {
        setChatError("Connection closed unexpectedly. You can retry sending.");
        setLastFailedMessage(text);
      }

      await refreshSidebarAndCart();
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setChatError(
          err instanceof ApiClientError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Failed to reach Genie chat service."
        );
        setLastFailedMessage(text);
      }
    } finally {
      setIsStreaming(false);
      setStreamingStatus(null);
      setStreamingText("");
      setStreamingTools([]);
    }
  }

  async function handleUpdateQuantity(itemId: string, quantity: number) {
    setBusyItemId(itemId);
    setCartError(null);
    setManualPreview(null);
    setChatPreviewState(null);
    try {
      const updated = await updateCartItemQty(itemId, quantity);
      setCart(updated);
    } catch (err) {
      setCartError(
        err instanceof ApiClientError
          ? err.message
          : "Could not update cart item."
      );
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleRemoveItem(itemId: string) {
    setBusyItemId(itemId);
    setCartError(null);
    setManualPreview(null);
    setChatPreviewState(null);
    try {
      const updated = await removeCartItemById(itemId);
      setCart(updated);
    } catch (err) {
      setCartError(
        err instanceof ApiClientError
          ? err.message
          : "Could not remove cart item."
      );
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleClearCart() {
    setCartError(null);
    setManualPreview(null);
    setChatPreviewState(null);
    try {
      const updated = await clearCartItems();
      setCart(updated);
    } catch (err) {
      setCartError(
        err instanceof ApiClientError ? err.message : "Could not clear cart."
      );
    }
  }

  async function handlePreviewOrder() {
    setPreviewLoading(true);
    setCartError(null);
    try {
      const preview = await previewCurrentOrder();
      setManualPreview(preview);
    } catch (err) {
      setCartError(
        err instanceof ApiClientError
          ? err.message
          : "Could not preview current order."
      );
    } finally {
      setPreviewLoading(false);
    }
  }

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        onAuthenticated={(authedUser) => {
          void hydrateSession(authedUser);
        }}
      />
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900">
      <Sidebar
        user={user}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onNewChat={() => {
          void handleNewChat();
        }}
        onSelectConversation={(id) => {
          void loadConversation(id);
        }}
        onDeleteConversation={(id) => {
          void handleDeleteConversation(id);
        }}
        onOpenProfile={() => setProfileModalOpen(true)}
        onLogout={() => {
          void handleLogout();
        }}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <ChatWorkspace
        user={user}
        conversationTitle={activeTitle}
        messages={messages}
        loadingHistory={loadingHistory}
        isStreaming={isStreaming}
        streamingText={streamingText}
        streamingStatus={streamingStatus}
        streamingTools={streamingTools}
        chatError={chatError}
        canRetry={Boolean(lastFailedMessage)}
        cart={cart}
        pendingPreview={chatPreviewState}
        manualPreview={manualPreview}
        onSendMessage={(msg) => {
          void handleSendMessage(msg);
        }}
        onRetryLast={() => {
          if (lastFailedMessage) {
            void handleSendMessage(lastFailedMessage);
          }
        }}
        onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        onOpenMobileCart={() => setMobileCartOpen(true)}
      />

      <CartPanel
        cart={cart}
        preview={manualPreview}
        chatPreviewState={chatPreviewState}
        latestOrder={latestOrder}
        busyItemId={busyItemId}
        previewLoading={previewLoading}
        cartError={cartError}
        onUpdateQuantity={(id, qty) => {
          void handleUpdateQuantity(id, qty);
        }}
        onRemoveItem={(id) => {
          void handleRemoveItem(id);
        }}
        onClearCart={() => {
          void handleClearCart();
        }}
        onPreviewOrder={() => {
          void handlePreviewOrder();
        }}
        mobileOpen={mobileCartOpen}
        onCloseMobile={() => setMobileCartOpen(false)}
      />

      {profileModalOpen && (
        <ProfileModal
          user={user}
          onClose={() => setProfileModalOpen(false)}
          onUpdated={(updated) => setUser(updated)}
        />
      )}
    </div>
  );
}
