import { normalizeAllergenName } from "@twiggy/shared";

export interface ExtractedModificationIntent {
  isModificationRequest: boolean;
  sourceQuery?: string;
  targetQuery?: string;
  targetQuantity?: number;
  removeOnly?: boolean;
  wantsMoreProtein?: boolean;
  isDietSwitchOrderIntent: boolean;
  confirmJainOverride: boolean;
  isModificationConfirmation: boolean;
}

export interface ExtractedNutritionIntent {
  hasNutritionRequest: boolean;
  minProteinG: number | null;
  maxCalories: number | null;
  maxCarbsG: number | null;
  maxFatG: number | null;
  minFiberG: number | null;
  maxSodiumMg: number | null;
  mealType: "breakfast" | "lunch" | "dinner" | "snacks" | null;
}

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
  nutrition: ExtractedNutritionIntent;
  modification: ExtractedModificationIntent;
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
  /\bshayad\b/i,
  /शायद/,
  /\blooks\s+good\b/i,
  /\bshow\s+me\b/i,
  /\bdikhao\b/i,
  /दिखाओ/,
  /\bhow\s+much\b/i,
  /\bkitna\b/i,
  /कितना|कितने/,
  /\bchange\b/i,
  /\bbadlo\b/i,
  /बदलो/,
  /\bswap\b/i,
  /\bhatao\b/i,
  /\bnikalo\b/i,
  /हटाओ|निकालो/,
  /\bwait\b/i,
  /\bruko\b/i,
  /रुको/,
  /\bnot\s+yet\b/i,
  /\bcancel\b/i,
  /\bnahi\b/i,
  /नहीं|मत/,
  /\bno\b/i,
  /[?？]$/,
];

const EXPLICIT_CONFIRMATION_PATTERNS = [
  /^\s*(yes|yep|yeah|confirm|confirmed|approve|approved|place it|place the order|place order|confirm order|go ahead|proceed)\b/i,
  /\b(yes[,\s]+please\s+)?(place|confirm|submit|complete)\s+(the\s+)?order\b/i,
  /\b(haan|ha|hanji)?\s*(order\s+)?(confirm|place)\s+(karo|kar\s+do|kardo|kar\s+dijiye)\b/i,
  /(हाँ|जी\s*हाँ)[,\s]*(मेरा\s*)?(ऑर्डर\s*)?(पक्का|कन्फर्म|प्लेस|कर\s*दें|कर\s*दो|करें)/,
  /(ऑर्डर\s*(पक्का|कन्फर्म|प्लेस)\s*(करें|करो|कर\s*दें|कर\s*दो))/,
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

export function isModificationConfirmation(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed) return false;
  for (const pattern of NON_CONFIRMATION_PATTERNS) {
    if (pattern.test(trimmed)) {
      return false;
    }
  }
  return (
    isExplicitOrderConfirmation(trimmed) ||
    /^\s*(?:yes|yep|yeah|ok|okay|sure|haan|ha|hanji|confirm|confirmed|do\s+it|go\s+ahead|proceed|badal\s+do|kar\s+do|kardo|switch\s+it|replace\s+it)\b/i.test(
      trimmed
    ) ||
    /^\s*(?:हाँ|जी\s*हाँ|ठीक\s*है)?[,\s]*(?:बदल\s*दें|बदल\s*दो|कर\s*दें|कर\s*दो|पक्का|हाँ)\s*[.।!]?\s*$/.test(
      trimmed
    )
  );
}

