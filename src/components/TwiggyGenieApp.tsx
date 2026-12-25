"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PreviewState } from "@/agent/types";
import {
  ApiClientError,
  cancelOrderById,
  clearCartItems,
  createConversation,
  deleteConversation,
  extractMenuPreviewDishes,
  fetchCart,
  fetchConversationDetail,
  fetchConversations,
  fetchMe,
  fetchNotifications,
  fetchUserOrders,
  formatToolDisplayName,
  logoutAccount,
  markNotificationsReadApi,
  previewCurrentOrder,
  removeCartItemById,
  streamChatMessage,
  summarizeToolPayload,
  updateCartItemQty,
  type ToolActivityItem,
  type UiCart,
  type UiConversationSummary,
  type UiMessage,
  type UiNotificationItem,
  type UiOrder,
  type UiOrderPreview,
  type UiUser,
} from "@/lib/frontend-api";
import { AuthGate } from "./AuthGate";
import { CartPanel } from "./CartPanel";
import { ChatWorkspace } from "./ChatWorkspace";
import { DishCompareModal } from "./DishCompareModal";
import { NotificationsPanel } from "./NotificationsPanel";
import { NutritionModal } from "./NutritionModal";
import { OrderTrackerModal } from "./OrderTrackerModal";
import { ProfileModal } from "./ProfileModal";
import { Sidebar } from "./Sidebar";
import { SplitBillModal } from "./SplitBillModal";
import { TasteProfileModal } from "./TasteProfileModal";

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
  const [orders, setOrders] = useState<UiOrder[]>([]);
  const [trackedOrder, setTrackedOrder] = useState<UiOrder | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [orderNotice, setOrderNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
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
  const [splitBillOpen, setSplitBillOpen] = useState(false);
  const [pendingGroupInvite, setPendingGroupInvite] = useState<{
    groupId: string | null;
    inviteCode: string | null;
  } | null>(null);
  const [nutritionOpen, setNutritionOpen] = useState(false);
  const [tasteProfileOpen, setTasteProfileOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<UiNotificationItem[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [notificationsBusy, setNotificationsBusy] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [voiceLanguage, setVoiceLanguage] = useState<
    "hi-IN" | "en-IN" | "hinglish"
  >("hi-IN");

  function persistConvLang(
    convId: string | null,
    lang: "hi-IN" | "en-IN" | "hinglish"
  ) {
    if (typeof window !== "undefined" && convId) {
      window.sessionStorage.setItem(`twiggy_conv_lang_${convId}`, lang);
    }
  }

  function readConvLang(
    convId: string
  ): "hi-IN" | "en-IN" | "hinglish" | null {
    if (typeof window === "undefined") return null;
    const val = window.sessionStorage.getItem(`twiggy_conv_lang_${convId}`);
    return val === "hi-IN" || val === "en-IN" || val === "hinglish" ? val : null;
  }

  const abortRef = useRef<AbortController | null>(null);

  const refreshNotificationsSafe = useCallback(async () => {
    try {
      const data = await fetchNotifications();
      if (data && Array.isArray(data.notifications)) {
        setNotifications(data.notifications);
        setUnreadNotificationsCount(data.unreadCount ?? 0);
      }
    } catch {
      // Ignore if endpoint is absent in isolated unit mock tests
    }
  }, []);

  const refreshSidebarAndCart = useCallback(async () => {
    const [convs, currentCart, fetchedOrders] = await Promise.all([
      fetchConversations(),
      fetchCart(),
      fetchUserOrders(),
    ]);
    setConversations(convs);
    setCart(currentCart);
    setOrders(fetchedOrders);
    setLatestOrder(fetchedOrders[0] ?? null);
    void refreshNotificationsSafe();
    return convs;
  }, [refreshNotificationsSafe]);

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
      setVoiceLanguage(
        detail.preferredLanguage ?? readConvLang(detail.id) ?? "hi-IN"
      );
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
        if (typeof window !== "undefined") {
          const sp = new URLSearchParams(window.location.search);
          const inviteCode = sp.get("invite")?.trim() || null;
          const groupId = sp.get("group")?.trim() || null;
          if (inviteCode || groupId) {
            setPendingGroupInvite({ groupId, inviteCode });
            setSplitBillOpen(true);
            const cleanUrl = new URL(window.location.href);
            cleanUrl.searchParams.delete("invite");
            cleanUrl.searchParams.delete("group");
            window.history.replaceState({}, "", cleanUrl.toString());
          }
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

  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => {
      void refreshNotificationsSafe();
      void fetchUserOrders()
        .then((fetched) => {
          setOrders(fetched);
          setLatestOrder(fetched[0] ?? null);
        })
        .catch(() => {});
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [user, refreshNotificationsSafe]);

  async function handleNewChat() {
    setChatError(null);
    setManualPreview(null);
    try {
      const created = await createConversation("New Order Chat");
      setActiveConversationId(created.id);
      setActiveTitle(created.title);
      setMessages([]);
      setChatPreviewState(null);
      persistConvLang(created.id, voiceLanguage);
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
    setOrders([]);
    setTrackedOrder(null);
    setNotifications([]);
    setUnreadNotificationsCount(0);
    setNotificationsOpen(false);
  }

  async function handleMarkNotificationsRead(ids: string[]) {
    setNotificationsBusy(true);
    try {
      const res = await markNotificationsReadApi({ notificationIds: ids });
      setNotifications(res.notifications);
      setUnreadNotificationsCount(res.unreadCount);
    } catch {
      // Preserve UI state
    } finally {
      setNotificationsBusy(false);
    }
  }

  async function handleMarkAllNotificationsRead() {
    setNotificationsBusy(true);
    try {
      const res = await markNotificationsReadApi({ markAll: true });
      setNotifications(res.notifications);
      setUnreadNotificationsCount(res.unreadCount);
    } catch {
      // Preserve UI state
    } finally {
      setNotificationsBusy(false);
    }
  }

  async function handleSendMessage(
    text: string,
    overrideLanguage?: "hi-IN" | "en-IN" | "hinglish"
  ) {
    if (isStreaming || !user) return;
    const activeLang = overrideLanguage ?? voiceLanguage;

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
        persistConvLang(created.id, activeLang);
        setPersistedConversationId(created.id);
      } catch (err) {
        setChatError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to initialize conversation."
        );
        return;
      }
    } else {
      persistConvLang(convId, activeLang);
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
        language: activeLang,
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
                    menuDishes: event.ok
                      ? extractMenuPreviewDishes(event.tool, event.result)
                      : undefined,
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

  function handleOrderUpdated(updated: UiOrder) {
    setOrders((prev) =>
      prev.map((o) => (o.id === updated.id ? updated : o))
    );
    setLatestOrder((prev) => (prev?.id === updated.id ? updated : prev));
    setTrackedOrder((prev) => (prev?.id === updated.id ? updated : prev));
    void refreshNotificationsSafe();
  }

  async function handleCancelOrder(orderId: string) {
    setCancellingOrderId(orderId);
    setCartError(null);
    setOrderNotice(null);
    try {
      const updated = await cancelOrderById(
        orderId,
        "Cancelled by customer from cart panel"
      );
      handleOrderUpdated(updated);
      setOrderNotice({
        type: "success",
        message: `Order ${updated.orderNumber} was cancelled cleanly.`,
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : "Could not cancel order.";
      setCartError(msg);
      setOrderNotice({ type: "error", message: msg });
    } finally {
      setCancellingOrderId(null);
    }
  }

  function handleToolCartUpdated(updatedCart: UiCart | null, notice: string) {
    setCart(updatedCart);
    setManualPreview(null);
    setChatPreviewState(null);
    setCartError(null);
    setOrderNotice({
      type: "success",
      message: notice,
    });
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
        orderNotice={orderNotice}
        canRetry={Boolean(lastFailedMessage)}
        cart={cart}
        pendingPreview={chatPreviewState}
        manualPreview={manualPreview}
        voiceLanguage={voiceLanguage}
        activeModal={
          splitBillOpen
            ? "split"
            : nutritionOpen
              ? "nutrition"
              : tasteProfileOpen
                ? "taste"
                : compareOpen
                  ? "compare"
                  : null
        }
        onChangeVoiceLanguage={(lang) => {
          setVoiceLanguage(lang);
          persistConvLang(activeConversationId, lang);
        }}
        unreadNotificationsCount={unreadNotificationsCount}
        onOpenNotifications={() => {
          void refreshNotificationsSafe();
          setNotificationsOpen(true);
        }}
        onOpenSplitBill={() => setSplitBillOpen(true)}
        onOpenNutrition={() => setNutritionOpen(true)}
        onOpenTasteProfile={() => setTasteProfileOpen(true)}
        onOpenCompareDishes={() => setCompareOpen(true)}
        onSendMessage={(msg, lang) => {
          void handleSendMessage(msg, lang);
        }}
        onRetryLast={() => {
          if (lastFailedMessage) {
            void handleSendMessage(lastFailedMessage, voiceLanguage);
          }
        }}
        onDismissOrderNotice={() => setOrderNotice(null)}
        onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        onOpenMobileCart={() => setMobileCartOpen(true)}
      />

      <CartPanel
        cart={cart}
        preview={manualPreview}
        chatPreviewState={chatPreviewState}
        latestOrder={latestOrder}
        orders={orders}
        busyItemId={busyItemId}
        cancellingOrderId={cancellingOrderId}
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
        onOpenOrderTracker={(order) => setTrackedOrder(order)}
        onCancelOrder={(id) => {
          void handleCancelOrder(id);
        }}
        mobileOpen={mobileCartOpen}
        onCloseMobile={() => setMobileCartOpen(false)}
      />

      {trackedOrder && (
        <OrderTrackerModal
          order={trackedOrder}
          onClose={() => setTrackedOrder(null)}
          onOrderUpdated={handleOrderUpdated}
          onOrderFeedback={setOrderNotice}
        />
      )}

      {profileModalOpen && (
        <ProfileModal
          user={user}
          onClose={() => setProfileModalOpen(false)}
          onUpdated={(updated) => setUser(updated)}
        />
      )}

      {splitBillOpen && (
        <SplitBillModal
          userCity={user.city}
          currentUserId={user.id}
          userDiet={user.diet}
          initialInviteCode={pendingGroupInvite?.inviteCode ?? null}
          initialGroupId={pendingGroupInvite?.groupId ?? null}
          onClose={() => {
            setSplitBillOpen(false);
            setPendingGroupInvite(null);
          }}
          onCartFinalized={(updatedCart, notice) => {
            handleToolCartUpdated(updatedCart, notice);
            setSplitBillOpen(false);
            setPendingGroupInvite(null);
          }}
        />
      )}

      {nutritionOpen && (
        <NutritionModal
          cart={cart}
          onClose={() => setNutritionOpen(false)}
          onAddedToCart={handleToolCartUpdated}
        />
      )}

      {tasteProfileOpen && (
        <TasteProfileModal
          onClose={() => setTasteProfileOpen(false)}
          onAddedToCart={handleToolCartUpdated}
        />
      )}

      {compareOpen && (
        <DishCompareModal
          onClose={() => setCompareOpen(false)}
          onAddedToCart={handleToolCartUpdated}
        />
      )}

      {notificationsOpen && (
        <NotificationsPanel
          notifications={notifications}
          unreadCount={unreadNotificationsCount}
          busy={notificationsBusy}
          onMarkRead={(ids) => void handleMarkNotificationsRead(ids)}
          onMarkAllRead={() => void handleMarkAllNotificationsRead()}
          onClose={() => setNotificationsOpen(false)}
        />
      )}
    </div>
  );
}
