"use client";

import {
  Compass,
  ExternalLink,
  Loader2,
  Music2,
  Play,
  Search,
  User,
} from "lucide-react";
import { useState, type FormEvent } from "react";

interface TikTokAppProps {
  embedded?: boolean;
}

export function TikTokApp({ embedded = true }: TikTokAppProps) {
  const [urlInput, setUrlInput] = useState("");
  const [embedUrl, setEmbedUrl] = useState<string | null>(null);
  const [embedTitle, setEmbedTitle] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoadEmbed = async (e: FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    if (!raw) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/tiktok/oembed?url=${encodeURIComponent(raw)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok || !data.ok || !data.embedUrl) {
        setError(
          data.error ?? "Tempel link video TikTok resmi (tiktok.com/@user/video/...)."
        );
        return;
      }
      setEmbedUrl(data.embedUrl);
      setEmbedTitle(data.title ?? data.authorName ?? "Video TikTok");
    } catch {
      setError("Gagal memuat video TikTok.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={[
        "flex w-full min-h-0 flex-col overflow-y-auto bg-[#09090b] text-white font-sans",
        embedded ? "h-full" : "h-[100dvh]",
      ].join(" ")}
    >
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-5 py-8 text-center">
        {/* Brand Badge */}
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-black border border-white/15 shadow-[4px_4px_0_#FE2C55,-4px_-4px_0_#25F4EE]">
          <Music2 className="h-8 w-8 text-white" />
        </div>

        <h2 className="mt-5 text-2xl font-bold tracking-tight text-white">
          TikTok
        </h2>
        <p className="mt-2 max-w-md text-xs sm:text-sm leading-relaxed text-white/60">
          TikTok memblokir halaman utamanya dibuka langsung di dalam{" "}
          <code className="text-white/80">iframe</code> (menyebabkan layar
          putih). Gunakan tombol cepat di bawah untuk membuka TikTok asli, atau
          tempel link video untuk diputar langsung di sini.
        </p>

        {/* Quick Launchers */}
        <div className="mt-6 grid w-full max-w-md grid-cols-3 gap-2.5">
          {[
            {
              label: "FYP",
              href: "https://www.tiktok.com/foryou",
              icon: Compass,
              accent: "hover:border-[#FE2C55]",
            },
            {
              label: "Jelajah",
              href: "https://www.tiktok.com/explore",
              icon: Search,
              accent: "hover:border-[#25F4EE]",
            },
            {
              label: "Profil",
              href: "https://www.tiktok.com/profile",
              icon: User,
              accent: "hover:border-white/50",
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <a
                key={item.label}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className={[
                  "flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 py-3.5 text-xs font-semibold text-white transition hover:bg-white/10",
                  item.accent,
                ].join(" ")}
              >
                <Icon className="h-5 w-5" />
                <span className="inline-flex items-center gap-1">
                  {item.label}
                  <ExternalLink className="h-3 w-3 opacity-60" />
                </span>
              </a>
            );
          })}
        </div>

        {/* Play Individual Video Embed (Allowed by TikTok) */}
        <form
          onSubmit={handleLoadEmbed}
          className="mt-7 flex w-full max-w-md items-center gap-2 rounded-2xl border border-white/15 bg-[#121215] p-1.5 focus-within:border-[#25F4EE]"
        >
          <input
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Tempel link video TikTok untuk diputar..."
            className="min-w-0 flex-1 bg-transparent px-3 py-2 text-base sm:text-xs text-white placeholder-white/40 outline-none"
          />
          <button
            type="submit"
            disabled={loading || !urlInput.trim()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#FE2C55] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#e0244a] disabled:opacity-40 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" />
            )}
            <span>Putar</span>
          </button>
        </form>

        {error && <p className="mt-2.5 text-xs text-red-400">{error}</p>}

        {/* Official Video Embed Player */}
        {embedUrl && (
          <div className="mt-6 w-full max-w-[360px] overflow-hidden rounded-2xl border border-white/15 bg-black shadow-2xl">
            {embedTitle && (
              <div className="truncate border-b border-white/10 bg-[#121215] px-3 py-2 text-left text-[11px] text-white/75">
                {embedTitle}
              </div>
            )}
            <iframe
              key={embedUrl}
              src={embedUrl}
              title="TikTok Video"
              allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
              allowFullScreen
              className="h-[540px] w-full border-0 bg-black"
            />
          </div>
        )}
      </div>
    </div>
  );
}
