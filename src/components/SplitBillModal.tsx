"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addGroupItemApi,
  addGroupParticipantApi,
  ApiClientError,
  createGroupOrderApi,
  downloadGroupReceiptPdf,
  fetchGroupOrderByIdApi,
  fetchGroupOrders,
  finalizeGroupOrderApi,
  joinGroupOrderApi,
  removeGroupItemApi,
  removeGroupParticipantApi,
  searchCatalogDishesForUi,
  simulateGroupDemoPaymentApi,
  subscribeOrderStream,
  updateGroupItemQtyApi,
  updateGroupParticipantApi,
  updateGroupSplitApi,
  type UiCart,
  type UiGroupOrderDetail,
  type UiNutritionInfo,
} from "@/lib/frontend-api";

type DietChoice = "veg" | "jain" | "eggetarian" | "nonveg";

interface SplitBillModalProps {
  userCity: string;
  currentUserId?: string;
  userDiet?: DietChoice;
  initialInviteCode?: string | null;
  initialGroupId?: string | null;
  onClose: () => void;
  onCartFinalized: (cart: UiCart | null, message: string) => void;
}

interface CatalogDishOption {
  dishId: string;
  name: string;
  restaurantId?: string;
  restaurantName: string;
  price: number;
  vegType?: "veg" | "egg" | "nonveg";
  jainFriendly?: boolean;
  imageUrl?: string | null;
  nutrition?: UiNutritionInfo | null;
}

const DIET_BADGE_MAP: Record<
  DietChoice,
  { label: string; badgeClass: string }
> = {
  veg: {
    label: "Veg",
    badgeClass: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
  },
  jain: {
    label: "Jain",
    badgeClass: "bg-teal-50 text-teal-800 ring-1 ring-teal-200",
  },
  eggetarian: {
    label: "Egg",
    badgeClass: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
  },
  nonveg: {
    label: "Non-Veg",
    badgeClass: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
  },
};

const PAYMENT_STATUS_STYLE: Record<
  "PENDING" | "PAID" | "FAILED",
  string
> = {
  PENDING: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
  PAID: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
  FAILED: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
};

function fmtInr(paise: number): string {
  return `₹${(paise / 100).toFixed(2)}`;
}

function parseGroupInviteInput(raw: string): {
  inviteCode?: string;
  groupId?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsedUrl = new URL(trimmed);
    const invite = parsedUrl.searchParams.get("invite")?.trim();
    const groupId = parsedUrl.searchParams.get("group")?.trim();
    return {
      ...(invite ? { inviteCode: invite } : {}),
      ...(groupId ? { groupId } : {}),
    };
  } catch {
    if (trimmed.includes("invite=") || trimmed.includes("group=")) {
      const qs = new URLSearchParams(
        trimmed.includes("?") ? trimmed.split("?")[1] : trimmed
      );
      const invite = qs.get("invite")?.trim();
      const groupId = qs.get("group")?.trim();
      return {
        ...(invite ? { inviteCode: invite } : {}),
        ...(groupId ? { groupId } : {}),
      };
    }
    return { inviteCode: trimmed };
  }
}

