"use client";

import { useEffect, useState } from "react";
import {
  DISH_FALLBACK_IMAGE_URL,
  resolveDishImageUrl,
} from "@/lib/dish-images";

interface DishThumbnailProps {
  name: string;
  imageUrl?: string | null;
  cuisine?: string;
  vegType?: "veg" | "egg" | "nonveg";
  size?: "sm" | "md" | "lg";
}

export function DishThumbnail({
  name,
  imageUrl,
  vegType,
  size = "md",
}: DishThumbnailProps) {
  const resolvedSrc = resolveDishImageUrl(name, imageUrl);
  const [src, setSrc] = useState(resolvedSrc);

  useEffect(() => {
    setSrc(resolvedSrc);
  }, [resolvedSrc]);

  const dim =
    size === "sm"
      ? "h-11 w-11 rounded-lg"
      : size === "lg"
        ? "h-16 w-16 rounded-xl"
        : "h-14 w-14 rounded-xl";

  const dotColor =
    vegType === "nonveg"
      ? "#DC2626"
      : vegType === "egg"
        ? "#D97706"
        : "#16A34A";

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-slate-200 bg-slate-100 shadow-2xs ${dim}`}
    >
      <img
        src={src}
        alt={name}
        loading="lazy"
        onError={() => {
          if (src !== DISH_FALLBACK_IMAGE_URL) {
            setSrc(DISH_FALLBACK_IMAGE_URL);
          }
        }}
        className="h-full w-full object-cover"
      />

      {vegType && (
        <span
          className="absolute bottom-1 right-1 flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border bg-white/95 shadow-2xs"
          style={{ borderColor: dotColor }}
          title={vegType}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: dotColor }}
          />
        </span>
      )}
    </div>
  );
}
