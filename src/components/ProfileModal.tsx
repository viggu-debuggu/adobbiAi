"use client";

import { FormEvent, useState } from "react";
import {
  ALLERGEN_CATEGORIES,
  CITIES,
  DietPreference,
  SUPPORTED_DIETS,
} from "@twiggy/shared";
import {
  ApiClientError,
  updateProfile,
  type UiUser,
} from "@/lib/frontend-api";

interface ProfileModalProps {
  user: UiUser;
  onClose: () => void;
  onUpdated: (user: UiUser) => void;
}

export function ProfileModal({ user, onClose, onUpdated }: ProfileModalProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [city, setCity] = useState(user.city);
  const [diet, setDiet] = useState<DietPreference>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState<string>(
    user.budget != null ? String(user.budget) : ""
  );
  const [deliveryAddress, setDeliveryAddress] = useState(user.deliveryAddress);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleAllergen(token: string) {
    setAllergens((prev) =>
      prev.includes(token) ? prev.filter((a) => a !== token) : [...prev, token]
    );
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const parsedBudget = budget.trim() ? Number(budget.trim()) : null;
      const updated = await updateProfile({
        fullName: fullName.trim(),
        city,
        diet,
        allergens,
        budget:
          parsedBudget && Number.isFinite(parsedBudget) && parsedBudget > 0
            ? Math.round(parsedBudget)
            : null,
        deliveryAddress: deliveryAddress.trim(),
      });
      onUpdated(updated);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to save profile changes."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h2
            id="profile-modal-title"
            className="text-base font-semibold text-slate-900"
          >
            Dietary & Delivery Profile
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile modal"
            className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
          >
            Close
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSave} className="mt-4 space-y-3.5">
          <div>
            <label
              htmlFor="profile-name"
              className="block text-xs font-medium text-slate-700"
            >
              Name
            </label>
            <input
              id="profile-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="profile-city"
                className="block text-xs font-medium text-slate-700"
              >
                City
              </label>
              <select
                id="profile-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm outline-none focus:border-orange-500"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="profile-diet"
                className="block text-xs font-medium text-slate-700"
              >
                Diet
              </label>
              <select
                id="profile-diet"
                value={diet}
                onChange={(e) => setDiet(e.target.value as DietPreference)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm outline-none focus:border-orange-500"
              >
                {SUPPORTED_DIETS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700">
              Allergens
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {ALLERGEN_CATEGORIES.map((token) => {
                const selected = allergens.includes(token);
                return (
                  <button
                    key={token}
                    type="button"
                    onClick={() => toggleAllergen(token)}
                    aria-pressed={selected}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                      selected
                        ? "border-orange-600 bg-orange-50 text-orange-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                    }`}
                  >
                    {token.replace("_", " ")}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-budget"
              className="block text-xs font-medium text-slate-700"
            >
              Default budget (INR)
            </label>
            <input
              id="profile-budget"
              type="number"
              min={50}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="Optional"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
            />
          </div>

          <div>
            <label
              htmlFor="profile-address"
              className="block text-xs font-medium text-slate-700"
            >
              Delivery address
            </label>
            <input
              id="profile-address"
              type="text"
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
