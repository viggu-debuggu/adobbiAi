import { DietPreference } from "@prisma/client";
import type { AuthenticatedUser } from "./auth";
import { prisma } from "./db";
import { resolveDishImageUrl } from "./dish-images";
import { resolveCityCentroid } from "./eta";
import { calculateMaxAffordableSubtotal } from "./pricing";
import { validateDishSafetyForUser } from "./safety";

export type MealSlot = "breakfast" | "lunch" | "evening_snacks" | "dinner";
export type WeatherBucket = "RAINY_OR_COOL" | "HOT_OR_SUNNY" | "MODERATE";

export interface LiveWeatherSnapshot {
  available: boolean;
  provider: string;
  city: string;
  conditionLabel: string | null;
  weatherBucket: WeatherBucket | null;
  temperatureC: number | null;
  precipitationMm: number | null;
  weatherCode: number | null;
  reason: string | null;
}

export interface ContextualDishRecommendation {
  dishId: string;
  name: string;
  price: number;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  imageUrl: string;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  city: string;
  reasonTag: string;
}

export interface ContextualSuggestionsResult {
  mealSlot: MealSlot;
  mealSlotLabel: string;
  localHour: number;
  timeZone: string;
  weather: LiveWeatherSnapshot;
  recommendedCategories: string[];
  disclaimer: string;
  suggestions: ContextualDishRecommendation[];
}

const MEAL_SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: "Breakfast Picks",
  lunch: "Lunch Picks",
  evening_snacks: "Evening Snacks Picks",
  dinner: "Dinner Picks",
};

const MEAL_KEYWORDS: Record<MealSlot, string[]> = {
  breakfast: ["dosa", "idli", "vada", "upma", "paratha", "poha", "khichdi"],
  lunch: ["biryani", "thali", "dal", "paneer", "rice", "curry", "rogan"],
  evening_snacks: ["puri", "chaat", "bhel", "pav", "dabeli", "roll", "chikki", "manchurian"],
  dinner: ["biryani", "paneer", "butter", "chicken", "mutton", "noodles", "dal", "prawn"],
};

const WEATHER_KEYWORDS: Record<WeatherBucket, string[]> = {
  RAINY_OR_COOL: ["soup", "dosa", "khichdi", "biryani", "paratha", "pakora", "bhaji", "curry"],
  HOT_OR_SUNNY: ["salad", "chaat", "puri", "curd", "custard", "brownie", "rasmalai", "idli"],
  MODERATE: [],
};

const WEATHER_CATEGORIES: Record<MealSlot, string[]> = {
  breakfast: ["South Indian Tiffins", "Parathas & Light Grains", "Wholesome Bowls"],
  lunch: ["Thalis & Meals", "Biryani & Curries", "Rice Bowls"],
  evening_snacks: ["Street Chaat & Snacks", "Light Rolls & Starters", "Balanced Mini Meals"],
  dinner: ["Classic Curries & Biryani", "Tandoor & Wok Specials", "Comfort Bowls"],
};

export function resolveLocalHour(timeZone?: string | null, explicitHour?: number): {
  hour: number;
  timeZone: string;
} {
  const safeTz = timeZone?.trim() || "Asia/Kolkata";
  if (explicitHour !== undefined && Number.isInteger(explicitHour) && explicitHour >= 0 && explicitHour <= 23) {
    return { hour: explicitHour, timeZone: safeTz };
  }
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: safeTz,
      hour: "numeric",
      hour12: false,
    });
    const parsed = Number(formatter.format(new Date()));
    if (Number.isFinite(parsed)) {
      return { hour: parsed % 24, timeZone: safeTz };
    }
  } catch {
    // Fallback cleanly if caller passes invalid IANA timezone
  }
  return { hour: new Date().getUTCHours(), timeZone: "UTC" };
}

export function detectMealSlot(hour: number, override?: MealSlot): MealSlot {
  if (override) return override;
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 19) return "evening_snacks";
  return "dinner";
}

function classifyOpenMeteoWeather(
  code: number | null,
  temperatureC: number | null,
  precipitationMm: number | null
): { conditionLabel: string; bucket: WeatherBucket } {
  const rainyCodes = new Set([51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99]);
  if ((precipitationMm != null && precipitationMm > 0.2) || (code != null && rainyCodes.has(code))) {
    return { conditionLabel: "Rainy / Wet", bucket: "RAINY_OR_COOL" };
  }
  if (temperatureC != null && temperatureC <= 21) {
    return { conditionLabel: "Cool / Breezy", bucket: "RAINY_OR_COOL" };
  }
  if (temperatureC != null && temperatureC >= 31) {
    return { conditionLabel: "Warm / Sunny", bucket: "HOT_OR_SUNNY" };
  }
  return { conditionLabel: "Pleasant / Moderate", bucket: "MODERATE" };
}