function parseNutritionIntent(message: string, lower: string): ExtractedNutritionIntent {
  let minProteinG: number | null = null;
  const protMatch =
    lower.match(/(?:at\s+least|min(?:imum)?|>=?)\s*(\d{1,3})\s*(?:g|grams?)\s*(?:of\s+)?protein/i) ??
    lower.match(/(\d{1,3})\s*(?:g|grams?)\s*(?:of\s+)?protein/i) ??
    message.match(/(\d{1,3})\s*(?:ग्राम|g)?\s*प्रोटीन/);
  if (protMatch) {
    minProteinG = Number(protMatch[1]);
  } else if (
    /high[- ]protein|more\s+protein|higher\s+protein|zyada\s+protein|ज्यादा\s*प्रोटीन|अधिक\s*प्रोटीन|हाई\s*प्रोटीन/i.test(
      message
    )
  ) {
    minProteinG = 20;
  }

  let maxCalories: number | null = null;
  const calMatch =
    lower.match(
      /(?:under|below|less\s+than|max(?:imum)?|<=?|within)\s*(\d{2,4})\s*(?:calories?|kcal|cals)\b/i
    ) ??
    lower.match(/(\d{2,4})\s*(?:calories?|kcal|cals)\s*(?:ke\s+andar|se\s+kam|or\s+less|ya\s+kam)\b/i) ??
    message.match(/(\d{2,4})\s*(?:कैलोरी|kcal)\s*(?:के\s*अंदर|से\s*कम)/);
  if (calMatch) {
    maxCalories = Number(calMatch[1]);
  } else if (/low[- ]calorie|kam\s+calorie|कम\s*कैलोरी/i.test(message)) {
    maxCalories = 500;
  }

  let maxCarbsG: number | null = null;
  const carbMatch = lower.match(
    /(?:under|below|less\s+than|max(?:imum)?)\s*(\d{1,3})\s*(?:g|grams?)?\s*(?:of\s+)?carb/i
  );
  if (carbMatch) maxCarbsG = Number(carbMatch[1]);
  else if (/low[- ]carb/i.test(lower)) maxCarbsG = 40;

  let maxFatG: number | null = null;
  const fatMatch = lower.match(
    /(?:under|below|less\s+than|max(?:imum)?)\s*(\d{1,3})\s*(?:g|grams?)?\s*(?:of\s+)?fat/i
  );
  if (fatMatch) maxFatG = Number(fatMatch[1]);
  else if (/low[- ]fat/i.test(lower)) maxFatG = 18;

  let minFiberG: number | null = null;
  const fiberMatch = lower.match(
    /(?:at\s+least|min(?:imum)?)\s*(\d{1,3})\s*(?:g|grams?)?\s*(?:of\s+)?fib(?:er|re)/i
  );
  if (fiberMatch) minFiberG = Number(fiberMatch[1]);
  else if (/high[- ]fib(?:er|re)/i.test(lower)) minFiberG = 5;

  let maxSodiumMg: number | null = null;
  const sodiumMatch = lower.match(
    /(?:under|below|less\s+than|max(?:imum)?)\s*(\d{2,4})\s*(?:mg)?\s*(?:of\s+)?sodium/i
  );
  if (sodiumMatch) maxSodiumMg = Number(sodiumMatch[1]);
  else if (/low[- ]sodium/i.test(lower)) maxSodiumMg = 600;

  let mealType: ExtractedNutritionIntent["mealType"] = null;
  if (/\bbreakfast\b|\bnashta\b/i.test(lower) || /नाश्ता|ब्रेकफास्ट/.test(message)) {
    mealType = "breakfast";
  } else if (/\blunch\b|\bdopahar\b/i.test(lower) || /लंच|दोपहर/.test(message)) {
    mealType = "lunch";
  } else if (/\bdinner\b|\braat\b/i.test(lower) || /डिनर|रात\s*का\s*खाना/.test(message)) {
    mealType = "dinner";
  } else if (/\bsnacks?\b/i.test(lower) || /स्नैक्स|हल्का[- ]फुल्का/.test(message)) {
    mealType = "snacks";
  }

  const hasNutritionRequest = Boolean(
    minProteinG != null ||
      maxCalories != null ||
      maxCarbsG != null ||
      maxFatG != null ||
      minFiberG != null ||
      maxSodiumMg != null ||
      mealType != null ||
      /\b(protein|calories?|kcal|nutrition|nutritional|macro|macros|proteen)\b/i.test(
        lower
      ) ||
      /प्रोटीन|कैलोरी|पोषण/.test(message)
  );

  return {
    hasNutritionRequest,
    minProteinG,
    maxCalories,
    maxCarbsG,
    maxFatG,
    minFiberG,
    maxSodiumMg,
    mealType,
  };
}

