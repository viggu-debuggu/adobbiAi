import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dishNameToSlug, normalizeDishBaseName } from "../src/lib/dish-images";

const USER_AGENT =
  "TwiggyGenieBot/1.0 (https://github.com/viggu-debuggu/adobbiAi; food ordering dataset enrichment)";

const DISH_QUERY_MAP = {
  "Aloo Paratha": {
    wikiTitle: "Aloo paratha",
    commonsQueries: ['Aloo paratha', 'Aloo ka paratha', 'Potato paratha'],
  },
  "Bhel Puri": {
    wikiTitle: "Bhelpuri",
    commonsQueries: ['Bhel puri', 'Bhelpuri'],
  },
  "Butter Chicken": {
    wikiTitle: "Butter chicken",
    commonsQueries: ['"Butter chicken"', "Murgh makhani"],
  },
  "Chettinad Chicken": {
    wikiTitle: "Chicken Chettinad",
    commonsQueries: ['"Chicken Chettinad"', "Chettinad chicken"],
  },
  "Chicken Kathi Roll": {
    wikiTitle: "Kati roll",
    commonsQueries: ['Kati roll', 'Chicken kathi roll', 'Paratha roll'],
  },
  "Chilli Paneer": {
    commonsQueries: ['Chilli paneer', 'Chili paneer'],
  },
  "Chocolate Brownie": {
    wikiTitle: "Chocolate brownie",
    commonsQueries: ['Chocolate brownie'],
  },
  "Chole Bhature": {
    wikiTitle: "Chole bhature",
    commonsQueries: ['Chole bhature'],
  },
  "Crab Masala": {
    commonsQueries: ['Crab Masala Curry', 'Crab curry', 'Crab roast'],
  },
  Dabeli: {
    wikiTitle: "Dabeli",
    commonsQueries: ['Dabeli', 'Kutchi dabeli'],
  },
  "Dal Makhani": {
    wikiTitle: "Dal makhani",
    commonsQueries: ['Dal makhani'],
  },
  "Egg Biryani": {
    commonsQueries: ['Egg biryani', 'Egg biriyani', 'Anda biryani'],
  },
  "Egg Fried Rice": {
    commonsQueries: ['Egg Fried Rice', 'Fried rice with egg'],
  },
  "Fish Fry": {
    commonsQueries: ['Masala fish fry', 'Fish fry Indian', 'Fish fry'],
  },
  "Fruit Custard": {
    commonsQueries: ['Fruit custard', 'Custard fruit', 'Fruit salad custard'],
  },
  "Grilled Chicken Bowl": {
    commonsQueries: ['Grilled chicken salad', 'Grilled chicken breast', 'Grilled chicken bowl'],
  },
  "Gulab Jamun": {
    wikiTitle: "Gulab jamun",
    commonsQueries: ['"Gulab jamun"'],
  },
  "Hyderabadi Chicken Biryani": {
    wikiTitle: "Hyderabadi biryani",
    commonsQueries: ['"Hyderabadi biryani"', '"Hyderabadi chicken biryani"'],
  },
  "Idli Sambar": {
    wikiTitle: "Idli",
    commonsQueries: ['"Idli sambar"', '"Idli" chutney sambar'],
  },
  "Jeera Rice": {
    wikiTitle: "Jeera rice",
    commonsQueries: ['"Jeera rice"', "Cumin rice Indian"],
  },
  "Kadai Paneer": {
    wikiTitle: "Kadai paneer",
    commonsQueries: ['"Kadai paneer"', '"Karahi paneer"'],
  },
  "Kung Pao Chicken": {
    wikiTitle: "Kung Pao chicken",
    commonsQueries: ['"Kung Pao chicken"'],
  },
  "Lemon Rice": {
    commonsQueries: ['"Lemon rice" Indian', "Chitranna lemon rice", "Chitranna"],
  },
  "Masala Dosa": {
    wikiTitle: "Masala dosa",
    commonsQueries: ['"Masala dosa"'],
  },
  "Medu Vada": {
    wikiTitle: "Medu vada",
    commonsQueries: ['"Medu vada"', '"Medu wada"'],
  },
  "Millet Khichdi": {
    commonsQueries: ['Moong dal khichdi', 'Khichdi Indian', 'Kichadi'],
  },
  "Mutton Biryani": {
    commonsQueries: ['Mutton biryani', 'Lamb biryani'],
  },
  "Mysore Masala Dosa": {
    commonsQueries: ['Mysore masala dosa', 'Mysore dosa'],
  },
  "Paneer Biryani": {
    commonsQueries: ['Paneer biryani', 'Paneer pulao'],
  },
  "Paneer Butter Masala": {
    wikiTitle: "Paneer makhani",
    commonsQueries: ['Paneer butter masala', 'Paneer makhani'],
  },
  "Paneer Tikka Salad": {
    wikiTitle: "Paneer tikka",
    commonsQueries: ['Paneer tikka'],
  },
  "Pani Puri": {
    wikiTitle: "Panipuri",
    commonsQueries: ['Panipuri', 'Pani puri'],
  },
  "Pav Bhaji": {
    wikiTitle: "Pav bhaji",
    commonsQueries: ['Pav bhaji'],
  },
  "Peanut Chikki": {
    wikiTitle: "Chikki",
    commonsQueries: ['Peanut chikki', 'Chikki'],
  },
  "Prawn Curry": {
    wikiTitle: "Shrimp curry",
    commonsQueries: ['Prawn curry', 'Shrimp curry'],
  },
  "Quinoa Salad": {
    commonsQueries: ['Quinoa salad', 'Quinoa fruit salad'],
  },
  Rasmalai: {
    wikiTitle: "Ras malai",
    commonsQueries: ['Rasmalai', 'Ras malai'],
  },
  "Rava Upma": {
    wikiTitle: "Upma",
    commonsQueries: ['Rava upma', 'Upma'],
  },
  "Rogan Josh": {
    wikiTitle: "Rogan josh",
    commonsQueries: ['Rogan josh'],
  },
  "Schezwan Fried Rice": {
    commonsQueries: ['Schezwan fried rice', 'Sichuan fried rice', 'Fried rice spicy'],
    avoidWords: ['egg'],
  },
  "Sprouts Chaat": {
    commonsQueries: ['Sprouts chaat', 'Sprouts salad', 'Mung bean sprouts'],
  },
  "Vada Pav": {
    wikiTitle: "Vada pav",
    commonsQueries: ['Vada pav'],
  },
  "Veg Dum Biryani": {
    commonsQueries: ['Vegetable biryani', 'Veg biryani', 'Dum biryani'],
    avoidWords: ['chicken', 'mutton', 'egg', 'fish'],
  },
  "Veg Hakka Noodles": {
    commonsQueries: ['Hakka noodles', 'Veg noodles'],
    avoidWords: ['chicken', 'egg', 'prawn'],
  },
  "Veg Manchurian": {
    commonsQueries: ['Gobi manchurian', 'Veg manchurian', 'Vegetable manchurian'],
    avoidWords: ['chicken', 'fish', 'prawn'],
  },
  "Veg Thali (Coastal)": {
    commonsQueries: ['South Indian thali', 'Kerala sadya', 'Vegetarian thali', 'Indian thali'],
    avoidWords: ['chicken', 'fish', 'mutton'],
  },
};

