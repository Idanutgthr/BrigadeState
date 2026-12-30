"use client";

import {
  BookmarkPlus,
  ExternalLink,
  Loader2,
  Music2,
  Play,
  Search,
  Trash2,
  User,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

interface SavedTikTokItem {
  id: string;
  url: string;
  embedUrl: string;
  title: string;
  author: string;
  type: "video" | "profile";
  addedAt: number;
}

interface TikTokAppProps {
  embedded?: boolean;
}

const STORAGE_ITEMS_KEY = "brigade_tiktok_saved_v1";
const STORAGE_PROFILE_KEY = "brigade_tiktok_profile_v1";

function sanitizeUsername(input: string): string {
  return input
    .trim()
    .replace(/^@+/, "")
    .replace(/[^a-zA-Z0-9._]/g, "")
    .slice(0, 32);
}

export function TikTokApp({ embedded = true }: TikTokAppProps) {
  const [tab, setTab] = useState<"video" | "profile">("profile");
  const [urlInput, setUrlInput] = useState("");
  const [profileInput, setProfileInput] = useState("");
  const [activeUsername, setActiveUsername] = useState("tiktok");
  const [activeEmbedUrl, setActiveEmbedUrl] = useState(
    "https://www.tiktok.com/embed/@tiktok"
  );
  const [activeTitle, setActiveTitle] = useState<string | null>(null);
  const [activeExternalUrl, setActiveExternalUrl] = useState(
    "https://www.tiktok.com/@tiktok"
  );

  const [savedItems, setSavedItems] = useState<SavedTikTokItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Restore saved username & video list from localStorage
  useEffect(() => {
    try {
      const savedUser = window.localStorage.getItem(STORAGE_PROFILE_KEY);
      if (savedUser) {
        const clean = sanitizeUsername(savedUser);
        if (clean) {
          setActiveUsername(clean);
          setProfileInput(clean);
          setActiveEmbedUrl(`https://www.tiktok.com/embed/@${clean}`);
          setActiveExternalUrl(`https://www.tiktok.com/@${clean}`);
        }
      }

      const rawList = window.localStorage.getItem(STORAGE_ITEMS_KEY);
      if (rawList) {
        const parsed = JSON.parse(rawList) as SavedTikTokItem[];
        if (Array.isArray(parsed)) {
          setSavedItems(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistItems = (items: SavedTikTokItem[]) => {
    setSavedItems(items);
    try {
      window.localStorage.setItem(STORAGE_ITEMS_KEY, JSON.stringify(items));
    } catch {
      // ignore
    }
  };

  const handleLoadProfile = (e: FormEvent) => {
    e.preventDefault();
    const clean = sanitizeUsername(profileInput);
    if (!clean) {
      setError("Masukkan username TikTok yang valid.");
      return;
    }
    setError(null);
    setActiveUsername(clean);
    setActiveTitle(`@${clean}`);
    setActiveEmbedUrl(`https://www.tiktok.com/embed/@${clean}`);
    setActiveExternalUrl(`https://www.tiktok.com/@${clean}`);
    setTab("profile");
    try {
      window.localStorage.setItem(STORAGE_PROFILE_KEY, clean);
    } catch {
      // ignore
    }
  };

  const handleLoadVideoUrl = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/tiktok/oembed?url=${encodeURIComponent(trimmed)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok || !data.ok || !data.embedUrl) {
        setError(
          data.error ??
            "Link tidak dikenali. Gunakan link video atau profil resmi tiktok.com."
        );
        return;
      }

      setActiveEmbedUrl(data.embedUrl);
      setActiveExternalUrl(trimmed);
      setActiveTitle(data.title ?? data.authorName ?? "Video TikTok");

      const item: SavedTikTokItem = {
        id: data.videoId ?? `${Date.now()}`,
        url: trimmed,
        embedUrl: data.embedUrl,
        title: data.title ?? "Video TikTok",
        author: data.authorName ?? (data.username ? `@${data.username}` : "TikTok"),
        type: data.videoId ? "video" : "profile",
        addedAt: Date.now(),
      };

      const next = [item, ...savedItems.filter((s) => s.embedUrl !== item.embedUrl)].slice(0, 20);
      persistItems(next);
      setUrlInput("");
    } catch {
      setError("Gagal memuat embed TikTok.");
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveSaved = (id: string) => {
    persistItems(savedItems.filter((s) => s.id !== id));
  };

  return (
    <div
      className={[
        "flex w-full min-h-0 flex-col overflow-hidden bg-black text-white font-sans md:flex-row",
        embedded ? "h-full" : "h-[100dvh]",
      ].join(" ")}
    >
      {/* LEFT CONTROL PANEL */}
      <aside className="flex w-full shrink-0 flex-col border-b border-white/10 bg-[#121212] md:h-full md:w-[320px] lg:w-[360px] md:border-b-0 md:border-r">
        {/* Header */}
        <header className="flex h-[54px] shrink-0 items-center justify-between px-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-black border border-white/15 shadow-[2px_2px_0_#FE2C55,-2px_-2px_0_#25F4EE]">
              <Music2 className="h-4 w-4 text-white" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">
                TikTok
              </div>
              <div className="text-[10px] text-white/55">
                Official Embed Viewer
              </div>
            </div>
          </div>

          <a
            href={activeExternalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-medium text-white/90 transition hover:bg-[#FE2C55]"
          >
            <span>Buka App</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </header>

        {/* Tabs */}
        <div className="flex shrink-0 gap-1.5 px-3 pt-3 pb-2">
          <button
            type="button"
            onClick={() => {
              setTab("profile");
              setActiveEmbedUrl(`https://www.tiktok.com/embed/@${activeUsername}`);
              setActiveExternalUrl(`https://www.tiktok.com/@${activeUsername}`);
              setError(null);
            }}
            className={[
              "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer",
              tab === "profile"
                ? "bg-[#FE2C55] text-white"
                : "bg-white/5 text-white/65 hover:bg-white/10 hover:text-white",
            ].join(" ")}
          >
            <User className="h-3.5 w-3.5" />
            <span>Profil</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("video");
              setError(null);
            }}
            className={[
              "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer",
              tab === "video"
                ? "bg-[#25F4EE] text-black"
                : "bg-white/5 text-white/65 hover:bg-white/10 hover:text-white",
            ].join(" ")}
          >
            <Play className="h-3.5 w-3.5" />
            <span>Putar Video</span>
          </button>
        </div>

        {/* Form Area */}
        <div className="px-3 pb-3">
          {tab === "profile" ? (
            <form onSubmit={handleLoadProfile} className="space-y-2">
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/50 px-3 py-2 focus-within:border-[#FE2C55]">
                <Search className="h-4 w-4 shrink-0 text-white/45" />
                <input
                  type="text"
                  value={profileInput}
                  onChange={(e) => setProfileInput(e.target.value)}
                  placeholder="Username TikTok (misal: @username)"
                  className="min-w-0 w-full bg-transparent text-base sm:text-xs text-white placeholder-white/40 outline-none"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-xl bg-white py-2 text-xs font-bold text-black transition hover:bg-[#25F4EE] cursor-pointer"
              >
                Tampilkan Profil @{sanitizeUsername(profileInput) || activeUsername}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoadVideoUrl} className="space-y-2">
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/50 px-3 py-2 focus-within:border-[#25F4EE]">
                <BookmarkPlus className="h-4 w-4 shrink-0 text-white/45" />
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Tempel link video tiktok.com..."
                  className="min-w-0 w-full bg-transparent text-base sm:text-xs text-white placeholder-white/40 outline-none"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#25F4EE] py-2 text-xs font-bold text-black transition hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Muat & Simpan Video</span>
              </button>
            </form>
          )}

          {error && <p className="mt-2 text-[11px] text-red-400">{error}</p>}
        </div>

        {/* Saved Videos List (desktop & expandable) */}
        <div className="hidden md:flex min-h-0 flex-1 flex-col border-t border-white/10">
          <div className="px-4 py-2 text-[10px] font-semibold uppercase tracking-wider text-white/45">
            Video Tersimpan ({savedItems.length})
          </div>
          <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
            {savedItems.length === 0 ? (
              <p className="px-3 py-6 text-center text-[11px] text-white/40">
                Tempel link video TikTok di tab Putar Video untuk menyimpannya di sini.
              </p>
            ) : (
              savedItems.map((item) => {
                const active = activeEmbedUrl === item.embedUrl;
                return (
                  <div
                    key={item.id}
                    className={[
                      "group flex items-center gap-2 rounded-xl px-2.5 py-2 transition",
                      active ? "bg-white/15" : "hover:bg-white/5",
                    ].join(" ")}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveEmbedUrl(item.embedUrl);
                        setActiveExternalUrl(item.url);
                        setActiveTitle(item.title);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FE2C55]/20 text-[#FE2C55]">
                        <Play className="h-3.5 w-3.5 fill-current" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-white">
                          {item.title}
                        </div>
                        <div className="truncate text-[10px] text-white/50">
                          {item.author}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveSaved(item.id)}
                      title="Hapus"
                      className="p-1 text-white/30 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </aside>

      {/* RIGHT EMBED VIEWPORT */}
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center bg-[#09090b] p-2 sm:p-4 overflow-hidden">
        <div className="relative flex h-full w-full max-w-[920px] flex-col overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl">
          {activeTitle && (
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#121212] px-3 py-1.5 text-[11px] text-white/75">
              <span className="truncate">{activeTitle}</span>
              <a
                href={activeExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-2 shrink-0 text-[#25F4EE] hover:underline"
              >
                Lihat di TikTok ↗
              </a>
            </div>
          )}
          <iframe
            key={activeEmbedUrl}
            src={activeEmbedUrl}
            title="TikTok Embed"
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            className="h-full w-full flex-1 border-0 bg-black"
          />
        </div>
      </main>
    </div>
  );
}