export async function fetchCityWeather(
  city: string,
  options?: {
    fetchFn?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<LiveWeatherSnapshot> {
  if (process.env.ENABLE_LIVE_WEATHER === "false") {
    return {
      available: false,
      provider: "open-meteo",
      city,
      conditionLabel: null,
      weatherBucket: null,
      temperatureC: null,
      precipitationMm: null,
      weatherCode: null,
      reason: "Live weather disabled; using time-of-day recommendations only.",
    };
  }

  const coords = resolveCityCentroid(city);
  if (!coords) {
    return {
      available: false,
      provider: "open-meteo",
      city,
      conditionLabel: null,
      weatherBucket: null,
      temperatureC: null,
      precipitationMm: null,
      weatherCode: null,
      reason: `No verified coordinates for city '${city}'; weather not fabricated.`,
    };
  }

  const fetchImpl = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 2500;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,precipitation,weather_code`;
    const res = await fetchImpl(url, {
      method: "GET",
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    if (!res.ok) {
      return {
        available: false,
        provider: "open-meteo",
        city,
        conditionLabel: null,
        weatherBucket: null,
        temperatureC: null,
        precipitationMm: null,
        weatherCode: null,
        reason: `Weather provider returned HTTP ${res.status}; weather not fabricated.`,
      };
    }

    const payload = (await res.json()) as {
      current?: {
        temperature_2m?: unknown;
        precipitation?: unknown;
        weather_code?: unknown;
      };
    };
    const temp =
      typeof payload?.current?.temperature_2m === "number"
        ? Number(payload.current.temperature_2m.toFixed(1))
        : null;
    const precip =
      typeof payload?.current?.precipitation === "number"
        ? Number(payload.current.precipitation.toFixed(2))
        : null;
    const code =
      typeof payload?.current?.weather_code === "number"
        ? payload.current.weather_code
        : null;

    if (temp === null && code === null) {
      return {
        available: false,
        provider: "open-meteo",
        city,
        conditionLabel: null,
        weatherBucket: null,
        temperatureC: null,
        precipitationMm: null,
        weatherCode: null,
        reason: "Incomplete weather payload; weather not fabricated.",
      };
    }

    const classified = classifyOpenMeteoWeather(code, temp, precip);
    return {
      available: true,
      provider: "open-meteo",
      city,
      conditionLabel: classified.conditionLabel,
      weatherBucket: classified.bucket,
      temperatureC: temp,
      precipitationMm: precip,
      weatherCode: code,
      reason: null,
    };
  } catch {
    return {
      available: false,
      provider: "open-meteo",
      city,
      conditionLabel: null,
      weatherBucket: null,
      temperatureC: null,
      precipitationMm: null,
      weatherCode: null,
      reason: "Live weather service unavailable; falling back to meal-time safe picks without fabricating weather.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function getContextualDishSuggestions(
  user: AuthenticatedUser,
  options?: {
    city?: string;
    timeZone?: string;
    hourOverride?: number;
    mealSlotOverride?: MealSlot;
    limit?: number;
    fetchFn?: typeof fetch;
    weatherTimeoutMs?: number;
  }
): Promise<ContextualSuggestionsResult> {
  const city = options?.city?.trim() || user.profile?.defaultCity || "Bengaluru";
  const { hour, timeZone } = resolveLocalHour(options?.timeZone, options?.hourOverride);
  const mealSlot = detectMealSlot(hour, options?.mealSlotOverride);
  const weather = await fetchCityWeather(city, {
    fetchFn: options?.fetchFn,
    timeoutMs: options?.weatherTimeoutMs,
  });

  const maxAffordableDish =
    user.preferences?.budgetLimit != null
      ? calculateMaxAffordableSubtotal(user.preferences.budgetLimit)
      : null;

  const dishes = await prisma.dish.findMany({
    where: {
      restaurant: {
        isOpen: true,
        city: { equals: city, mode: "insensitive" },
      },
      allergensVerified: true,
      ...(maxAffordableDish != null ? { price: { lte: maxAffordableDish } } : {}),
    },
    include: { restaurant: true },
    take: 400,
    orderBy: [{ restaurant: { rating: "desc" } }, { price: "asc" }],
  });

  const userDiet = (user.preferences?.diet ?? "veg") as DietPreference;
  const userAllergens = user.preferences?.allergens ?? [];
  const mealWords = MEAL_KEYWORDS[mealSlot];
  const weatherWords = weather.weatherBucket ? WEATHER_KEYWORDS[weather.weatherBucket] : [];

  const scored: Array<{ score: number; rec: ContextualDishRecommendation }> = [];
  for (const dish of dishes) {
    const check = validateDishSafetyForUser(dish, dish.restaurant, {
      diet: userDiet,
      allergens: userAllergens,
    });
    if (!check.valid) continue;

    const hay = `${dish.name} ${dish.restaurant.cuisine}`.toLowerCase();
    let score = dish.restaurant.rating;
    let mealMatch = false;
    let weatherMatch = false;

    for (const w of mealWords) {
      if (hay.includes(w)) {
        score += 4;
        mealMatch = true;
      }
    }
    for (const w of weatherWords) {
      if (hay.includes(w)) {
        score += 3;
        weatherMatch = true;
      }
    }

    const reasonTag =
      weather.available && weatherMatch
        ? `${MEAL_SLOT_LABELS[mealSlot].replace(" Picks", "")} + ${weather.conditionLabel}`
        : mealMatch
          ? `Ideal for ${MEAL_SLOT_LABELS[mealSlot].replace(" Picks", "")}`
          : `Top rated in ${dish.restaurant.city}`;

    scored.push({
      score,
      rec: {
        dishId: dish.id,
        name: dish.name,
        price: dish.price,
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        spiceLevel: dish.spiceLevel,
        imageUrl: resolveDishImageUrl(dish.name, dish.imageUrl),
        restaurantId: dish.restaurantId,
        restaurantName: dish.restaurant.name,
        cuisine: dish.restaurant.cuisine,
        city: dish.restaurant.city,
        reasonTag,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score || a.rec.price - b.rec.price);
  const limit = Math.min(Math.max(1, options?.limit ?? 6), 12);

  return {
    mealSlot,
    mealSlotLabel: MEAL_SLOT_LABELS[mealSlot],
    localHour: hour,
    timeZone,
    weather,
    recommendedCategories: WEATHER_CATEGORIES[mealSlot],
    disclaimer:
      "Read-only meal suggestions filtered by your verified diet and allergens; review before adding to cart.",
    suggestions: scored.slice(0, limit).map((s) => s.rec),
  };
}