function isAllowedLicense(licenseShortName) {
  if (!licenseShortName) return false;
  const s = licenseShortName.toLowerCase();
  return (
    s.includes("cc by") ||
    s.includes("cc0") ||
    s.includes("public domain") ||
    s === "pd" ||
    s.includes("gfdl") ||
    s.includes("attribution")
  );
}

function isGoodFoodTitle(title, avoidWords = []) {
  if (
    /(map|flag|logo|icon|symbol|diagram|emblem|chart|portrait|location|building|street|\.svg$|\.pdf$|\.webp$|\.gif$)/i.test(
      title
    )
  ) {
    return false;
  }
  const lower = title.toLowerCase();
  return !avoidWords.some((w) => lower.includes(w.toLowerCase()));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await sleep(650 + attempt * 1500);
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    });
    const text = await res.text();
    if (res.status === 429 || text.startsWith("You are making too many requests")) {
      await sleep(3000 + attempt * 2000);
      continue;
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return JSON.parse(text);
  }
  throw new Error(`Rate limited repeatedly for ${url}`);
}

async function getWikipediaPageLeadCommonsFile(wikiTitle, avoidWords = []) {
  const url = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
    wikiTitle
  )}&prop=pageimages&piprop=name|thumbnail&pithumbsize=320&format=json`;
  const data = await fetchJson(url);
  const pages = Object.values(data?.query?.pages ?? {});
  const page = pages[0];
  if (!page || page.missing || !page.pageimage) return null;
  const fileName = `File:${page.pageimage}`;
  if (!isGoodFoodTitle(fileName, avoidWords)) return null;
  return fetchCommonsFileInfo(fileName);
}

async function fetchCommonsFileInfo(fileTitle) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(
    fileTitle
  )}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=320&format=json`;
  const data = await fetchJson(url);
  const pages = Object.values(data?.query?.pages ?? {});
  const page = pages[0];
  const info = page?.imageinfo?.[0];
  if (!info) return null;
  const license = info.extmetadata?.LicenseShortName?.value ?? "";
  if (!isAllowedLicense(license)) return null;
  if (!info.thumburl) return null;
  if ((info.width ?? 0) < 200 || (info.height ?? 0) < 150) return null;
  const thumbLower = info.thumburl.toLowerCase();
  if (!thumbLower.includes(".jpg") && !thumbLower.includes(".jpeg")) {
    return null;
  }
  return {
    commonsTitle: page.title,
    thumbUrl: info.thumburl,
    descriptionUrl: info.descriptionurl ?? null,
    license,
    artist: (info.extmetadata?.Artist?.value ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120),
    width: info.thumbwidth ?? info.width,
    height: info.thumbheight ?? info.height,
  };
}

