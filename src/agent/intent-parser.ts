import { normalizeAllergenName } from "@twiggy/shared";

export interface ExtractedIntentSignals {
  requestedDiet: "veg" | "jain" | "eggetarian" | "nonveg" | null;
  requestedAllergens: string[];
  maxBudget: number | null;
  maxDeliveryEta: number | null;
  maxSpiceLevel: number | null;
  spicePreference: "spicy" | "mild" | null;
  cityMentioned: string | null;
  cuisineMentioned: string | null;
  quantityMentioned: number | null;
  isExplicitConfirmation: boolean;
  isAmbiguous: boolean;
  ambiguousReason: string | null;
}

const KNOWN_CITIES = [
  "Bengaluru",
  "Bangalore",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
];

const KNOWN_CUISINES = [
  "South Indian",
  "North Indian",
  "Chinese",
  "Biryani",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
];

const NON_CONFIRMATION_PATTERNS = [
  /\bmaybe\b/i,
  /\blooks\s+good\b/i,
  /\bshow\s+me\b/i,
  /\bhow\s+much\b/i,
  /\bchange\b/i,
  /\bswap\b/i,
  /\bwait\b/i,
  /\bnot\s+yet\b/i,
  /\bcancel\b/i,
  /\bno\b/i,
  /\?$/,
];

const EXPLICIT_CONFIRMATION_PATTERNS = [
  /^\s*(yes|yep|yeah|confirm|confirmed|approve|approved|place it|place the order|place order|confirm order|go ahead|proceed)\b/i,
  /\b(yes[,\s]+please\s+)?(place|confirm|submit|complete)\s+(the\s+)?order\b/i,
  /\bconfirm\s+(the\s+)?(total|amount|high[- ]value|order)\b/i,
  /\bplace\s+it\s+now\b/i,
  /\bi\s+(confirm|approve)\b/i,
];

export function isExplicitOrderConfirmation(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed) return false;

  for (const pattern of NON_CONFIRMATION_PATTERNS) {
    if (pattern.test(trimmed)) {
      return false;
    }
  }

  return EXPLICIT_CONFIRMATION_PATTERNS.some((pattern) =>
    pattern.test(trimmed)
  );
}

export function extractIntentSignals(
  message: string,
  options: { hasPriorMessages?: boolean; hasCartItems?: boolean } = {}
): ExtractedIntentSignals {
  const lower = message.trim().toLowerCase();

  let requestedDiet: ExtractedIntentSignals["requestedDiet"] = null;
  if (/\bjain\b/.test(lower)) requestedDiet = "jain";
  else if (/\beggetarian\b/.test(lower)) requestedDiet = "eggetarian";
  else if (/\bnon[- ]?veg\b/.test(lower)) requestedDiet = "nonveg";
  else if (/\bvegetarian\b|\bveg\b/.test(lower)) requestedDiet = "veg";

  const allergenMatches: string[] = [];
  const allergenKeywords = [
    "peanuts",
    "peanut",
    "dairy",
    "milk",
    "gluten",
    "wheat",
    "shellfish",
    "prawn",
    "prawns",
    "soy",
    "soya",
    "tree nut",
    "tree nuts",
    "cashew",
    "almond",
    "egg",
    "eggs",
  ];
  if (/\b(no|without|allergic|allergy|free|avoid)\b/.test(lower)) {
    for (const kw of allergenKeywords) {
      if (lower.includes(kw)) {
        allergenMatches.push(normalizeAllergenName(kw));
      }
    }
  }
  const requestedAllergens = [...new Set(allergenMatches)];

  let maxBudget: number | null = null;
  const budgetMatch = lower.match(
    /(?:under|below|max|within|budget(?:\s+of)?|less\s+than)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})/i
  );
  if (budgetMatch) {
    maxBudget = Number(budgetMatch[1]);
  }

  let maxDeliveryEta: number | null = null;
  const etaMatch = lower.match(
    /(?:within|under|in|less\s+than|arriving\s+(?:in|within))\s*(\d{1,3})\s*(?:min|mins|minutes)\b/i
  );
  if (etaMatch) {
    maxDeliveryEta = Number(etaMatch[1]);
  }

  let maxSpiceLevel: number | null = null;
  let spicePreference: ExtractedIntentSignals["spicePreference"] = null;
  const spiceMatch = lower.match(/spice(?:\s+level)?\s*(?:<=|under|max|is)?\s*(\d)/);
  if (spiceMatch) {
    maxSpiceLevel = Math.min(5, Math.max(0, Number(spiceMatch[1])));
  } else if (/\bless spicy\b|\bmild\b|\bnot spicy\b/.test(lower)) {
    spicePreference = "mild";
    maxSpiceLevel = 2;
  } else if (/\bspicy\b|\bhot\b/.test(lower)) {
    spicePreference = "spicy";
  }

  const cityMentioned =
    KNOWN_CITIES.find((c) => lower.includes(c.toLowerCase())) ?? null;

  const cuisineMentioned =
    KNOWN_CUISINES.find((c) => lower.includes(c.toLowerCase())) ?? null;

  let quantityMentioned: number | null = null;
  const numWordMap: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    ten: 10,
  };
  const digitQty = lower.match(/\b(\d{1,2})\s*(?:x|plates?|bowls?|orders?|biryanis?|dishes?|items?)\b/);
  if (digitQty) {
    quantityMentioned = Number(digitQty[1]);
  } else {
    for (const [word, val] of Object.entries(numWordMap)) {
      if (new RegExp(`\\bmake it ${word}\\b|\\bfor ${word}\\b`).test(lower)) {
        quantityMentioned = val;
        break;
      }
    }
  }

  let isAmbiguous = false;
  let ambiguousReason: string | null = null;
  const noContext = !options.hasPriorMessages && !options.hasCartItems;

  if (
    /^\s*(order\s+food|something\s+nice|surprise\s+me|anything|get\s+food)\s*[.!]?\s*$/i.test(
      lower
    )
  ) {
    isAmbiguous = true;
    ambiguousReason = "Food type, cuisine, or dish was not specified.";
  } else if (/^\s*(make\s+it\s+two|order\s+it|add\s+that|yes)\s*[.!]?\s*$/i.test(lower) && noContext) {
    isAmbiguous = true;
    ambiguousReason = "No dish is currently selected in context or cart.";
  }

  return {
    requestedDiet,
    requestedAllergens,
    maxBudget,
    maxDeliveryEta,
    maxSpiceLevel,
    spicePreference,
    cityMentioned:
      cityMentioned?.toLowerCase() === "bangalore"
        ? "Bengaluru"
        : cityMentioned,
    cuisineMentioned,
    quantityMentioned,
    isExplicitConfirmation: isExplicitOrderConfirmation(message),
    isAmbiguous,
    ambiguousReason,
  };
}