export function SplitBillModal({
  userCity,
  currentUserId,
  userDiet = "veg",
  initialInviteCode,
  initialGroupId,
  onClose,
  onCartFinalized,
}: SplitBillModalProps) {
  const [groups, setGroups] = useState<UiGroupOrderDetail[]>([]);
  const [activeGroup, setActiveGroup] = useState<UiGroupOrderDetail | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newGroupTitle, setNewGroupTitle] = useState("Team Lunch Order");
  const [joinInviteInput, setJoinInviteInput] = useState("");
  const [joinDiet, setJoinDiet] = useState<DietChoice>(userDiet);
  const [friendName, setFriendName] = useState("");
  const [friendDiet, setFriendDiet] = useState<DietChoice>("veg");
  const [friendDishId, setFriendDishId] = useState("");
  const [friendDishQty, setFriendDishQty] = useState(1);
  const [friendCatalogDishes, setFriendCatalogDishes] = useState<
    CatalogDishOption[]
  >([]);
  const [dishQuery, setDishQuery] = useState("");
  const [discountInputInr, setDiscountInputInr] = useState("0");
  const [catalogDishes, setCatalogDishes] = useState<CatalogDishOption[]>([]);
  const [selectedParticipantId, setSelectedParticipantId] = useState("");
  const [selectedDishId, setSelectedDishId] = useState("");
  const [qty, setQty] = useState(1);
  const [collapsedParticipants, setCollapsedParticipants] = useState<
    Record<string, boolean>
  >({});

  const selectedParticipantRef = useRef(selectedParticipantId);
  selectedParticipantRef.current = selectedParticipantId;

  const autoJoinedRef = useRef(false);

  const syncGroup = useCallback((updated: UiGroupOrderDetail) => {
    setActiveGroup(updated);
    setDiscountInputInr(String(Math.round(updated.discountPaise / 100)));
    setGroups((prev) => {
      const exists = prev.some((g) => g.id === updated.id);
      return exists
        ? prev.map((g) => (g.id === updated.id ? updated : g))
        : [updated, ...prev];
    });
    const activeMembers = updated.split.participants.filter(
      (p) => p.isParticipating !== false
    );
    if (activeMembers.length > 0) {
      const currentSelectedValid = activeMembers.some(
        (p) => p.participantId === selectedParticipantRef.current
      );
      if (!currentSelectedValid) {
        const ownMember = updated.myParticipantId
          ? activeMembers.find(
              (p) => p.participantId === updated.myParticipantId
            )
          : undefined;
        setSelectedParticipantId(
          ownMember?.participantId ?? activeMembers[0].participantId
        );
      }
    }
  }, []);

  const refreshDishesForContext = useCallback(
    async (
      restaurantId?: string,
      dietFilter?: DietChoice | "all",
      queryText?: string,
      allergens?: string[]
    ) => {
      try {
        const hits = await searchCatalogDishesForUi(userCity, queryText, {
          restaurantId,
          diet: dietFilter ?? "all",
          allergens,
        });
        setCatalogDishes(hits);
        if (hits[0]) {
          setSelectedDishId((prev) =>
            hits.some((d) => d.dishId === prev) ? prev : hits[0].dishId
          );
        } else {
          setSelectedDishId("");
        }
      } catch {
        // Ignore transient filter failure
      }
    },
    [userCity]
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      let joinedGroup: UiGroupOrderDetail | null = null;
      if (!autoJoinedRef.current && (initialInviteCode || initialGroupId)) {
        autoJoinedRef.current = true;
        try {
          joinedGroup = await joinGroupOrderApi({
            inviteCode: initialInviteCode ?? undefined,
            groupId: initialGroupId ?? undefined,
          });
          setNotice(
            `Joined "${joinedGroup.title}" cleanly. Select dishes for your cart.`
          );
        } catch (joinErr) {
          setError(
            joinErr instanceof ApiClientError
              ? joinErr.message
              : "Could not join group from invite link."
          );
        }
      }

      const [list, initialDishes] = await Promise.all([
        fetchGroupOrders(),
        searchCatalogDishesForUi(userCity, undefined, {
          restaurantId: joinedGroup?.restaurant?.id,
          diet: "all",
        }),
      ]);
      setGroups(list);
      setCatalogDishes(initialDishes);
      if (initialDishes[0]) setSelectedDishId(initialDishes[0].dishId);

      const targetGroup =
        (joinedGroup && list.find((g) => g.id === joinedGroup.id)) ??
        joinedGroup ??
        list[0] ??
        null;
      if (targetGroup) {
        syncGroup(targetGroup);
        if (targetGroup.restaurant?.id) {
          await refreshDishesForContext(targetGroup.restaurant.id, "all");
        }
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not load group orders."
      );
    } finally {
      setLoading(false);
    }
  }, [
    initialGroupId,
    initialInviteCode,
    refreshDishesForContext,
    syncGroup,
    userCity,
  ]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Keep organizer & participant group carts + finalized order tracking synchronized live.
  useEffect(() => {
    if (!activeGroup) return;
    const finalizedId = activeGroup.finalizedOrder?.id;
    const finalizedTerminal =
      activeGroup.finalizedOrder?.status === "DELIVERED" ||
      activeGroup.finalizedOrder?.status === "CANCELLED";

    const unsubscribe =
      finalizedId && !finalizedTerminal
        ? subscribeOrderStream(finalizedId, (updatedOrder) => {
            setActiveGroup((prev) =>
              prev && prev.id === activeGroup.id
                ? {
                    ...prev,
                    finalizedOrder: {
                      id: updatedOrder.id,
                      orderNumber: updatedOrder.orderNumber,
                      status: updatedOrder.status,
                      etaMinutes: updatedOrder.etaMinutes,
                      updatedAt: updatedOrder.updatedAt ?? new Date().toISOString(),
                      statusHistory: (updatedOrder.statusHistory ?? []).map((h) => ({
                        id: h.id,
                        status: h.status,
                        note: h.note ?? null,
                        createdAt: h.createdAt,
                      })),
                    },
                  }
                : prev
            );
          })
        : () => {};

    if (activeGroup.status !== "OPEN" && (!finalizedId || finalizedTerminal)) {
      return () => unsubscribe();
    }

    const timer = window.setInterval(() => {
      void fetchGroupOrderByIdApi(activeGroup.id)
        .then((fresh) => {
          syncGroup(fresh);
        })
        .catch(() => {
          // Ignore transient polling interruptions
        });
    }, 5000);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [activeGroup, syncGroup]);

  const activeGroupId = activeGroup?.id ?? null;
  const activeRestaurantId = activeGroup?.restaurant?.id;

  const isOrganizerViewer = useMemo(() => {
    if (!activeGroup) return true;
    if (activeGroup.isOrganizer !== undefined) return activeGroup.isOrganizer;
    if (currentUserId) return activeGroup.organizerId === currentUserId;
    return true;
  }, [activeGroup, currentUserId]);

  const selectedParticipant = useMemo(
    () =>
      activeGroup?.split.participants.find(
        (p) => p.participantId === selectedParticipantId
      ) ?? null,
    [activeGroup, selectedParticipantId]
  );

  useEffect(() => {
    if (!activeGroupId) return;
    let active = true;
    void searchCatalogDishesForUi(userCity, undefined, {
      restaurantId: activeRestaurantId,
      diet: friendDiet,
    })
      .then((hits) => {
        if (!active) return;
        setFriendCatalogDishes(hits);
        setFriendDishId((prev) =>
          prev && hits.some((d) => d.dishId === prev) ? prev : ""
        );
      })
      .catch(() => {
        // Ignore transient friend catalog lookup failures
      });
    return () => {
      active = false;
    };
  }, [activeGroupId, activeRestaurantId, friendDiet, userCity]);

  const selectedParticipantAllergensKey = (
    selectedParticipant?.allergens ?? []
  ).join(",");

  useEffect(() => {
    if (!activeGroupId) return;
    void refreshDishesForContext(
      activeRestaurantId,
      selectedParticipant?.dietPreference ?? "all",
      dishQuery.trim(),
      selectedParticipant?.allergens
    );
    // Intentionally scoped to restaurant or selected participant change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeGroupId,
    activeRestaurantId,
    selectedParticipantId,
    selectedParticipant?.dietPreference,
    selectedParticipantAllergensKey,
  ]);

  async function handleRefreshNow() {
    if (!activeGroup) return;
    setBusy(true);
    setError(null);
    try {
      const fresh = await fetchGroupOrderByIdApi(activeGroup.id);
      syncGroup(fresh);
      setNotice("Synced latest group items and payments.");
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to refresh group."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateGroup() {
    if (!newGroupTitle.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await createGroupOrderApi({
        title: newGroupTitle.trim(),
        splitMode: "ITEM_BASED",
        organizerDietPreference: userDiet,
      });
      syncGroup(created);
      setNotice(`Group "${created.title}" created.`);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create group."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleJoinByInvite() {
    const parsed = parseGroupInviteInput(joinInviteInput);
    if (!parsed.inviteCode && !parsed.groupId) {
      setError("Enter a valid group invite code (e.g. GRP-XXXXXX) or link.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const joined = await joinGroupOrderApi({
        ...parsed,
        dietPreference: joinDiet,
      });
      setGroups((prev) => [
        joined,
        ...prev.filter((g) => g.id !== joined.id),
      ]);
      syncGroup(joined);
      setJoinInviteInput("");
      setNotice(`Joined group "${joined.title}".`);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Invalid or expired group invitation."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyInviteLink() {
    if (!activeGroup) return;
    const shareUrl = `${window.location.origin}${activeGroup.invitePath}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setNotice(`Invitation link copied (${activeGroup.inviteCode}).`);
        return;
      }
    } catch {
      // Fallback notice below
    }
    setNotice(`Invite code: ${activeGroup.inviteCode}`);
  }

  async function handleAddFriend() {
    if (!activeGroup || !friendName.trim()) return;
    const requestedName = friendName.trim();
    const chosenDishId = friendDishId;
    const chosenDish = friendCatalogDishes.find(
      (d) => d.dishId === chosenDishId
    );
    const chosenQty = Math.max(1, friendDishQty);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      let updated = await addGroupParticipantApi(activeGroup.id, {
        name: requestedName,
        dietPreference: friendDiet,
      });
      const addedMember = updated.split.participants.find(
        (p) => p.name.toLowerCase() === requestedName.toLowerCase()
      );
      if (addedMember) {
        selectedParticipantRef.current = addedMember.participantId;
        setSelectedParticipantId(addedMember.participantId);
        if (chosenDishId) {
          updated = await addGroupItemApi(activeGroup.id, {
            participantId: addedMember.participantId,
            dishId: chosenDishId,
            quantity: chosenQty,
          });
          setNotice(
            `${addedMember.name} added and ${chosenDish?.name ?? "dish"} × ${chosenQty} added to ${addedMember.name}'s group order.`
          );
        } else {
          setNotice(
            `${addedMember.name} (${DIET_BADGE_MAP[addedMember.dietPreference ?? "veg"].label}) added — choose dishes below.`
          );
        }
      }
      setFriendName("");
      setFriendDishId("");
      setFriendDishQty(1);
      syncGroup(updated);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not add participant."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateParticipantDiet(
    participantId: string,
    dietPreference: DietChoice
  ) {
    if (!activeGroup) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await updateGroupParticipantApi(
        activeGroup.id,
        participantId,
        { dietPreference }
      );
      syncGroup(updated);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not update dietary preference."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveFriend(participantId: string) {
    if (!activeGroup) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await removeGroupParticipantApi(
        activeGroup.id,
        participantId
      );
      syncGroup(updated);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not remove participant."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAddItem() {
    if (!activeGroup || !selectedDishId) return;
    const targetPid =
      selectedParticipantId || activeGroup.myParticipantId || "";
    if (!targetPid) return;
    const targetParticipant = activeGroup.split.participants.find(
      (p) => p.participantId === targetPid
    );
    const targetDish = catalogDishes.find((d) => d.dishId === selectedDishId);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await addGroupItemApi(activeGroup.id, {
        participantId: targetPid,
        dishId: selectedDishId,
        quantity: qty,
      });
      syncGroup(updated);
      setNotice(
        `${targetDish?.name ?? "Item"} added to ${targetParticipant?.name ?? "participant"}'s group order.`
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not add item."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateItemQty(itemId: string, nextQty: number) {
    if (!activeGroup) return;
    setBusy(true);
    setError(null);
    try {
      const updated =
        nextQty <= 0
          ? await removeGroupItemApi(activeGroup.id, itemId)
          : await updateGroupItemQtyApi(activeGroup.id, itemId, nextQty);
      syncGroup(updated);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not update item quantity."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSplitSettingsUpdate(params: {
    splitMode?: "ITEM_BASED" | "EQUAL";
    includeOrganizer?: boolean;
    discountPaise?: number;
  }) {
    if (!activeGroup) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await updateGroupSplitApi(activeGroup.id, {
        splitMode: params.splitMode ?? activeGroup.split.splitMode,
        ...(params.includeOrganizer !== undefined
          ? { includeOrganizer: params.includeOrganizer }
          : {}),
        ...(params.discountPaise !== undefined
          ? { discountPaise: params.discountPaise }
          : {}),
      });
      syncGroup(updated);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not update split settings."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoPayment(
    participantId: string,
    outcome: "PAID" | "FAILED"
  ) {
    if (!activeGroup) return;
    const targetParticipant = activeGroup.split.participants.find(
      (p) => p.participantId === participantId
    );
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await simulateGroupDemoPaymentApi(activeGroup.id, {
        participantId,
        outcome,
      });
      syncGroup(res.group);
      const cleanRef = res.payment.transactionRef.replace(/^DEMO-/i, "PAY-");
      setNotice(
        `Payment ${res.payment.status === "PAID" ? "completed" : "updated"} for ${targetParticipant?.name ?? "participant"} (${fmtInr(res.payment.amountPaise)} · ${cleanRef})`
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not record payment."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSearchDishes() {
    await refreshDishesForContext(
      activeRestaurantId,
      selectedParticipant?.dietPreference ?? "all",
      dishQuery.trim(),
      selectedParticipant?.allergens
    );
  }

  async function handleFinalizeToCart() {
    if (!activeGroup) return;
    setBusy(true);
    setError(null);
    try {
      const res = await finalizeGroupOrderApi(activeGroup.id);
      syncGroup(res.group);
      onCartFinalized(res.cart, res.message);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not load group items to cart."
      );
    } finally {
      setBusy(false);
    }
  }

  const organizerMember = activeGroup?.split.participants.find(
    (p) => p.isOrganizer
  );
  const organizerParticipating = organizerMember?.isParticipating !== false;

  const editableParticipants = useMemo(() => {
    if (!activeGroup) return [];
    const participating = activeGroup.split.participants.filter(
      (p) => p.isParticipating !== false
    );
    if (isOrganizerViewer) return participating;
    return participating.filter(
      (p) => p.participantId === activeGroup.myParticipantId
    );
  }, [activeGroup, isOrganizerViewer]);

  const combinedGroupItems = useMemo(() => {
    if (!activeGroup) return [];
    return activeGroup.split.participants.flatMap((p) =>
      p.items.map((item) => ({
        participantId: p.participantId,
        participantName: p.name,
        participantDiet: p.dietPreference ?? "veg",
        item,
      }))
    );
  }, [activeGroup]);

  const paidTotalPaise = activeGroup?.paymentSummary?.totalPaidPaise ?? 0;
  const pendingTotalPaise =
    activeGroup?.paymentSummary?.totalPendingPaise ??
    activeGroup?.split.finalTotalPaise ??
    0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Split Bill Calculator"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Group Ordering &amp; Split Bill
            </h2>
            <p className="text-xs text-slate-500">
              Independent participant diets · Exact paise bill split &amp; payment
              status
            </p>
          </div>
          <div className="flex items-center gap-2">
            {activeGroup && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRefreshNow()}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Refresh
              </button>
            )}
            {activeGroup &&
              (activeGroup.finalizedOrderId ||
                activeGroup.split.subtotalPaise > 0) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void downloadGroupReceiptPdf(activeGroup.id)}
                  className="rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
                >
                  Download Receipt
                </button>
              )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-700"
            >
              {error}
            </div>
          )}

          {notice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-emerald-800">
              {notice}
            </div>
          )}

          {/* Create, Switch, or Join Group */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newGroupTitle}
                onChange={(e) => setNewGroupTitle(e.target.value)}
                placeholder="Group title"
                className="flex-1 min-w-[160px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCreateGroup()}
                className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                + New Group
              </button>
              {groups.length > 0 && (
                <select
                  value={activeGroup?.id ?? ""}
                  onChange={(e) => {
                    const found = groups.find((g) => g.id === e.target.value);
                    if (found) syncGroup(found);
                  }}
                  aria-label="Select group order"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title} ({g.status})
                    </option>
                  ))}
                </select>
              )}
              {activeGroup?.status === "OPEN" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCopyInviteLink()}
                  className="rounded-lg border border-orange-300 bg-white px-2.5 py-1.5 font-semibold text-orange-700 hover:bg-orange-50 disabled:opacity-50"
                  title={`Invite code: ${activeGroup.inviteCode}`}
                >
                  Copy Invite Link
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-2">
              <input
                type="text"
                value={joinInviteInput}
                onChange={(e) => setJoinInviteInput(e.target.value)}
                placeholder="Paste invite link or GRP-XXXXXX code"
                aria-label="Group invite code or link"
                className="flex-1 min-w-[180px] rounded-lg border border-slate-300 bg-white px-2.5 py-1"
              />
              <select
                value={joinDiet}
                onChange={(e) => setJoinDiet(e.target.value as DietChoice)}
                aria-label="Your dietary preference for joined group"
                className="rounded-lg border border-slate-300 bg-white px-2 py-1"
              >
                <option value="veg">Veg</option>
                <option value="nonveg">Non-Veg</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="jain">Jain</option>
              </select>
              <button
                type="button"
                disabled={busy || !joinInviteInput.trim()}
                onClick={() => void handleJoinByInvite()}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
              >
                Join Group
              </button>
            </div>
          </div>

          {loading ? (
            <div className="p-6 text-center text-slate-500">
              Loading group orders...
            </div>
          ) : !activeGroup ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-slate-500">
              Create a group order above to add friends and split your bill
              fairly.
            </div>
          ) : (
            <>

              {activeGroup.finalizedOrder && (
                <div
                  aria-label="Live Group Order Status"
                  className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-slate-900">
                        {activeGroup.finalizedOrder.orderNumber}
                      </span>
                      <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-[10px] font-semibold text-orange-800">
                        {activeGroup.finalizedOrder.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Updated{" "}
                      {new Date(
                        activeGroup.finalizedOrder.updatedAt
                      ).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      · ETA ~{activeGroup.finalizedOrder.etaMinutes} min
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                    {(
                      [
                        ["PLACED", "Placed"],
                        ["CONFIRMED", "Confirmed"],
                        ["PREPARING", "Preparing"],
                        ["READY_FOR_PICKUP", "Ready"],
                        ["OUT_FOR_DELIVERY", "On the Way"],
                        ["DELIVERED", "Delivered"],
                      ] as const
                    ).map(([stepKey, label], idx) => {
                      const normStatus =
                        activeGroup.finalizedOrder!.status === "ACCEPTED"
                          ? "CONFIRMED"
                          : activeGroup.finalizedOrder!.status;
                      const stepsOrder = [
                        "PLACED",
                        "CONFIRMED",
                        "PREPARING",
                        "READY_FOR_PICKUP",
                        "OUT_FOR_DELIVERY",
                        "DELIVERED",
                      ];
                      const activeIdx = stepsOrder.indexOf(normStatus);
                      const done = activeIdx >= idx;
                      return (
                        <div key={stepKey} className="space-y-1">
                          <div
                            className={`h-1.5 rounded-full ${
                              activeGroup.finalizedOrder!.status === "CANCELLED"
                                ? "bg-rose-300"
                                : done
                                  ? "bg-orange-600"
                                  : "bg-slate-200"
                            }`}
                          />
                          <div
                            className={`text-[10px] ${
                              done
                                ? "font-semibold text-slate-800"
                                : "text-slate-400"
                            }`}
                          >
                            {label}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Add participant & Assign Safe Dish (if OPEN) */}
              {activeGroup.status === "OPEN" && (
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800">
                        {isOrganizerViewer
                          ? "Participants & Independent Diets"
                          : "Your Group Membership"}
                      </span>
                      {isOrganizerViewer && (
                        <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
                          <input
                            type="checkbox"
                            disabled={busy}
                            checked={organizerParticipating}
                            onChange={(e) =>
                              void handleSplitSettingsUpdate({
                                includeOrganizer: e.target.checked,
                              })
                            }
                          />
                          Include organizer in split
                        </label>
                      )}
                    </div>
                    {isOrganizerViewer ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          <input
                            type="text"
                            value={friendName}
                            onChange={(e) => setFriendName(e.target.value)}
                            placeholder="Friend name (e.g. Friend B)"
                            className="flex-1 min-w-[120px] rounded-lg border border-slate-300 px-2.5 py-1.5"
                          />
                          <select
                            value={friendDiet}
                            onChange={(e) =>
                              setFriendDiet(e.target.value as DietChoice)
                            }
                            aria-label="Friend dietary preference"
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                          >
                            <option value="veg">Veg</option>
                            <option value="nonveg">Non-Veg</option>
                            <option value="eggetarian">Eggetarian</option>
                            <option value="jain">Jain</option>
                          </select>
                          <button
                            type="button"
                            disabled={busy || !friendName.trim()}
                            onClick={() => void handleAddFriend()}
                            className="rounded-lg border border-orange-600 bg-orange-50 px-3 py-1.5 font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
                          >
                            {friendDishId ? "Add Friend & Dish" : "Add"}
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            value={friendDishId}
                            onChange={(e) => setFriendDishId(e.target.value)}
                            aria-label="Friend dish"
                            className="flex-1 min-w-[160px] rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                          >
                            <option value="">
                              Choose dish for{" "}
                              {friendName.trim() || "friend"} (optional)
                            </option>
                            {friendCatalogDishes.map((d) => (
                              <option key={d.dishId} value={d.dishId}>
                                [{d.vegType === "nonveg" ? "Non-Veg" : d.vegType === "egg" ? "Egg" : "Veg"}]{" "}
                                {d.name} · ₹{d.price} ({d.restaurantName})
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            aria-label="Friend dish quantity"
                            value={friendDishQty}
                            onChange={(e) =>
                              setFriendDishQty(
                                Math.max(1, Number(e.target.value))
                              )
                            }
                            className="w-14 rounded-lg border border-slate-200 px-2 py-1 text-[11px] tabular-nums"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[11px] text-slate-600">
                          Choose your diet for this group order and add dishes
                          to your own cart on the right.
                        </p>
                        {activeGroup.myParticipantId && (
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-medium text-slate-700">
                              Your diet:
                            </span>
                            <select
                              aria-label="Your group dietary preference"
                              disabled={busy}
                              value={
                                activeGroup.split.participants.find(
                                  (p) =>
                                    p.participantId ===
                                    activeGroup.myParticipantId
                                )?.dietPreference ?? userDiet
                              }
                              onChange={(e) =>
                                void handleUpdateParticipantDiet(
                                  activeGroup.myParticipantId!,
                                  e.target.value as DietChoice
                                )
                              }
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px]"
                            >
                              <option value="veg">Veg</option>
                              <option value="nonveg">Non-Veg</option>
                              <option value="eggetarian">Eggetarian</option>
                              <option value="jain">Jain</option>
                            </select>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">
                        Browse &amp; Add Dish
                      </span>
                      {selectedParticipant && (
                        <span
                          data-testid="adding-food-for"
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            DIET_BADGE_MAP[
                              selectedParticipant.dietPreference ?? "veg"
                            ].badgeClass
                          }`}
                        >
                          Adding food for: {selectedParticipant.name} (
                          {
                            DIET_BADGE_MAP[
                              selectedParticipant.dietPreference ?? "veg"
                            ].label
                          }
                          )
                        </span>
                      )}
                    </div>
                    {selectedParticipant &&
                      (selectedParticipant.allergens?.length ?? 0) > 0 && (
                        <div className="text-[10px] font-medium text-amber-700">
                          Filtering out {selectedParticipant.name}&apos;s
                          allergens: {selectedParticipant.allergens!.join(", ")}
                        </div>
                      )}
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={dishQuery}
                        onChange={(e) => setDishQuery(e.target.value)}
                        placeholder={
                          activeGroup.restaurant
                            ? `Search dishes at ${activeGroup.restaurant.name}`
                            : `Search ${userCity} dishes (e.g. biryani, dosa)`
                        }
                        className="flex-1 rounded-lg border border-slate-300 px-2 py-1"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSearchDishes()}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700"
                      >
                        Find
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <select
                        value={selectedParticipantId}
                        onChange={(e) =>
                          setSelectedParticipantId(e.target.value)
                        }
                        aria-label="Participant"
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1"
                      >
                        {editableParticipants.map((p) => (
                          <option key={p.participantId} value={p.participantId}>
                            {p.name} (
                            {DIET_BADGE_MAP[p.dietPreference ?? "veg"].label})
                          </option>
                        ))}
                      </select>
                      <select
                        value={selectedDishId}
                        onChange={(e) => setSelectedDishId(e.target.value)}
                        aria-label="Dish"
                        className="flex-1 min-w-[160px] rounded-lg border border-slate-300 bg-white px-2 py-1"
                      >
                        {catalogDishes.length === 0 ? (
                          <option value="">No matching dishes found</option>
                        ) : (
                          catalogDishes.map((d) => (
                            <option key={d.dishId} value={d.dishId}>
                              [{d.vegType === "nonveg" ? "Non-Veg" : d.vegType === "egg" ? "Egg" : "Veg"}]{" "}
                              {d.name} · ₹{d.price} ({d.restaurantName})
                            </option>
                          ))
                        )}
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={qty}
                        onChange={(e) =>
                          setQty(Math.max(1, Number(e.target.value)))
                        }
                        className="w-14 rounded-lg border border-slate-300 px-2 py-1 tabular-nums"
                      />
                      <button
                        type="button"
                        disabled={busy || !selectedDishId || !selectedParticipantId}
                        onClick={() => void handleAddItem()}
                        className="rounded-lg bg-orange-600 px-2.5 py-1 font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                      >
                        Add Item
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Split Mode + Discount Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-800">
                    Split Mode:
                  </span>
                  <button
                    type="button"
                    disabled={
                      busy ||
                      activeGroup.status !== "OPEN" ||
                      !isOrganizerViewer
                    }
                    onClick={() =>
                      void handleSplitSettingsUpdate({
                        splitMode: "ITEM_BASED",
                      })
                    }
                    className={`rounded-lg px-2.5 py-1 font-semibold ${
                      activeGroup.split.splitMode === "ITEM_BASED"
                        ? "bg-orange-600 text-white"
                        : "bg-white text-slate-700 ring-1 ring-slate-200"
                    } disabled:opacity-60`}
                  >
                    Item-Based Split
                  </button>
                  <button
                    type="button"
                    disabled={
                      busy ||
                      activeGroup.status !== "OPEN" ||
                      !isOrganizerViewer
                    }
                    onClick={() =>
                      void handleSplitSettingsUpdate({ splitMode: "EQUAL" })
                    }
                    className={`rounded-lg px-2.5 py-1 font-semibold ${
                      activeGroup.split.splitMode === "EQUAL"
                        ? "bg-orange-600 text-white"
                        : "bg-white text-slate-700 ring-1 ring-slate-200"
                    } disabled:opacity-60`}
                  >
                    Equal Split
                  </button>
                </div>

                {activeGroup.status === "OPEN" && isOrganizerViewer && (
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="group-discount-input"
                      className="text-[11px] font-medium text-slate-600"
                    >
                      Discount (₹):
                    </label>
                    <input
                      id="group-discount-input"
                      type="number"
                      min={0}
                      max={5000}
                      value={discountInputInr}
                      onChange={(e) => setDiscountInputInr(e.target.value)}
                      className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleSplitSettingsUpdate({
                          discountPaise: Math.max(
                            0,
                            Math.round((Number(discountInputInr) || 0) * 100)
                          ),
                        })
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Apply
                    </button>
                  </div>
                )}
              </div>

              {/* Complete Order Totals + Demo Payment Summary */}
              <div
                aria-label="Group bill summary"
                className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-3.5 sm:grid-cols-4 lg:grid-cols-8 tabular-nums"
              >
                <div>
                  <div className="text-[11px] text-slate-500">Item Subtotal</div>
                  <div className="font-semibold text-slate-900">
                    {fmtInr(activeGroup.split.subtotalPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Tax (5% GST)</div>
                  <div className="font-semibold text-slate-900">
                    {fmtInr(activeGroup.split.taxesPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Delivery</div>
                  <div className="font-semibold text-slate-900">
                    {fmtInr(activeGroup.split.deliveryFeePaise)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Discount</div>
                  <div className="font-semibold text-emerald-700">
                    −{fmtInr(activeGroup.split.discountPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">
                    Final ({activeGroup.split.activeParticipantCount ?? activeGroup.split.participants.length} paying)
                  </div>
                  <div className="font-semibold text-slate-900">
                    {fmtInr(activeGroup.split.finalTotalPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Shares Sum</div>
                  <div
                    className={`font-semibold ${
                      activeGroup.split.reconcilesExact
                        ? "text-emerald-700"
                        : "text-rose-700"
                    }`}
                  >
                    {fmtInr(activeGroup.split.reconciledSumPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">
                    Total Paid
                  </div>
                  <div className="font-semibold text-emerald-700">
                    {fmtInr(paidTotalPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Pending</div>
                  <div className="font-semibold text-amber-700">
                    {fmtInr(pendingTotalPaise)}
                  </div>
                </div>
              </div>

              {!activeGroup.split.reconcilesExact &&
                activeGroup.split.validationMessage && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-rose-800 font-medium"
                  >
                    {activeGroup.split.validationMessage}
                  </div>
                )}

              {/* Unified Organizer & Group Cart Summary */}
              {combinedGroupItems.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      Unified Group Cart ({combinedGroupItems.length} line items)
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {activeGroup.restaurant?.name ?? "Mixed"} · Each dish
                      validated against the selecting participant&apos;s diet
                      &amp; allergens
                    </span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {combinedGroupItems.map(
                      ({ participantId, participantName, participantDiet, item }, idx) => (
                        <div
                          key={`${participantId}-${item.dishId}-${idx}`}
                          className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white p-2"
                        >
                          <img
                            src={item.imageUrl || "/dishes/fallback-food.svg"}
                            alt={item.dishName}
                            className="h-11 w-11 shrink-0 rounded-lg object-cover bg-slate-100"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-semibold text-slate-900">
                                {item.quantity}× {item.dishName}
                              </span>
                              {item.vegType && (
                                <span
                                  className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold uppercase ${
                                    item.vegType === "nonveg"
                                      ? "bg-rose-50 text-rose-700"
                                      : item.vegType === "egg"
                                        ? "bg-amber-50 text-amber-800"
                                        : "bg-emerald-50 text-emerald-700"
                                  }`}
                                >
                                  {item.vegType}
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[10px] text-slate-500">
                              For {participantName} ({DIET_BADGE_MAP[participantDiet].label})
                              {item.restaurantName ? ` · ${item.restaurantName}` : ""}
                            </div>
                            {item.nutrition?.available && (
                              <div className="text-[10px] text-slate-500">
                                {item.nutrition.calories ?? "N/A"} kcal ·{" "}
                                {item.nutrition.proteinG ?? "N/A"}g protein (
                                {item.nutrition.verificationStatus ?? "ESTIMATED"})
                              </div>
                            )}
                          </div>
                          <div className="text-right font-semibold text-slate-800 tabular-nums">
                            {fmtInr(item.lineSubtotalPaise)}
                          </div>
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}

              <p className="rounded-lg bg-orange-50/70 px-3 py-2 text-[11px] text-slate-700">
                {activeGroup.split.allocationExplanation}
              </p>

              {/* Participant Split Breakdown & Group Order Summary */}
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">
                  Group Order Summary by Participant
                </span>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setCollapsedParticipants({})}
                    className="font-medium text-slate-600 hover:text-slate-900"
                  >
                    Expand All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next: Record<string, boolean> = {};
                      for (const part of activeGroup.split.participants) {
                        next[part.participantId] = true;
                      }
                      setCollapsedParticipants(next);
                    }}
                    className="font-medium text-slate-600 hover:text-slate-900"
                  >
                    Collapse All
                  </button>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {activeGroup.split.participants.map((p) => {
                  const pDiet = (p.dietPreference ?? "veg") as DietChoice;
                  const pStatus = p.paymentStatus ?? "PENDING";
                  const isCollapsed = Boolean(
                    collapsedParticipants[p.participantId]
                  );
                  const canEditOwnItems =
                    activeGroup.status === "OPEN" &&
                    (isOrganizerViewer ||
                      p.participantId === activeGroup.myParticipantId);
                  const canEditOwnDiet =
                    activeGroup.status === "OPEN" &&
                    (isOrganizerViewer ||
                      p.participantId === activeGroup.myParticipantId);
                  const canDemoPay =
                    p.isParticipating !== false &&
                    p.payablePaise > 0 &&
                    (isOrganizerViewer ||
                      p.participantId === activeGroup.myParticipantId);

                  return (
                    <div
                      key={p.participantId}
                      data-testid={`participant-card-${p.name}`}
                      className={`rounded-xl border p-3.5 space-y-2.5 ${
                        p.isParticipating === false
                          ? "border-slate-200 bg-slate-50 opacity-75"
                          : p.participantId === selectedParticipantId
                            ? "border-orange-400 bg-white ring-1 ring-orange-200"
                            : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">
                            {p.name}
                            {p.isOrganizer ? " (Organizer)" : ""}
                            {p.participantId === activeGroup.myParticipantId
                              ? " · You"
                              : ""}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${DIET_BADGE_MAP[pDiet].badgeClass}`}
                          >
                            {DIET_BADGE_MAP[pDiet].label}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${PAYMENT_STATUS_STYLE[pStatus]}`}
                          >
                            {pStatus}
                          </span>
                          {p.isParticipating === false && (
                            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                              Not participating
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-sm font-semibold text-orange-700 tabular-nums">
                            {p.payableInrFormatted}
                          </span>
                          <button
                            type="button"
                            aria-expanded={!isCollapsed}
                            aria-label={`Toggle items for ${p.name}`}
                            onClick={() =>
                              setCollapsedParticipants((prev) => ({
                                ...prev,
                                [p.participantId]: !prev[p.participantId],
                              }))
                            }
                            className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-50"
                          >
                            {isCollapsed ? `Expand (${p.items.length})` : "Collapse"}
                          </button>
                          {isOrganizerViewer &&
                            p.isParticipating !== false &&
                            activeGroup.status === "OPEN" && (
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedParticipantId(p.participantId)
                                }
                                className="rounded border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-[10px] font-medium text-orange-700 hover:bg-orange-100"
                              >
                                Add food
                              </button>
                            )}
                          {isOrganizerViewer &&
                            !p.isOrganizer &&
                            activeGroup.status === "OPEN" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleRemoveFriend(p.participantId)
                                }
                                className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:border-rose-300 hover:text-rose-700"
                              >
                                Remove
                              </button>
                            )}
                        </div>
                      </div>

                      {!isCollapsed && (
                        <>
                      {canEditOwnDiet && (
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                          <span>Group order diet:</span>
                          <select
                            aria-label={`Dietary preference for ${p.name}`}
                            disabled={busy}
                            value={pDiet}
                            onChange={(e) =>
                              void handleUpdateParticipantDiet(
                                p.participantId,
                                e.target.value as DietChoice
                              )
                            }
                            className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px]"
                          >
                            <option value="veg">Veg</option>
                            <option value="nonveg">Non-Veg</option>
                            <option value="eggetarian">Eggetarian</option>
                            <option value="jain">Jain</option>
                          </select>
                        </div>
                      )}

                      {p.items.length > 0 ? (
                        <ul className="space-y-1.5 text-[11px] text-slate-700">
                          {p.items.map((it, idx) => (
                            <li
                              key={`${it.dishId}-${idx}`}
                              className="flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <img
                                  src={
                                    it.imageUrl || "/dishes/fallback-food.svg"
                                  }
                                  alt={it.dishName}
                                  className="h-7 w-7 shrink-0 rounded object-cover bg-slate-100"
                                />
                                <div className="min-w-0">
                                  <div className="truncate font-medium">
                                    {it.quantity}× {it.dishName} · ₹{it.unitPriceInr}
                                  </div>
                                  {it.nutrition?.available && (
                                    <div className="text-[10px] text-slate-400">
                                      {it.nutrition.calories ?? "N/A"} kcal ·{" "}
                                      {it.nutrition.proteinG ?? "N/A"}g P ·{" "}
                                      {it.nutrition.carbsG ?? "N/A"}g C ·{" "}
                                      {it.nutrition.fatG ?? "N/A"}g F
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {canEditOwnItems && it.itemId && (
                                  <span className="inline-flex items-center gap-1 rounded border border-slate-200 px-1">
                                    <button
                                      type="button"
                                      disabled={busy}
                                      aria-label={`Decrease ${it.dishName}`}
                                      onClick={() =>
                                        void handleUpdateItemQty(
                                          it.itemId!,
                                          it.quantity - 1
                                        )
                                      }
                                      className="px-1 hover:text-rose-600"
                                    >
                                      −
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      aria-label={`Increase ${it.dishName}`}
                                      onClick={() =>
                                        void handleUpdateItemQty(
                                          it.itemId!,
                                          it.quantity + 1
                                        )
                                      }
                                      className="px-1 hover:text-orange-600"
                                    >
                                      +
                                    </button>
                                  </span>
                                )}
                                <span className="tabular-nums font-medium text-slate-800">
                                  {fmtInr(it.lineSubtotalPaise)}
                                </span>
                              </div>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="text-[11px] text-slate-400">
                          No individual items assigned
                        </div>
                      )}

                      <div className="border-t border-slate-100 pt-2 text-[11px] text-slate-600 space-y-0.5 tabular-nums">
                        <div className="flex justify-between">
                          <span>Item subtotal share</span>
                          <span>{fmtInr(p.chargedSubtotalPaise)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Tax share (5% GST)</span>
                          <span>{fmtInr(p.taxSharePaise)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Delivery share</span>
                          <span>{fmtInr(p.deliverySharePaise)}</span>
                        </div>
                        {p.discountSharePaise > 0 && (
                          <div className="flex justify-between text-emerald-700">
                            <span>Discount share</span>
                            <span>−{fmtInr(p.discountSharePaise)}</span>
                          </div>
                        )}
                      </div>

                      {canDemoPay && (
                        <div className="border-t border-slate-100 pt-2 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Payment
                            </span>
                            <button
                              type="button"
                              disabled={busy || pStatus === "PAID"}
                              onClick={() =>
                                void handleDemoPayment(p.participantId, "PAID")
                              }
                              className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                            >
                              {pStatus === "PAID"
                                ? "Paid"
                                : `Pay ${p.payableInrFormatted}`}
                            </button>
                          </div>
                          {p.latestPayment && (
                            <div className="text-[10px] text-slate-500">
                              Ref:{" "}
                              {p.latestPayment.transactionRef.replace(
                                /^DEMO-/i,
                                "PAY-"
                              )}{" "}
                              · {fmtInr(p.latestPayment.amountPaise)}
                            </div>
                          )}
                          <p className="text-[10px] text-slate-500">
                            Simulated payment — no real money will be charged.
                          </p>
                        </div>
                      )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 text-xs">
          <span className="text-slate-600">
            Simulated payment — no real money will be charged. Review participant shares before checkout.
            {pendingTotalPaise > 0 && activeGroup?.split.finalTotalPaise
              ? ` ${fmtInr(pendingTotalPaise)} still pending across participants.`
              : ""}
          </span>
          {activeGroup?.status === "OPEN" && isOrganizerViewer && (
            <button
              type="button"
              disabled={
                busy ||
                activeGroup.split.finalTotalPaise === 0 ||
                !activeGroup.split.reconcilesExact
              }
              onClick={() => void handleFinalizeToCart()}
              className="rounded-lg bg-orange-600 px-3.5 py-2 font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              Load Group to Organizer Cart
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