async function searchCommonsFiles(query, avoidWords = []) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    query
  )}&gsrlimit=8&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=320&format=json`;
  const data = await fetchJson(url);
  const pages = Object.values(data?.query?.pages ?? {});
  pages.sort((a, b) => (a.index ?? 99) - (b.index ?? 99));

  for (const page of pages) {
    if (!page.title || !isGoodFoodTitle(page.title, avoidWords)) continue;
    const info = page.imageinfo?.[0];
    if (!info) continue;
    if (
      info.mime !== "image/jpeg" &&
      !(info.thumburl ?? "").toLowerCase().includes(".jpg")
    ) {
      continue;
    }
    const license = info.extmetadata?.LicenseShortName?.value ?? "";
    if (!isAllowedLicense(license)) continue;
    if (!info.thumburl) continue;
    if ((info.width ?? 0) < 200 || (info.height ?? 0) < 150) continue;

    return {
      commonsTitle: page.title,
      thumbUrl: info.thumburl,
      descriptionUrl: info.descriptionurl ?? null,
      license,
      artist: (info.extmetadata?.Artist?.value ?? "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120),
      width: info.thumbwidth ?? info.width,
      height: info.thumbheight ?? info.height,
    };
  }
  return null;
}

async function downloadBinary(url, destPath) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await sleep(350 + attempt * 2000);
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT },
    });
    if (res.status === 429) {
      await sleep(4000 + attempt * 2500);
      continue;
    }
    if (!res.ok) {
      throw new Error(`Image download HTTP ${res.status}: ${url}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 2000) {
      throw new Error(`Downloaded image unexpectedly small (${buf.length} bytes)`);
    }
    fs.writeFileSync(destPath, buf);
    return buf.length;
  }
  throw new Error(`Rate limited downloading image: ${url}`);
}

