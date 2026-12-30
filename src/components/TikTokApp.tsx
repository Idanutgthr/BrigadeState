"use client";

import { ExternalLink } from "lucide-react";

interface TikTokAppProps {
  embedded?: boolean;
}

const TIKTOK_URL = "https://www.tiktok.com";

export function TikTokApp({ embedded = true }: TikTokAppProps) {
  return (
    <div
      className={[
        "relative w-full overflow-hidden bg-black",
        embedded ? "h-full" : "h-[100dvh]",
      ].join(" ")}
    >
      <iframe
        src={TIKTOK_URL}
        title="TikTok"
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-write"
        allowFullScreen
        referrerPolicy="no-referrer-when-downgrade"
        className="h-full w-full border-0 bg-black"
      />

      {/* Minimal fallback shortcut in case the browser enforces TikTok's X-Frame-Options block */}
      <a
        href={TIKTOK_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="fixed bottom-4 right-4 sm:bottom-8 sm:right-12 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/75 px-3.5 py-2 text-xs font-medium text-white/90 backdrop-blur-md transition hover:border-white/45 hover:bg-black"
      >
        <span>Buka tiktok.com</span>
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}