function parseModificationIntent(
  message: string,
  lower: string,
  quantityMentioned: number | null
): ExtractedModificationIntent {
  const isDietSwitchOrderIntent =
    /\b(?:change|switch|make|convert)\s+(?:my\s+|this\s+)?(?:vegetarian\s+|veg\s+|non[- ]?veg(?:etarian)?\s+)?order\s+(?:to\s+)?(?:completely\s+)?(?:vegetarian|veg|non[- ]?veg(?:etarian)?|eggetarian)\b/i.test(
      lower
    ) ||
    /\bswitch\s+back\s+to\s+(?:vegetarian|veg)\b/i.test(lower) ||
    /\border\s+.+?\s+instead\s+of\s+.+/i.test(lower) ||
    /\bchange\s+(?:my\s+)?order\s+preference\b/i.test(lower) ||
    /(?:ऑर्डर\s*को\s*(?:नॉन[- ]?वेज|शाकाहारी|वेज)|शाकाहारी\s*से\s*नॉन[- ]?वेज)/.test(
      message
    );

  const confirmJainOverride =
    /\b(?:override|change|switch|ignore|disable)\s+(?:the\s+|my\s+)?jain\b/i.test(
      lower
    ) ||
    /\b(?:switch|change)\s+(?:my\s+)?(?:order\s+)?(?:diet|preference)\s+from\s+jain\b/i.test(
      lower
    ) ||
    /\bnot\s+jain\s+for\s+this\s+order\b/i.test(lower) ||
    /जैन\s*(?:नियम|प्राथमिकता|प्रतिबंध)?\s*(?:बदल|हटा)/.test(message);

  // Explicit source->target replacement phrases in EN, Hinglish, HI
  let sourceQuery: string | undefined;
  let targetQuery: string | undefined;
  let removeOnly = false;
  const wantsMoreProtein =
    /(?:replace|change|swap).*(?:more\s+protein|higher\s+protein|zyada\s+protein|ज्यादा\s*प्रोटीन)/i.test(
      message
    );

  const enChangeMatch = message.match(
    /(?:change|replace)\s+(?:my\s+)?(?:\d+\s+|two\s+|three\s+|ek\s+|do\s+)?([a-zA-Z\s]+?)\s+(?:to|with)\s+(?:an?\s+option\s+(?:below|under)\s+\d+\s*(?:cal\w*|kcal)|\d+\s+|two\s+|three\s+)?([a-zA-Z\s]+)/i
  );
  const insteadMatch = message.match(
    /order\s+(?:a\s+|an\s+|some\s+)?([a-zA-Z\s]+?)\s+instead\s+of\s+(?:my\s+|the\s+)?([a-zA-Z\s]+)/i
  );
  const removeAddMatch = message.match(
    /remove\s+(?:the\s+)?([a-zA-Z\s]+?)\s+and\s+add\s+(?:the\s+)?([a-zA-Z\s]+)/i
  );
  const hinglishMatch = message.match(
    /([a-zA-Z\s]+?)\s+ki\s+jagah\s+([a-zA-Z\s]+?)\s+(?:kar\s*do|kardo|rakh\s*do|add\s*karo)/i
  );
  const hindiMatch = message.match(
    /([^\s,।?!]+(?:\s+[^\s,।?!]+){0,3})\s+(?:की\s*जगह|के\s*बदले)\s+([^\s,।?!]+(?:\s+[^\s,।?!]+){0,3})\s*(?:कर\s*दो|कर\s*दें|रख\s*दो)/
  );

  const cleanPart = (raw?: string) =>
    raw
      ?.replace(/\b(this dish|my order|completely|something containing|with|to|and|more|option|below|calories|kcal)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();

  if (insteadMatch) {
    targetQuery = cleanPart(insteadMatch[1]);
    sourceQuery = cleanPart(insteadMatch[2]);
  } else if (hinglishMatch) {
    sourceQuery = cleanPart(hinglishMatch[1]);
    targetQuery = cleanPart(hinglishMatch[2]);
  } else if (hindiMatch) {
    sourceQuery = cleanPart(hindiMatch[1]);
    targetQuery = cleanPart(hindiMatch[2]);
  } else if (removeAddMatch) {
    sourceQuery = cleanPart(removeAddMatch[1]);
    targetQuery = cleanPart(removeAddMatch[2]);
  } else if (enChangeMatch) {
    const candidateSource = cleanPart(enChangeMatch[1]);
    const candidateTarget = cleanPart(enChangeMatch[2]);
    if (candidateSource && candidateSource !== "this dish" && candidateSource !== "dish") {
      sourceQuery = candidateSource;
    }
    if (candidateTarget && candidateTarget.length >= 2) {
      targetQuery = candidateTarget;
    }
  }

  if (/^remove\s+(?:the\s+)?[a-zA-Z\s]+$/i.test(lower) && !targetQuery) {
    removeOnly = true;
    sourceQuery = cleanPart(message.replace(/^remove\s+(?:the\s+)?/i, ""));
  }

  const calThresholdReplace = /(?:change|replace)\s+(?:this\s+dish|it).*(?:below|under)\s+\d+\s*(?:cal|kcal)/i.test(
    lower
  );

  const isModificationRequest = Boolean(
    isDietSwitchOrderIntent ||
      insteadMatch ||
      hinglishMatch ||
      hindiMatch ||
      removeAddMatch ||
      wantsMoreProtein ||
      calThresholdReplace ||
      /(?:change|replace)\s+(?:my\s+|this\s+)?(?:dish|\d+\s+|[a-z]+\s+).*\s+(?:to|with)\s+/i.test(
        lower
      )
  );

  return {
    isModificationRequest,
    sourceQuery: sourceQuery || undefined,
    targetQuery: wantsMoreProtein || calThresholdReplace ? undefined : targetQuery || undefined,
    targetQuantity: quantityMentioned ?? undefined,
    removeOnly,
    wantsMoreProtein,
    isDietSwitchOrderIntent,
    confirmJainOverride,
    isModificationConfirmation: isModificationConfirmation(message),
  };
}

export function extractIntentSignals(
  message: string,
  options: { hasPriorMessages?: boolean; hasCartItems?: boolean } = {}
): ExtractedIntentSignals {
  const lower = message.trim().toLowerCase();

  let requestedDiet: ExtractedIntentSignals["requestedDiet"] = null;
  if (
    /\bjain\b|\bbina\s+pya?az\b|\bbina\s+lah?sun\b|\bno\s+onion\b|\bno\s+garlic\b/.test(
      lower
    ) ||
    /जैन|बिना\s*प्याज़|बिना\s*प्याज|बिना\s*लहसुन/.test(message)
  ) {
    requestedDiet = "jain";
  } else if (/\beggetarian\b|\banda\b/.test(lower) || /अंडा/.test(message)) {
    requestedDiet = "eggetarian";
  } else if (
    /\bnon[- ]?veg\b|\bchicken\b|\bmutton\b|\bfish\b/.test(lower) ||
    /नॉन[- ]?वेज|चिकन|मटन|मछली/.test(message)
  ) {
    requestedDiet = "nonveg";
  } else if (
    /\bvegetarian\b|\bshakahari\b|\bveg\b/.test(lower) ||
    /शाकाहारी|वेज/.test(message)
  ) {
    requestedDiet = "veg";
  }

  const allergenMatches: string[] = [];
  const allergenKeywords = [
    "peanuts",
    "peanut",
    "moongfali",
    "mungfali",
    "dairy",
    "milk",
    "doodh",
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
    "kaju",
    "almond",
    "badam",
    "egg",
    "eggs",
  ];
  const hinglishAllergenMap: Record<string, string> = {
    moongfali: "peanut",
    mungfali: "peanut",
    doodh: "dairy",
    kaju: "tree_nut",
    badam: "tree_nut",
  };
  if (
    /\b(no|without|allergic|allergy|free|avoid|bina|mat)\b/.test(lower) ||
    /बिना|एलर्जी|मत/.test(message)
  ) {
    for (const kw of allergenKeywords) {
      if (lower.includes(kw)) {
        allergenMatches.push(normalizeAllergenName(hinglishAllergenMap[kw] ?? kw));
      }
    }
    if (/मूंगफली/.test(message)) allergenMatches.push("peanut");
    if (/दूध|डेयरी/.test(message)) allergenMatches.push("dairy");
    if (/काजू|बादाम/.test(message)) allergenMatches.push("tree_nut");
  }
  const requestedAllergens = [...new Set(allergenMatches)];

  let maxBudget: number | null = null;
  const budgetMatch =
    lower.match(
      /(?:under|below|max|within|budget(?:\s+of)?|less\s+than)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})/i
    ) ??
    lower.match(/(?:₹|rs\.?|inr)?\s*(\d{2,5})\s*(?:ke\s+andar|se\s+kam|tak)\b/i) ??
    message.match(/(?:₹|rs\.?|रुपये)?\s*(\d{2,5})\s*(?:के\s*अंदर|से\s*कम|तक)/);
  if (budgetMatch) {
    maxBudget = Number(budgetMatch[1]);
  }

  let maxDeliveryEta: number | null = null;
  const etaMatch =
    lower.match(
      /(?:within|under|in|less\s+than|arriving\s+(?:in|within))\s*(\d{1,3})\s*(?:min|mins|minutes)\b/i
    ) ?? message.match(/(\d{1,3})\s*(?:मिनट)\s*(?:में|के\s*अंदर)/);
  if (etaMatch) {
    maxDeliveryEta = Number(etaMatch[1]);
  }

  let maxSpiceLevel: number | null = null;
  let spicePreference: ExtractedIntentSignals["spicePreference"] = null;
  const spiceMatch = lower.match(/spice(?:\s+level)?\s*(?:<=|under|max|is)?\s*(\d)/);
  if (spiceMatch) {
    maxSpiceLevel = Math.min(5, Math.max(0, Number(spiceMatch[1])));
  } else if (
    /\bless spicy\b|\bmild\b|\bnot spicy\b|\bkam\s+teekha\b|\bkam\s+mirch\b|\bthoda\s+mild\b/.test(
      lower
    ) ||
    /कम\s*तीखा|कम\s*मिर्च|हल्का\s*तीखा/.test(message)
  ) {
    spicePreference = "mild";
    maxSpiceLevel = 2;
  } else if (
    /\bspicy\b|\bhot\b|\bteekha\b|\bchatpata\b/.test(lower) ||
    /तीखा|चटपटा/.test(message)
  ) {
    spicePreference = "spicy";
  }

  const cityMentioned =
    KNOWN_CITIES.find((c) => lower.includes(c.toLowerCase())) ?? null;

  const cuisineMentioned =
    KNOWN_CUISINES.find((c) => lower.includes(c.toLowerCase())) ?? null;

  let quantityMentioned: number | null = null;
  const numWordMap: Record<string, number> = {
    one: 1,
    ek: 1,
    two: 2,
    do: 2,
    three: 3,
    teen: 3,
    four: 4,
    char: 4,
    chaar: 4,
    five: 5,
    paanch: 5,
    ten: 10,
  };
  const hindiNumMap: Array<[RegExp, number]> = [
    [/\bएक\b|(^|\s)एक(\s|$)/, 1],
    [/\bदो\b|(^|\s)दो(\s|$)/, 2],
    [/\bतीन\b|(^|\s)तीन(\s|$)/, 3],
    [/\bचार\b|(^|\s)चार(\s|$)/, 4],
    [/\b(पाँच|पांच)\b|(^|\s)(पाँच|पांच)(\s|$)/, 5],
  ];

  const digitQty =
    lower.match(
      /\b(\d{1,2})\s*(?:x|plates?|bowls?|orders?|biryanis?|dosas?|burgers?|dishes?|items?)\b/
    ) ?? message.match(/(\d{1,2})\s*(?:प्लेट|पनीर|बिरयानी|डोसा|कॉफी|बर्गर)/);
  if (digitQty) {
    quantityMentioned = Number(digitQty[1]);
  } else {
    for (const [word, val] of Object.entries(numWordMap)) {
      if (
        new RegExp(
          `\\bmake it ${word}\\b|\\bfor ${word}\\b|\\b${word}\\s+(?:[a-z]+\\s+)?(?:plate|plates|bowl|bowls|paneer|veg|dosa|masala|biryani|coffee|burger|naan|roti|idli|vada|samosa|chaat|thali|item|items)\\b`
        ).test(lower)
      ) {
        quantityMentioned = val;
        break;
      }
    }
    if (quantityMentioned === null) {
      for (const [rx, val] of hindiNumMap) {
        if (rx.test(message)) {
          quantityMentioned = val;
          break;
        }
      }
    }
  }

  let isAmbiguous = false;
  let ambiguousReason: string | null = null;
  const noContext = !options.hasPriorMessages && !options.hasCartItems;

  if (
    /^\s*(order\s+food|something\s+nice|surprise\s+me|anything|get\s+food|kuch\s+mangao|khana\s+order\s+karo)\s*[.!]?\s*$/i.test(
      lower
    ) ||
    /^\s*(खाना\s*ऑर्डर\s*करो|कुछ\s*मँगाओ|कुछ\s*मंगाओ|कुछ\s*अच्छा\s*लाओ)\s*[.।!]?\s*$/.test(
      message
    )
  ) {
    isAmbiguous = true;
    ambiguousReason = "Food type, cuisine, or dish was not specified.";
  } else if (
    (/^\s*(make\s+it\s+two|do\s+kar\s+do|order\s+it|add\s+that|yes|haan)\s*[.!]?\s*$/i.test(
      lower
    ) ||
      /^\s*(दो\s*कर\s*दो|यही\s*ऑर्डर\s*करो|हाँ|जी)\s*[.।!]?\s*$/.test(message)) &&
    noContext
  ) {
    isAmbiguous = true;
    ambiguousReason = "No dish is currently selected in context or cart.";
  }

  const nutrition = parseNutritionIntent(message, lower);
  const modification = parseModificationIntent(
    message,
    lower,
    quantityMentioned
  );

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
    nutrition,
    modification,
  };
}
