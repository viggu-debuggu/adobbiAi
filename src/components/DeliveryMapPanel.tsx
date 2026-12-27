"use client";

import { useState } from "react";
import type { UiOrder } from "@/lib/frontend-api";

interface DeliveryMapPanelProps {
  order: UiOrder;
  remainingSeconds?: number | null;
}

function formatCountdown(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function DeliveryMapPanel({
  order,
  remainingSeconds,
}: DeliveryMapPanelProps) {
  const [showOsmEmbed, setShowOsmEmbed] = useState(false);

  const hasRestaurantCoords =
    typeof order.restaurant.lat === "number" &&
    typeof order.restaurant.lng === "number" &&
    Number.isFinite(order.restaurant.lat) &&
    Number.isFinite(order.restaurant.lng);

  const restLat = order.restaurant.lat ?? null;
  const restLng = order.restaurant.lng ?? null;

  const hasVerifiedDeliveryCoords = Boolean(
    order.deliveryCoordinates && !order.deliveryCoordinates.usedFallback
  );
  const destLat = hasVerifiedDeliveryCoords
    ? order.deliveryCoordinates!.lat
    : null;
  const destLng = hasVerifiedDeliveryCoords
    ? order.deliveryCoordinates!.lng
    : null;

  const distanceKm = order.deliveryCoordinates?.distanceKm ?? null;

  if (!hasRestaurantCoords || restLat === null || restLng === null) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
        <div className="font-semibold text-slate-900">
          Location &amp; Delivery ETA
        </div>
        <p className="mt-1">
          Coordinates are unavailable for this restaurant. Backend ETA: ~
          {order.etaMinutes} min.
        </p>
      </div>
    );
  }

  const destinationParam =
    destLat !== null && destLng !== null
      ? `${destLat},${destLng}`
      : encodeURIComponent(
          `${order.deliveryAddress || order.restaurant.city}, ${order.restaurant.city}`
        );
  const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${restLat},${restLng}&destination=${destinationParam}&travelmode=driving`;

  const focusMinLat =
    destLat !== null ? Math.min(restLat, destLat) - 0.02 : restLat - 0.015;
  const focusMaxLat =
    destLat !== null ? Math.max(restLat, destLat) + 0.02 : restLat + 0.015;
  const focusMinLng =
    destLng !== null ? Math.min(restLng, destLng) - 0.02 : restLng - 0.015;
  const focusMaxLng =
    destLng !== null ? Math.max(restLng, destLng) + 0.02 : restLng + 0.015;

  const osmEmbedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${focusMinLng}%2C${focusMinLat}%2C${focusMaxLng}%2C${focusMaxLat}&layer=mapnik&marker=${restLat}%2C${restLng}`;

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div>
          <div className="text-xs font-semibold text-slate-900">
            Verified Locations &amp; Maps
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            ETA: ~{order.etaMinutes} min (prep + travel)
            {remainingSeconds != null && remainingSeconds > 0
              ? ` · ${formatCountdown(remainingSeconds)} remaining`
              : ""}
            {distanceKm != null ? ` · ~${distanceKm} km distance` : ""}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowOsmEmbed((v) => !v)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            {showOsmEmbed ? "Location Details" : "OpenStreetMap View"}
          </button>
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
          >
            Open in Google Maps ↗
          </a>
        </div>
      </div>

      {showOsmEmbed ? (
        <div className="relative h-56 w-full bg-slate-100">
          <iframe
            title={`Restaurant map for ${order.orderNumber}`}
            src={osmEmbedUrl}
            className="h-full w-full border-0"
            loading="lazy"
          />
        </div>
      ) : (
        <div className="grid gap-3 bg-slate-50/70 p-4 sm:grid-cols-2 text-xs">
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-orange-700">
              <span className="h-2 w-2 rounded-full bg-orange-600" />
              Restaurant Location
            </div>
            <div className="mt-1 font-semibold text-slate-900">
              {order.restaurant.name}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {order.restaurant.city} · {order.restaurant.cuisine}
            </div>
            <div className="mt-1.5 font-mono text-[11px] text-slate-700">
              {restLat.toFixed(4)}, {restLng.toFixed(4)}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
              <span className="h-2 w-2 rounded-full bg-emerald-600" />
              Delivery Destination
            </div>
            <div className="mt-1 font-semibold text-slate-900">
              {order.deliveryAddress || `${order.restaurant.city} address`}
            </div>
            <div className="mt-1.5 font-mono text-[11px] text-slate-700">
              {hasVerifiedDeliveryCoords && destLat !== null && destLng !== null
                ? `${destLat.toFixed(4)}, ${destLng.toFixed(4)}`
                : `Address text only (${order.restaurant.city} centroid used for ETA fallback)`}
            </div>
          </div>
        </div>
      )}

      <div className="border-t border-slate-100 bg-slate-50 px-4 py-2 text-[11px] text-slate-500">
        Turn-by-turn road routing and live courier telemetry are not in the
        dataset; use Google Maps for navigation. ETA comes from backend prep
        time and Haversine distance.
      </div>
    </div>
  );
}
