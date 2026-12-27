"use client";

import { useCallback, useEffect, useState } from "react";
import {
  addDishToCartApi,
  ApiClientError,
  fetchTasteProfile,
  resetTasteProfileApi,
  sendDishFeedback,
  type UiCart,
  type UiTasteProfile,
} from "@/lib/frontend-api";
import { DishThumbnail } from "./DishThumbnail";

interface TasteProfileModalProps {
  onClose: () => void;
  onAddedToCart: (cart: UiCart, message: string) => void;
}

export function TasteProfileModal({
  onClose,
  onAddedToCart,
}: TasteProfileModalProps) {
  const [profile, setProfile] = useState<UiTasteProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchTasteProfile();
      setProfile(data);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not load taste profile."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleFeedback(
    dishId: string,
    action: "LIKE" | "DISLIKE" | "CLEAR_SENTIMENT" | "FAVORITE" | "UNFAVORITE",
    dishName?: string
  ) {
    setBusyId(dishId);
    setError(null);
    setNotice(null);
    try {
      const updated = await sendDishFeedback({ dishId, action });
      setProfile(updated);
      const label = dishName ?? "Dish";
      if (action === "LIKE") {
        setNotice(`Liked ${label} — boosted in your recommendations.`);
      } else if (action === "DISLIKE") {
        setNotice(`Disliked ${label} — excluded from future recommendations.`);
      } else if (action === "CLEAR_SENTIMENT") {
        setNotice(`Removed like/dislike preference for ${label}.`);
      } else if (action === "FAVORITE") {
        setNotice(`Saved ${label} to Favorites.`);
      } else if (action === "UNFAVORITE") {
        setNotice(`Removed ${label} from Favorites.`);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not update dish feedback."
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleReset() {
    setBusyId("reset");
    setError(null);
    setNotice(null);
    try {
      const updated = await resetTasteProfileApi();
      setProfile(updated);
      setNotice("Taste profile reset.");
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not reset taste profile."
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddRec(dishId: string, dishName: string) {
    setBusyId(dishId);
    setError(null);
    try {
      const cart = await addDishToCartApi(dishId, 1, true);
      onAddedToCart(cart, `Added recommended ${dishName} to cart.`);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not add dish."
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="My Taste Profile"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              My Taste Profile
            </h2>
            <p className="text-xs text-slate-500">
              Derived strictly from your real orders and explicit likes/favorites
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            Close
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {notice && (
          <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
            {notice}
          </div>
        )}
        {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-700"
            >
              {error}
            </div>
          )}

          {loading || !profile ? (
            <div className="p-6 text-center text-slate-500">
              Analyzing your taste profile...
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2">
                <div className="font-semibold text-slate-900">
                  {profile.personalizedSummary}
                </div>
                <div className="flex flex-wrap gap-2 text-[11px]">
                  {profile.preferredCuisines.map((c) => (
                    <span
                      key={c.cuisine}
                      className="rounded-full bg-orange-50 px-2.5 py-0.5 font-semibold text-orange-700"
                    >
                      {c.cuisine} ({c.orderCount} orders)
                    </span>
                  ))}
                  {profile.preferredSpiceLevel != null && (
                    <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200">
                      Preferred Spice: {profile.preferredSpiceLevel}/5
                    </span>
                  )}
                </div>
              </div>

              {/* Safe Personalized Recommendations */}
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Matched Recommendations
                </div>
                <div className="space-y-2">
                  {profile.recommendations.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-slate-500">
                      No matched recommendations right now. Try adjusting or clearing disliked items below.
                    </div>
                  ) : (
                    profile.recommendations.map((rec) => {
                      const isLiked = profile.likedDishes.some(
                        (d) => d.dishId === rec.dishId
                      );
                      const isDisliked = profile.dislikedDishes.some(
                        (d) => d.dishId === rec.dishId
                      );
                      const isFav = profile.favoriteDishes.some(
                        (d) => d.dishId === rec.dishId
                      );
                      return (
                        <div
                          key={rec.dishId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <DishThumbnail
                              name={rec.dishName}
                              imageUrl={rec.imageUrl}
                              cuisine={rec.cuisine}
                              vegType={rec.vegType}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-slate-900">
                                {rec.dishName} · ₹{rec.price}
                              </div>
                              <div className="truncate text-[11px] text-slate-500">
                                {rec.restaurantName} · {rec.matchReason}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-pressed={isLiked}
                              disabled={busyId === rec.dishId}
                              onClick={() =>
                                void handleFeedback(
                                  rec.dishId,
                                  isLiked ? "CLEAR_SENTIMENT" : "LIKE",
                                  rec.dishName
                                )
                              }
                              className={`rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                                isLiked
                                  ? "border-emerald-600 bg-emerald-600 text-white"
                                  : "border-slate-200 text-slate-700 hover:bg-emerald-50 hover:border-emerald-300"
                              }`}
                            >
                              {isLiked ? "Liked" : "Like"}
                            </button>
                            <button
                              type="button"
                              aria-pressed={isFav}
                              disabled={busyId === rec.dishId}
                              onClick={() =>
                                void handleFeedback(
                                  rec.dishId,
                                  isFav ? "UNFAVORITE" : "FAVORITE",
                                  rec.dishName
                                )
                              }
                              className={`rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                                isFav
                                  ? "border-amber-500 bg-amber-500 text-white"
                                  : "border-slate-200 text-slate-700 hover:bg-amber-50 hover:border-amber-300"
                              }`}
                            >
                              {isFav ? "Favorited" : "Favorite"}
                            </button>
                            <button
                              type="button"
                              aria-pressed={isDisliked}
                              disabled={busyId === rec.dishId}
                              onClick={() =>
                                void handleFeedback(
                                  rec.dishId,
                                  isDisliked ? "CLEAR_SENTIMENT" : "DISLIKE",
                                  rec.dishName
                                )
                              }
                              className={`rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                                isDisliked
                                  ? "border-rose-600 bg-rose-600 text-white"
                                  : "border-slate-200 text-rose-700 hover:bg-rose-50 hover:border-rose-300"
                              }`}
                            >
                              {isDisliked ? "Disliked" : "Dislike"}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === rec.dishId}
                              onClick={() =>
                                void handleAddRec(rec.dishId, rec.dishName)
                              }
                              className="rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-700"
                            >
                              Add
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Liked Dishes */}
              {profile.likedDishes.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                    Liked Dishes ({profile.likedDishes.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {profile.likedDishes.map((liked) => (
                      <div
                        key={liked.dishId}
                        className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1"
                      >
                        <span className="font-medium text-slate-900">
                          {liked.dishName} ({liked.restaurantName})
                        </span>
                        <button
                          type="button"
                          disabled={busyId === liked.dishId}
                          onClick={() =>
                            void handleAddRec(liked.dishId, liked.dishName)
                          }
                          className="text-[11px] font-semibold text-orange-700 hover:underline"
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          disabled={busyId === liked.dishId}
                          onClick={() =>
                            void handleFeedback(
                              liked.dishId,
                              "CLEAR_SENTIMENT",
                              liked.dishName
                            )
                          }
                          className="text-[11px] font-semibold text-slate-600 hover:underline"
                        >
                          Unlike
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Disliked Dishes */}
              {profile.dislikedDishes.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-rose-700">
                    Disliked Dishes ({profile.dislikedDishes.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {profile.dislikedDishes.map((disliked) => (
                      <div
                        key={disliked.dishId}
                        className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1"
                      >
                        <span className="font-medium text-slate-900">
                          {disliked.dishName} ({disliked.restaurantName})
                        </span>
                        <button
                          type="button"
                          disabled={busyId === disliked.dishId}
                          onClick={() =>
                            void handleFeedback(
                              disliked.dishId,
                              "CLEAR_SENTIMENT",
                              disliked.dishName
                            )
                          }
                          className="text-[11px] font-semibold text-rose-700 hover:underline"
                        >
                          Undo
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Saved Favorites */}
              {profile.favoriteDishes.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Saved Favorites ({profile.favoriteDishes.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {profile.favoriteDishes.map((fav) => (
                      <div
                        key={fav.dishId}
                        className="flex items-center gap-2 rounded-lg border border-orange-200 bg-orange-50/70 px-2.5 py-1"
                      >
                        <span className="font-medium text-slate-900">
                          {fav.dishName} ({fav.restaurantName})
                        </span>
                        <button
                          type="button"
                          disabled={busyId === fav.dishId}
                          onClick={() =>
                            void handleFeedback(
                              fav.dishId,
                              "UNFAVORITE",
                              fav.dishName
                            )
                          }
                          className="text-[11px] font-semibold text-rose-700 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3.5 text-xs">
          <span className="text-[11px] text-slate-500">
            Explicit diet &amp; allergen rules always override taste weights.
          </span>
          <button
            type="button"
            disabled={busyId === "reset"}
            onClick={() => void handleReset()}
            className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
          >
            Reset Taste Profile
          </button>
        </div>
      </div>
    </div>
  );
}