async function main() {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const dishesJsonPath = path.join(rootDir, "data", "dishes.json");
  const dishes = JSON.parse(fs.readFileSync(dishesJsonPath, "utf-8"));
  const baseNames = [...new Set(dishes.map((d) => normalizeDishBaseName(d.name)))].sort();

  const outDir = path.join(rootDir, "public", "images", "dishes");
  fs.mkdirSync(outDir, { recursive: true });

  const manifest = [];
  const usedThumbUrls = new Set();

  for (const baseName of baseNames) {
    const slug = dishNameToSlug(baseName);
    const localFile = `${slug}.jpg`;
    const publicPath = `/images/dishes/${localFile}`;
    const destPath = path.join(outDir, localFile);

    const spec = DISH_QUERY_MAP[baseName] ?? { commonsQueries: [baseName] };
    const avoidWords = spec.avoidWords ?? [];
    let matched = null;

    if (spec.wikiTitle) {
      try {
        const candidate = await getWikipediaPageLeadCommonsFile(
          spec.wikiTitle,
          avoidWords
        );
        if (candidate && !usedThumbUrls.has(candidate.thumbUrl)) {
          matched = candidate;
        }
      } catch (err) {
        console.warn(`Wiki lead failed for ${baseName}:`, err.message);
      }
    }

    if (!matched) {
      for (const q of spec.commonsQueries) {
        try {
          const candidate = await searchCommonsFiles(q, avoidWords);
          if (candidate && !usedThumbUrls.has(candidate.thumbUrl)) {
            matched = candidate;
            break;
          }
        } catch (err) {
          console.warn(`Commons search failed for ${baseName} (${q}):`, err.message);
        }
      }
    }

    let matchType = "exact";
    let byteSize = 0;
    if (matched) {
      usedThumbUrls.add(matched.thumbUrl);
      try {
        byteSize = await downloadBinary(matched.thumbUrl, destPath);
      } catch (err) {
        console.warn(`Download failed for ${baseName}:`, err.message);
        matched = null;
      }
    }

    if (!matched) {
      matchType = "fallback";
    }

    manifest.push({
      baseName,
      slug,
      publicPath: matched ? publicPath : "/images/dishes/fallback.jpg",
      matchType,
      byteSize,
      ...(matched ?? {}),
    });

    console.log(
      `${matchType === "exact" ? "OK" : "FALLBACK"} | ${baseName} -> ${
        matched ? `${matched.commonsTitle} (${byteSize}B, ${matched.license})` : "fallback.jpg"
      }`
    );
  }

  // Always download genuine fallback platter photo
  const fallbackDest = path.join(outDir, "fallback.jpg");
  let fallbackMeta = await getWikipediaPageLeadCommonsFile("Indian cuisine");
  if (!fallbackMeta) {
    fallbackMeta = await searchCommonsFiles('"Indian cuisine" platter OR thali');
  }
  const fallbackBytes = fallbackMeta
    ? await downloadBinary(fallbackMeta.thumbUrl, fallbackDest)
    : 0;

  const dishCountByBase = new Map();
  for (const d of dishes) {
    const b = normalizeDishBaseName(d.name);
    dishCountByBase.set(b, (dishCountByBase.get(b) ?? 0) + 1);
  }

  const exactBaseCount = manifest.filter((m) => m.matchType === "exact").length;
  const fallbackBaseCount = manifest.filter((m) => m.matchType === "fallback").length;
  let exactDishRows = 0;
  let fallbackDishRows = 0;
  for (const m of manifest) {
    const c = dishCountByBase.get(m.baseName) ?? 0;
    if (m.matchType === "exact") exactDishRows += c;
    else fallbackDishRows += c;
  }

  const reportObj = {
    generatedAt: new Date().toISOString(),
    sourceProvider: "Wikimedia Commons / English Wikipedia CC & Public Domain food photography",
    totalCatalogDishes: dishes.length,
    totalBaseDishes: baseNames.length,
    exactBaseMatches: exactBaseCount,
    fallbackBaseMatches: fallbackBaseCount,
    exactCatalogDishMatches: exactDishRows,
    fallbackCatalogDishMatches: fallbackDishRows,
    fallbackAsset: {
      publicPath: "/images/dishes/fallback.jpg",
      byteSize: fallbackBytes,
      ...fallbackMeta,
    },
    entries: manifest,
  };

  fs.writeFileSync(
    path.join(rootDir, "data", "dish-images.json"),
    JSON.stringify(reportObj, null, 2)
  );

  // Also write human-readable image coverage report
  const mdLines = [
    "# Dish Image Coverage Report",
    "",
    `Generated: ${reportObj.generatedAt}`,
    `Source: ${reportObj.sourceProvider}`,
    "",
    "## Summary",
    "",
    `- **Total Catalog Dishes:** ${dishes.length}`,
    `- **Total Distinct Base Dishes:** ${baseNames.length}`,
    `- **Base Dishes with Matched Real Photographs:** ${exactBaseCount} (${((exactBaseCount / baseNames.length) * 100).toFixed(1)}%)`,
    `- **Base Dishes Using Fallback Photograph:** ${fallbackBaseCount}`,
    `- **Catalog Dishes with Matched Real Photographs:** ${exactDishRows} / ${dishes.length} (${((exactDishRows / dishes.length) * 100).toFixed(1)}%)`,
    `- **Catalog Dishes Using Fallback Photograph:** ${fallbackDishRows} / ${dishes.length}`,
    `- **Fallback Asset:** \`${reportObj.fallbackAsset.publicPath}\` (${reportObj.fallbackAsset.commonsTitle ?? "fallback"}, ${reportObj.fallbackAsset.license ?? "CC/PD"})`,
    "",
    "## Dish Mapping Table",
    "",
    "| Base Dish | Catalog Rows | Status | Local Asset | Wikimedia File | License |",
    "| --- | ---: | --- | --- | --- | --- |",
    ...manifest.map((m) => {
      const cnt = dishCountByBase.get(m.baseName) ?? 0;
      const status = m.matchType === "exact" ? "Exact Photo" : "Fallback";
      return `| ${m.baseName} | ${cnt} | ${status} | \`${m.publicPath}\` | ${m.commonsTitle ?? "N/A"} | ${m.license ?? "N/A"} |`;
    }),
    "",
  ];
  fs.mkdirSync(path.join(rootDir, "reports"), { recursive: true });
  fs.writeFileSync(
    path.join(rootDir, "reports", "dish-image-report.md"),
    mdLines.join("\n")
  );
  console.log(
    `\nSummary: ${exactBaseCount}/${baseNames.length} base dishes (${exactDishRows}/${dishes.length} catalog dishes) exact photo; ${fallbackBaseCount} base dishes fallback.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
