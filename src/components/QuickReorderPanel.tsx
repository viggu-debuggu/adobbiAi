"use client";

import { useEffect, useState } from "react";
import {
  ApiClientError,
  extractDishSentimentMap,
  fetchTasteProfile,
  runSmartReorder,
  sendDishFeedback,
  type UiCart,
  type UiReorderAlternative,
  type UiReorderOverview,
} from "@/lib/frontend-api";
import { DishThumbnail } from "./DishThumbnail";

interface QuickReorderPanelProps {
  overview: UiReorderOverview | null;
  loading: boolean;
  onCartUpdated: (cart: UiCart | null, notice: string) => void;
}

export function QuickReorderPanel({
  overview,
  loading,
  onCartUpdated,
}: QuickReorderPanelProps) {
  const [busyDishId, setBusyDishId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentimentNotice, setSentimentNotice] = useState<string | null>(null);
  const [sentimentMap, setSentimentMap] = useState<
    Record<string, "LIKE" | "DISLIKE">
  >({});
  const [unavailableMap, setUnavailableMap] = useState<
    Record<string, { reason: string; alternatives: UiReorderAlternative[] }>
  >({});

  useEffect(() => {
    let active = true;
    void fetchTasteProfile()
      .then((tp) => {
        if (!active) return;
        setSentimentMap(extractDishSentimentMap(tp));
      })
      .catch(() => {
        // Non-fatal in isolated component tests
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSentiment(
    dishId: string,
    dishName: string,
    target: "LIKE" | "DISLIKE"
  ) {
    setBusyDishId(dishId);
    setError(null);
    setSentimentNotice(null);
    const current = sentimentMap[dishId] ?? null;
    const action = current === target ? "CLEAR_SENTIMENT" : target;
    try {
      const updated = await sendDishFeedback({ dishId, action });
      setSentimentMap(extractDishSentimentMap(updated));
      setSentimentNotice(
        action === "LIKE"
          ? `Liked ${dishName}.`
          : action === "DISLIKE"
            ? `Disliked ${dishName}.`
            : `Removed feedback for ${dishName}.`
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not save dish feedback."
      );
    } finally {
      setBusyDishId(null);
    }
  }

  async function handleReorderDish(dishId: string, replaceCart = false) {
    setBusyDishId(dishId);
    setError(null);
    try {
      const res = await runSmartReorder({ dishId, quantity: 1, replaceCart });
      if (res.status === "ADDED_TO_CART") {
        onCartUpdated(res.cart, res.message);
      } else if (res.rejectedItems.length > 0) {
        const rej = res.rejectedItems[0];
        setUnavailableMap((prev) => ({
          ...prev,
          [dishId]: {
            reason: rej.reason,
            alternatives: rej.alternatives,
          },
        }));
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not reorder this dish."
      );
    } finally {
      setBusyDishId(null);
    }
  }

  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3"
      aria-label="Your Favorites and Quick Reorder"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Your Favorites &amp; Quick Reorder
          </h3>
          <p className="text-[11px] text-slate-500">
            {overview?.suggestedPrompt ??
              "Personalized from your real verified order history"}
          </p>
        </div>
        {overview?.recurringPatternSummary && (
          <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[10px] font-semibold text-orange-700">
            {overview.recurringPatternSummary}
          </span>
        )}
      </div>

      {sentimentNotice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-medium text-emerald-800">
          {sentimentNotice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-100 bg-slate-50 p-4 text-center text-xs text-slate-500">
          Analyzing your order history...
        </div>
      ) : !overview || !overview.hasOrderHistory ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
          No previous orders yet. Place your first order and your frequent dishes
          will appear here automatically.
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {overview.frequentDishes.slice(0, 4).map((item) => {
            const altBlock = unavailableMap[item.dishId] ?? (
              !item.availableToOrder
                ? {
                    reason: item.unavailableReason ?? "Unavailable",
                    alternatives: item.alternatives,
                  }
                : null
            );

            return (
              <div
                key={item.dishId}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs space-y-2.5"
              >
                <div className="flex items-start gap-2.5">
                  <DishThumbnail
                    name={item.dishName}
                    imageUrl={item.imageUrl}
                    cuisine={item.cuisine}
                    vegType={item.vegType}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-slate-900">
                      {item.dishName}
                    </div>
                    <div className="truncate text-[11px] text-slate-600">
                      {item.restaurantName} · {item.restaurantCity}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 tabular-nums">
                      <span>Ordered {item.orderCount}×</span>
                      <span>
                        · Last {new Date(item.lastOrderedAt).toLocaleDateString()}
                      </span>
                      {item.patternLabel && (
                        <span className="rounded bg-white px-1.5 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200">
                          {item.patternLabel}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2">
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="font-semibold text-slate-900">
                      ₹{item.currentPrice}
                    </span>
                    {item.priceChanged && (
                      <span className="text-[10px] text-amber-700">
                        (was ₹{item.lastPricePaid})
                      </span>
                    )}
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Like ${item.dishName}`}
                        aria-pressed={sentimentMap[item.dishId] === "LIKE"}
                        disabled={busyDishId === item.dishId}
                        onClick={() =>
                          void handleSentiment(item.dishId, item.dishName, "LIKE")
                        }
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                          sentimentMap[item.dishId] === "LIKE"
                            ? "border-emerald-600 bg-emerald-600 text-white"
                            : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50"
                        }`}
                      >
                        👍
                      </button>
                      <button
                        type="button"
                        aria-label={`Dislike ${item.dishName}`}
                        aria-pressed={sentimentMap[item.dishId] === "DISLIKE"}
                        disabled={busyDishId === item.dishId}
                        onClick={() =>
                          void handleSentiment(
                            item.dishId,
                            item.dishName,
                            "DISLIKE"
                          )
                        }
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                          sentimentMap[item.dishId] === "DISLIKE"
                            ? "border-rose-600 bg-rose-600 text-white"
                            : "border-slate-200 bg-white text-rose-700 hover:border-rose-300 hover:bg-rose-50"
                        }`}
                      >
                        👎
                      </button>
                    </div>
                  </div>

                  {item.availableToOrder ? (
                    <button
                      type="button"
                      disabled={busyDishId === item.dishId}
                      onClick={() => void handleReorderDish(item.dishId, true)}
                      className="rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                    >
                      {busyDishId === item.dishId ? "Adding..." : "Reorder"}
                    </button>
                  ) : (
                    <span className="rounded bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                      Unavailable
                    </span>
                  )}
                </div>

                {altBlock && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2 text-[11px] space-y-1.5">
                    <div className="text-amber-900">{altBlock.reason}</div>
                    {altBlock.alternatives.length > 0 && (
                      <div className="space-y-1">
                        <div className="font-semibold text-slate-700">
                          Safe alternatives (select to add):
                        </div>
                        {altBlock.alternatives.map((alt) => (
                          <div
                            key={alt.dishId}
                            className="flex items-center justify-between gap-2 rounded bg-white px-2 py-1 ring-1 ring-amber-200/80"
                          >
                            <span className="truncate text-slate-800">
                              {alt.name} · {alt.restaurantName} (₹{alt.price})
                            </span>
                            <button
                              type="button"
                              disabled={busyDishId === alt.dishId}
                              onClick={() =>
                                void handleReorderDish(alt.dishId, true)
                              }
                              className="shrink-0 rounded bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-slate-800"
                            >
                              Choose
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
