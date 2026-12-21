/* eslint-disable @next/next/no-img-element -- Decorative catalogue thumbnail. */
"use client";
import { useState } from "react";
import {
  collectionCoverImageStyle,
  type CollectionCoverFrame
} from "@/lib/ui/collection-cover-frame";

export function BinderCover({
  image,
  fallbackImage,
  frame,
  license
}: {
  image?: string;
  fallbackImage?: string | null;
  frame?: CollectionCoverFrame | null;
  license: string;
}) {
  const [failedImage, setFailedImage] = useState<string>();
  const [failedFallback, setFailedFallback] = useState<string>();
  const custom = image && image !== failedImage;
  const src = custom
    ? image
    : fallbackImage !== image && fallbackImage !== failedFallback
      ? fallbackImage
      : undefined;
  return (
    <span className="yk-binder-cover" aria-hidden="true">
      {src ? (
        <img
          key={src}
          src={src}
          referrerPolicy="no-referrer"
          onError={() =>
            custom ? setFailedImage(src) : setFailedFallback(src)
          }
          alt=""
          loading="lazy"
          decoding="async"
          style={collectionCoverImageStyle(custom ? frame : null)}
        />
      ) : (
        <span className="yk-binder-cover-letter">{Array.from(license)[0]}</span>
      )}
    </span>
  );
}
