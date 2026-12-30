"use client";

import {
  ChevronLeft,
  ChevronRight,
  Eye,
  ImagePlus,
  Loader2,
  Palette,
  Plus,
  Send,
  Trash2,
  Type,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import type { ProfileUser } from "@/components/SecondChatProfileModal";

export interface StatusItem {
  id: string;
  username: string;
  text: string;
  bgColor?: string;
  mediaId?: string;
  mediaType?: "image" | "video";
  mediaMime?: string;
  createdAt: number;
  expiresAt: number;
  viewedBy: string[];
  user?: ProfileUser;
}

interface SecondChatStatusViewProps {
  currentUser: ProfileUser;
}

const STATUS_BG_COLORS = [
  "#005c4b",
  "#1e3a8a",
  "#7c2d12",
  "#581c87",
  "#881337",
  "#1f2937",
  "#0f766e",
];

function formatRelativeTime(timestampMs: number): string {
  const diffMin = Math.floor((Date.now() - timestampMs) / 60000);
  if (diffMin < 1) return "Baru saja";
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr} jam lalu`;
}

function StatusAvatar({
  user,
  size = "md",
  ringColor,
}: {
  user?: ProfileUser;
  size?: "sm" | "md";
  ringColor?: string;
}) {
  const dim = size === "sm" ? "h-9 w-9 text-xs" : "h-12 w-12 text-sm";
  const src = user?.avatarMediaId
    ? `/api/secondchat/media/${user.avatarMediaId}`
    : null;
  return (
    <div
      className={[
        "flex shrink-0 items-center justify-center rounded-full p-[2px]",
        ringColor ?? "bg-transparent",
      ].join(" ")}
    >
      <div
        className={[
          dim,
          "flex items-center justify-center overflow-hidden rounded-full font-bold text-white border-2 border-[#111b21]",
        ].join(" ")}
        style={{ backgroundColor: user?.avatarColor ?? "#00a884" }}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={user?.displayName ?? "User"}
            className="h-full w-full object-cover"
          />
        ) : (
          user?.initials ?? "?"
        )}
      </div>
    </div>
  );
}

export function SecondChatStatusView({ currentUser }: SecondChatStatusViewProps) {
  const [statuses, setStatuses] = useState<StatusItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Composer Modal
  const [showComposer, setShowComposer] = useState(false);
  const [composerMode, setComposerMode] = useState<"text" | "media">("text");
  const [textDraft, setTextDraft] = useState("");
  const [bgIndex, setBgIndex] = useState(0);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Viewer Modal
  const [viewerGroup, setViewerGroup] = useState<StatusItem[] | null>(null);
  const [viewerIdx, setViewerIdx] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchStatuses = useCallback(async () => {
    try {
      const res = await fetch("/api/secondchat/statuses", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.ok && Array.isArray(data.statuses)) {
        setStatuses(data.statuses);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatuses();
    const timer = setInterval(() => void fetchStatuses(), 8000);
    return () => clearInterval(timer);
  }, [fetchStatuses]);

  useEffect(() => {
    return () => {
      if (mediaPreview) URL.revokeObjectURL(mediaPreview);
    };
  }, [mediaPreview]);

  const myStatuses = useMemo(
    () => statuses.filter((s) => s.username === currentUser.username),
    [currentUser.username, statuses]
  );

  const groupedOthers = useMemo(() => {
    const map = new Map<string, StatusItem[]>();
    for (const s of statuses) {
      if (s.username === currentUser.username) continue;
      const list = map.get(s.username) ?? [];
      list.push(s);
      map.set(s.username, list);
    }
    return Array.from(map.entries()).map(([username, items]) => ({
      username,
      user: items[items.length - 1]?.user,
      items,
      hasUnseen: items.some((i) => !i.viewedBy.includes(currentUser.username)),
      latestAt: items[items.length - 1]?.createdAt ?? 0,
    }));
  }, [currentUser.username, statuses]);

  const openViewer = (items: StatusItem[]) => {
    if (items.length === 0) return;
    setViewerGroup(items);
    setViewerIdx(0);
    const first = items[0];
    if (first && first.username !== currentUser.username) {
      void fetch("/api/secondchat/statuses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: first.id }),
      }).then(() => void fetchStatuses());
    }
  };

  const stepViewer = (delta: number) => {
    if (!viewerGroup) return;
    const next = viewerIdx + delta;
    if (next < 0 || next >= viewerGroup.length) {
      setViewerGroup(null);
      return;
    }
    setViewerIdx(next);
    const item = viewerGroup[next];
    if (item && item.username !== currentUser.username) {
      void fetch("/api/secondchat/statuses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      }).then(() => void fetchStatuses());
    }
  };

  const handleDeleteStatus = async (statusId: string) => {
    const res = await fetch("/api/secondchat/statuses", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: statusId }),
    });
    if (res.ok) {
      setViewerGroup(null);
      await fetchStatuses();
    }
  };

  const handlePickMedia = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setError("Ukuran maksimal media status 4 MB.");
      return;
    }
    if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
      setError("Status hanya mendukung foto atau video.");
      return;
    }
    if (mediaPreview) URL.revokeObjectURL(mediaPreview);
    setError(null);
    setMediaFile(file);
    setMediaPreview(URL.createObjectURL(file));
    setComposerMode("media");
  };

  const handlePostStatus = async () => {
    if (posting) return;
    if (composerMode === "text" && !textDraft.trim()) {
      setError("Tulis teks status terlebih dahulu.");
      return;
    }
    if (composerMode === "media" && !mediaFile) {
      setError("Pilih foto atau video terlebih dahulu.");
      return;
    }

    setPosting(true);
    setError(null);
    try {
      let res: Response;
      if (composerMode === "media" && mediaFile) {
        const fd = new FormData();
        fd.append("text", textDraft.trim());
        fd.append("file", mediaFile);
        res = await fetch("/api/secondchat/statuses", {
          method: "POST",
          body: fd,
        });
      } else {
        res = await fetch("/api/secondchat/statuses", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: textDraft.trim(),
            bgColor: STATUS_BG_COLORS[bgIndex],
          }),
        });
      }

      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Gagal mengunggah status.");
        return;
      }

      setTextDraft("");
      setMediaFile(null);
      if (mediaPreview) {
        URL.revokeObjectURL(mediaPreview);
        setMediaPreview(null);
      }
      setShowComposer(false);
      await fetchStatuses();
    } catch {
      setError("Koneksi terputus saat mengunggah status.");
    } finally {
      setPosting(false);
    }
  };

  const activeViewerItem = viewerGroup ? viewerGroup[viewerIdx] : null;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
      {/* My Status Card */}
      <div className="flex items-center gap-3 px-3.5 py-3.5 border-b border-[#202c33]">
        <button
          type="button"
          onClick={() =>
            myStatuses.length > 0
              ? openViewer(myStatuses)
              : setShowComposer(true)
          }
          className="flex flex-1 items-center gap-3 text-left cursor-pointer"
        >
          <div className="relative">
            <StatusAvatar
              user={currentUser}
              ringColor={myStatuses.length > 0 ? "bg-[#00a884]" : "bg-transparent"}
            />
            <span className="absolute bottom-0 right-0 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[#111b21] bg-[#00a884] text-[#111b21]">
              <Plus className="h-3 w-3 stroke-[3]" />
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-medium text-[#e9edef]">
              Status saya
            </div>
            <div className="truncate text-xs text-[#8696a0]">
              {myStatuses.length > 0
                ? `${myStatuses.length} pembaruan · ${formatRelativeTime(
                    myStatuses[myStatuses.length - 1].createdAt
                  )}`
                : "Ketuk untuk menambahkan pembaruan status"}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setComposerMode("text");
            setShowComposer(true);
            setError(null);
          }}
          title="Buat status teks"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-[#202c33] text-[#aebac1] hover:bg-[#2a3942] hover:text-white cursor-pointer"
        >
          <Type className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setComposerMode("media");
            setShowComposer(true);
            setError(null);
          }}
          title="Buat status foto/video"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-[#00a884] text-[#111b21] hover:bg-[#06cf9c] cursor-pointer"
        >
          <ImagePlus className="h-4 w-4" />
        </button>
      </div>

      {/* Others' Statuses */}
      <div className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#00a884]">
        Pembaruan Terbaru (24 Jam)
      </div>

      {loading ? (
        <div className="flex flex-1 items-center justify-center py-10 text-xs text-[#8696a0]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#00a884]" />
          Memuat status...
        </div>
      ) : groupedOthers.length === 0 ? (
        <div className="px-6 py-10 text-center text-xs text-[#8696a0]">
          Belum ada status dari kontak lain dalam 24 jam terakhir.
        </div>
      ) : (
        groupedOthers.map((group) => (
          <button
            key={group.username}
            type="button"
            onClick={() => openViewer(group.items)}
            className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-[#202c33]/80 border-b border-[#202c33]/60 cursor-pointer"
          >
            <StatusAvatar
              user={group.user}
              ringColor={group.hasUnseen ? "bg-[#00a884]" : "bg-[#536570]"}
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-medium text-[#e9edef]">
                {group.user?.displayName ?? group.username}
              </div>
              <div className="text-xs text-[#8696a0]">
                {formatRelativeTime(group.latestAt)} · {group.items.length} status
              </div>
            </div>
          </button>
        ))
      )}

      {/* CREATE STATUS MODAL */}
      {showComposer && (
        <div
          onClick={() => setShowComposer(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#2a3942] bg-[#111b21] shadow-2xl"
          >
            <div className="flex items-center justify-between bg-[#202c33] px-4 py-3">
              <span className="text-sm font-semibold text-white">
                Buat Status Baru
              </span>
              <div className="flex items-center gap-2">
                {composerMode === "text" && (
                  <button
                    type="button"
                    onClick={() =>
                      setBgIndex((i) => (i + 1) % STATUS_BG_COLORS.length)
                    }
                    title="Ganti warna latar"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[#aebac1] hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <Palette className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowComposer(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[#aebac1] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {composerMode === "text" ? (
              <div
                className="flex min-h-[260px] items-center justify-center p-6 transition-colors duration-300"
                style={{ backgroundColor: STATUS_BG_COLORS[bgIndex] }}
              >
                <textarea
                  rows={4}
                  maxLength={700}
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  placeholder="Ketik status Anda..."
                  className="w-full resize-none bg-transparent text-center text-xl font-medium text-white placeholder-white/60 outline-none"
                />
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 p-5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  onChange={handlePickMedia}
                  className="hidden"
                />
                {mediaPreview && mediaFile ? (
                  <div className="relative max-h-[260px] w-full overflow-hidden rounded-xl bg-black">
                    {mediaFile.type.startsWith("video/") ? (
                      <video
                        src={mediaPreview}
                        controls
                        className="max-h-[260px] w-full object-contain"
                      />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={mediaPreview}
                        alt="Preview status"
                        className="max-h-[260px] w-full object-contain"
                      />
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex h-44 w-full flex-col items-center justify-center rounded-xl border border-dashed border-[#3b4a54] bg-[#202c33]/50 text-[#aebac1] hover:border-[#00a884] hover:text-white cursor-pointer"
                  >
                    <ImagePlus className="mb-2 h-8 w-8 text-[#00a884]" />
                    <span className="text-xs">
                      Pilih Foto atau Video (maks 4 MB)
                    </span>
                  </button>
                )}

                <input
                  type="text"
                  maxLength={200}
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  placeholder="Tambahkan keterangan (opsional)..."
                  className="w-full rounded-xl bg-[#202c33] px-3.5 py-2.5 text-sm text-white placeholder-[#8696a0] outline-none"
                />
              </div>
            )}

            {error && (
              <p className="px-4 pb-2 text-xs text-red-400">{error}</p>
            )}

            <div className="flex items-center justify-between bg-[#202c33] px-4 py-3">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setComposerMode("text")}
                  className={[
                    "rounded-full px-3 py-1 text-xs font-medium cursor-pointer",
                    composerMode === "text"
                      ? "bg-[#0a332c] text-[#00a884]"
                      : "text-[#8696a0]",
                  ].join(" ")}
                >
                  Teks
                </button>
                <button
                  type="button"
                  onClick={() => setComposerMode("media")}
                  className={[
                    "rounded-full px-3 py-1 text-xs font-medium cursor-pointer",
                    composerMode === "media"
                      ? "bg-[#0a332c] text-[#00a884]"
                      : "text-[#8696a0]",
                  ].join(" ")}
                >
                  Foto / Video
                </button>
              </div>

              <button
                type="button"
                disabled={posting}
                onClick={() => void handlePostStatus()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#00a884] px-4 py-2 text-xs font-semibold text-[#111b21] hover:bg-[#06cf9c] disabled:opacity-50 cursor-pointer"
              >
                {posting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>Kirim Status</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FULLSCREEN STATUS VIEWER */}
      {viewerGroup && activeViewerItem && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-black"
          style={{
            backgroundColor:
              activeViewerItem.mediaId ? "#000000" : activeViewerItem.bgColor || "#005c4b",
          }}
        >
          {/* Progress bars */}
          <div className="flex gap-1.5 px-3 pt-3">
            {viewerGroup.map((item, idx) => (
              <div
                key={item.id}
                className="h-1 flex-1 overflow-hidden rounded-full bg-white/25"
              >
                <div
                  className={[
                    "h-full bg-white transition-all duration-300",
                    idx <= viewerIdx ? "w-full" : "w-0",
                  ].join(" ")}
                />
              </div>
            ))}
          </div>

          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-3">
              <StatusAvatar user={activeViewerItem.user} size="sm" />
              <div>
                <div className="text-sm font-semibold text-white">
                  {activeViewerItem.user?.displayName ?? activeViewerItem.username}
                </div>
                <div className="text-[11px] text-white/70">
                  {formatRelativeTime(activeViewerItem.createdAt)}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {activeViewerItem.username === currentUser.username && (
                <button
                  type="button"
                  onClick={() => void handleDeleteStatus(activeViewerItem.id)}
                  title="Hapus status"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-black/25 text-white/80 hover:bg-red-500/40 hover:text-white cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewerGroup(null)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/25 text-white hover:bg-black/50 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Content */}
          <div className="relative flex flex-1 items-center justify-center overflow-hidden px-4">
            <button
              type="button"
              onClick={() => stepViewer(-1)}
              aria-label="Sebelumnya"
              className="absolute left-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/25 text-white hover:bg-black/50 cursor-pointer"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>

            {activeViewerItem.mediaId &&
            activeViewerItem.mediaType === "video" ? (
              <video
                src={`/api/secondchat/media/${activeViewerItem.mediaId}`}
                controls
                autoPlay
                playsInline
                className="max-h-[72vh] max-w-full rounded-lg"
              />
            ) : activeViewerItem.mediaId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/secondchat/media/${activeViewerItem.mediaId}`}
                alt="Status"
                className="max-h-[72vh] max-w-full rounded-lg object-contain"
              />
            ) : (
              <p className="max-w-lg text-center text-2xl sm:text-3xl font-medium text-white whitespace-pre-wrap">
                {activeViewerItem.text}
              </p>
            )}

            <button
              type="button"
              onClick={() => stepViewer(1)}
              aria-label="Berikutnya"
              className="absolute right-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/25 text-white hover:bg-black/50 cursor-pointer"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </div>

          {/* Footer (caption + viewer count) */}
          <div className="flex flex-col items-center gap-2 bg-gradient-to-t from-black/60 to-transparent px-6 pb-6 pt-3">
            {activeViewerItem.mediaId && activeViewerItem.text && (
              <p className="text-center text-sm text-white">
                {activeViewerItem.text}
              </p>
            )}
            {activeViewerItem.username === currentUser.username && (
              <div className="inline-flex items-center gap-1.5 rounded-full bg-black/40 px-3 py-1 text-xs text-white/85">
                <Eye className="h-3.5 w-3.5" />
                <span>
                  Dilihat oleh {activeViewerItem.viewedBy.length}
                  {activeViewerItem.viewedBy.length > 0
                    ? ` (${activeViewerItem.viewedBy.join(", ")})`
                    : ""}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
