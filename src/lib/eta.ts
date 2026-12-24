export interface Coordinates {
  lat: number;
  lng: number;
}

/**
 * Deterministic city centroids for the 6 supported dataset cities.
 * Used as a fallback whenever user delivery coordinates are omitted.
 */
export const CITY_CENTROIDS: Record<string, Coordinates> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  pune: { lat: 18.5204, lng: 73.8567 },
  chennai: { lat: 13.0827, lng: 80.2707 },
};

const UNKNOWN_CITY_FALLBACK_DISTANCE_KM = 6;
const TRAVEL_MINUTES_PER_KM = 2.5;
const BASE_DISPATCH_MINUTES = 4;
const MIN_TRAVEL_MINUTES = 5;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  a: Coordinates,
  b: Coordinates
): number {
  const earthRadiusKm = 6371;
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Number((earthRadiusKm * c).toFixed(2));
}

export interface CalculateDeliveryEtaInput {
  prepMinutes: number;
  restaurantLat?: number | null;
  restaurantLng?: number | null;
  restaurantCity: string;
  userLat?: number | null;
  userLng?: number | null;
  userCity?: string | null;
}

export interface DeliveryEtaResult {
  prepMinutes: number;
  travelMinutes: number;
  etaMinutes: number;
  distanceKm: number;
  usedFallbackCoordinates: boolean;
}

export function resolveCityCentroid(city?: string | null): Coordinates | null {
  if (!city) return null;
  const key = city.trim().toLowerCase();
  return CITY_CENTROIDS[key] ?? null;
}

/**
 * Deterministic Delivery ETA = Preparation Time + Travel Time.
 */
export function calculateDeliveryETA(
  input: CalculateDeliveryEtaInput
): DeliveryEtaResult {
  const prepMinutes = Math.max(1, Math.round(input.prepMinutes));

  const hasRestaurantCoords =
    input.restaurantLat != null &&
    input.restaurantLng != null &&
    Number.isFinite(input.restaurantLat) &&
    Number.isFinite(input.restaurantLng);

  const hasUserCoords =
    input.userLat != null &&
    input.userLng != null &&
    Number.isFinite(input.userLat) &&
    Number.isFinite(input.userLng);

  let distanceKm: number;
  let usedFallbackCoordinates = false;

  if (hasRestaurantCoords && hasUserCoords) {
    distanceKm = haversineDistanceKm(
      { lat: input.restaurantLat!, lng: input.restaurantLng! },
      { lat: input.userLat!, lng: input.userLng! }
    );
  } else {
    usedFallbackCoordinates = true;
    const restaurantPoint = hasRestaurantCoords
      ? { lat: input.restaurantLat!, lng: input.restaurantLng! }
      : resolveCityCentroid(input.restaurantCity);

    const userPoint =
      resolveCityCentroid(input.userCity) ??
      resolveCityCentroid(input.restaurantCity);

    if (restaurantPoint && userPoint) {
      distanceKm = haversineDistanceKm(restaurantPoint, userPoint);
    } else {
      distanceKm = UNKNOWN_CITY_FALLBACK_DISTANCE_KM;
    }
  }

  const travelMinutes = Math.max(
    MIN_TRAVEL_MINUTES,
    Math.round(distanceKm * TRAVEL_MINUTES_PER_KM) + BASE_DISPATCH_MINUTES
  );

  return {
    prepMinutes,
    travelMinutes,
    etaMinutes: prepMinutes + travelMinutes,
    distanceKm,
    usedFallbackCoordinates,
  };
}
