"use client";

import {
  ArrowLeft,
  CheckCheck,
  Film,
  ImageIcon,
  Loader2,
  LogOut,
  MessageCircle,
  Paperclip,
  Search,
  Send,
  Smile,
  User,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";

type Username = "wildan" | "betha";

interface AccountInfo {
  username: Username;
  displayName: string;
  bio: string;
  avatarColor: string;
  initials: string;
}

interface ChatMessage {
  id: string;
  from: Username;
  to: Username;
  text: string;
  timestamp: number;
  read: boolean;
  mediaId?: string;
  mediaType?: "image" | "video";
  mediaMime?: string;
  mediaName?: string;
  mediaSize?: number;
  pending?: boolean;
}

interface SecondChatAppProps {
  embedded?: boolean;
}

const STORAGE_KEY = "brigade_secondchat_user";
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB
const QUICK_EMOJIS = [
  "👍", "🙏", "😊", "😂", "❤️", "🔥", "👌", "✅", "🎉", "😎", "🫡", "🤝",
];

function formatTimeWib(timestampMs: number): string {
  if (!timestampMs) return "";
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta",
  })
    .format(new Date(timestampMs))
    .replace(":", ".");
}

function formatDateDivider(timestampMs: number): string {
  const date = new Date(timestampMs);
  const now = new Date();
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (sameDay) return "HARI INI";

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()
  ) {
    return "KEMARIN";
  }

  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  })
    .format(date)
    .toUpperCase();
}

function formatBytes(bytes?: number): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SecondChatApp({ embedded = true }: SecondChatAppProps) {
  const [currentUser, setCurrentUser] = useState<Username | null>(null);
  const [loginInput, setLoginInput] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  const [me, setMe] = useState<AccountInfo | null>(null);
  const [peer, setPeer] = useState<AccountInfo | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unreadFromPeer, setUnreadFromPeer] = useState(0);
  const [chatOpen, setChatOpen] = useState(true);
  const [loading, setLoading] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [showEmoji, setShowEmoji] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  // Selected media before send
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [pendingMediaType, setPendingMediaType] = useState<"image" | "video" | null>(null);

  // Full-screen image lightbox
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const prevMsgCountRef = useRef(0);

  // Restore saved SecondChat username
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY)?.trim().toLowerCase();
      if (saved === "wildan" || saved === "betha") {
        setCurrentUser(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Clean up object URLs on unmount/change
  useEffect(() => {
    return () => {
      if (pendingPreviewUrl) {
        URL.revokeObjectURL(pendingPreviewUrl);
      }
    };
  }, [pendingPreviewUrl]);

  const fetchConversation = useCallback(
    async (username: Username, markRead: boolean, showSpinner = false) => {
      if (showSpinner) setLoading(true);
      try {
        const res = await fetch(
          `/api/secondchat/messages?username=${encodeURIComponent(username)}&markRead=${markRead ? "1" : "0"}`,
          { cache: "no-store" }
        );
        if (res.status === 401) {
          window.location.href = "/";
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (data.ok) {
          setMe(data.me ?? null);
          setPeer(data.peer ?? null);
          setMessages(Array.isArray(data.messages) ? data.messages : []);
          setUnreadFromPeer(Number(data.unreadFromPeer ?? 0));
        }
      } catch {
        // silent poll retry
      } finally {
        if (showSpinner) setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!currentUser) return;
    void fetchConversation(currentUser, chatOpen, true);
    const timer = setInterval(() => {
      void fetchConversation(currentUser, chatOpen, false);
    }, 2000);
    return () => clearInterval(timer);
  }, [chatOpen, currentUser, fetchConversation]);

  // Auto-scroll when new message arrives
  useEffect(() => {
    if (messages.length !== prevMsgCountRef.current) {
      prevMsgCountRef.current = messages.length;
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length]);

  const handleLoginSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = loginInput.trim().toLowerCase();
    if (cleaned !== "wildan" && cleaned !== "betha") {
      setLoginError("Username tidak ditemukan. Gunakan: wildan atau betha.");
      return;
    }
    setLoginError(null);
    setCurrentUser(cleaned);
    setChatOpen(true);
    try {
      window.localStorage.setItem(STORAGE_KEY, cleaned);
    } catch {
      // ignore
    }
  };

  const quickLogin = (username: Username) => {
    setLoginInput(username);
    setLoginError(null);
    setCurrentUser(username);
    setChatOpen(true);
    try {
      window.localStorage.setItem(STORAGE_KEY, username);
    } catch {
      // ignore
    }
  };

  const handleSwitchAccount = () => {
    setCurrentUser(null);
    setMessages([]);
    setMe(null);
    setPeer(null);
    clearPendingFile();
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const clearPendingFile = () => {
    if (pendingPreviewUrl) {
      URL.revokeObjectURL(pendingPreviewUrl);
    }
    setPendingFile(null);
    setPendingPreviewUrl(null);
    setPendingMediaType(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorToast("Ukuran maksimal file 4 MB agar aman dikirim di Vercel.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    const isImage = file.type.startsWith("image/");
    const isVideo = file.type.startsWith("video/");
    if (!isImage && !isVideo) {
      setErrorToast("Pilih file gambar (JPG/PNG/WEBP/GIF) atau video (MP4/WEBM/MOV).");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    setErrorToast(null);
    setPendingFile(file);
    setPendingMediaType(isImage ? "image" : "video");
    setPendingPreviewUrl(URL.createObjectURL(file));
    composerRef.current?.focus();
  };

  const handleSend = async () => {
    if (!currentUser || sending) return;
    const text = draft.trim();
    if (!text && !pendingFile) return;

    setSending(true);
    setErrorToast(null);
    setShowEmoji(false);

    try {
      let mediaId: string | undefined;

      if (pendingFile) {
        const formData = new FormData();
        formData.append("username", currentUser);
        formData.append("file", pendingFile);

        const uploadRes = await fetch("/api/secondchat/upload", {
          method: "POST",
          body: formData,
        });
        const uploadData = await uploadRes.json();
        if (!uploadRes.ok || !uploadData.ok) {
          setErrorToast(uploadData.error ?? "Gagal mengunggah media.");
          setSending(false);
          return;
        }
        mediaId = uploadData.media.id;
      }

      const sendRes = await fetch("/api/secondchat/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: currentUser,
          text,
          mediaId,
        }),
      });
      const sendData = await sendRes.json();
      if (!sendRes.ok || !sendData.ok) {
        setErrorToast(sendData.error ?? "Gagal mengirim pesan.");
        return;
      }

      setDraft("");
      clearPendingFile();
      setMessages((prev) => [...prev, sendData.message]);
      composerRef.current?.focus();
    } catch {
      setErrorToast("Koneksi terputus saat mengirim pesan.");
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const lastMessage = messages[messages.length - 1];
  const lastPreview = lastMessage
    ? lastMessage.mediaType === "image"
      ? `Foto${lastMessage.text ? `: ${lastMessage.text}` : ""}`
      : lastMessage.mediaType === "video"
      ? `Video${lastMessage.text ? `: ${lastMessage.text}` : ""}`
      : lastMessage.text
    : "Belum ada pesan";

  const peerMatchesSearch =
    !searchQuery.trim() ||
    (peer?.displayName ?? "").toLowerCase().includes(searchQuery.toLowerCase()) ||
    lastPreview.toLowerCase().includes(searchQuery.toLowerCase());

  const messagesWithDividers = useMemo(() => {
    const items: Array<
      | { kind: "divider"; key: string; label: string }
      | { kind: "message"; key: string; message: ChatMessage }
    > = [];
    let lastDate = "";
    for (const msg of messages) {
      const label = formatDateDivider(msg.timestamp);
      if (label !== lastDate) {
        items.push({ kind: "divider", key: `d-${msg.id}-${label}`, label });
        lastDate = label;
      }
      items.push({ kind: "message", key: msg.id, message: msg });
    }
    return items;
  }, [messages]);

  // USERNAME LOGIN SCREEN
  if (!currentUser) {
    return (
      <div
        className={[
          "relative flex w-full items-center justify-center overflow-hidden bg-[#0b141a] text-[#e9edef] font-sans p-6",
          embedded ? "h-full" : "h-screen",
        ].join(" ")}
      >
        {/* Subtle WhatsApp-style dark pattern */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage:
              "radial-gradient(#e9edef 1px, transparent 1px), radial-gradient(#e9edef 1px, transparent 1px)",
            backgroundSize: "34px 34px",
            backgroundPosition: "0 0, 17px 17px",
          }}
        />

        <div className="relative z-10 w-full max-w-md rounded-2xl border border-[#2a3942] bg-[#111b21]/95 p-7 sm:p-8 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#00a884] to-[#005c4b] text-white shadow-lg">
              <MessageCircle className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-tight text-white">
                SecondChat
              </h2>
              <p className="text-xs text-[#8696a0]">
                Masuk dengan username untuk mulai chat
              </p>
            </div>
          </div>

          <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="secondchat-username"
                className="mb-1.5 block text-xs font-medium text-[#aebac1]"
              >
                Username Akun
              </label>
              <div className="flex items-center gap-2.5 rounded-xl border border-[#2a3942] bg-[#202c33] px-3.5 py-2.5 focus-within:border-[#00a884]">
                <User className="h-4 w-4 text-[#8696a0]" />
                <input
                  id="secondchat-username"
                  type="text"
                  autoComplete="off"
                  placeholder="Ketik wildan atau betha"
                  value={loginInput}
                  onChange={(e) => {
                    setLoginInput(e.target.value);
                    if (loginError) setLoginError(null);
                  }}
                  className="w-full bg-transparent text-sm text-white placeholder-[#8696a0] outline-none"
                />
              </div>
              {loginError && (
                <p className="mt-2 text-xs text-red-400">{loginError}</p>
              )}
            </div>

            <button
              type="submit"
              className="w-full rounded-xl bg-[#00a884] py-2.5 text-sm font-semibold text-[#111b21] transition hover:bg-[#06cf9c] cursor-pointer"
            >
              Masuk ke SecondChat
            </button>
          </form>

          <div className="mt-6 border-t border-[#2a3942] pt-5">
            <p className="mb-2.5 text-[11px] uppercase tracking-wider text-[#8696a0]">
              Pilih Cepat Akun Tersedia
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {(["wildan", "betha"] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => quickLogin(u)}
                  className="flex items-center gap-2.5 rounded-xl border border-[#2a3942] bg-[#202c33] px-3.5 py-2.5 text-left transition hover:border-[#00a884]/70 hover:bg-[#2a3942] cursor-pointer"
                >
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white"
                    style={{
                      backgroundColor: u === "wildan" ? "#00a884" : "#e17076",
                    }}
                  >
                    {u[0].toUpperCase()}
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-white capitalize">
                      {u}
                    </div>
                    <div className="text-[10px] text-[#8696a0]">@{u}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // MAIN WHATSAPP-LIKE SECONDCHAT UI
  return (
    <div
      className={[
        "relative flex w-full overflow-hidden bg-[#111b21] text-[#e9edef] font-sans",
        embedded ? "h-full" : "h-screen",
      ].join(" ")}
    >
      {/* LEFT SIDEBAR */}
      <aside
        className={[
          "flex h-full w-full flex-col border-r border-[#2a3942] bg-[#111b21] md:w-[320px] lg:w-[360px] shrink-0",
          chatOpen ? "hidden md:flex" : "flex",
        ].join(" ")}
      >
        <header className="flex h-[58px] items-center justify-between bg-[#202c33] px-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
              style={{ backgroundColor: me?.avatarColor ?? "#00a884" }}
            >
              {me?.initials ?? currentUser[0].toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white">
                SecondChat
              </div>
              <div className="truncate text-[11px] text-[#00a884]">
                Login sebagai @{currentUser}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSwitchAccount}
            title="Ganti akun / Keluar"
            className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-[#aebac1] transition hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Ganti</span>
          </button>
        </header>

        {/* Search */}
        <div className="px-3 py-2.5 border-b border-[#202c33]">
          <div className="flex items-center gap-2.5 rounded-lg bg-[#202c33] px-3 py-1.5">
            <Search className="h-4 w-4 text-[#8696a0]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari obrolan"
              className="w-full bg-transparent text-sm text-[#e9edef] placeholder-[#8696a0] outline-none"
            />
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <span className="rounded-full bg-[#0a332c] px-3 py-1 text-xs font-medium text-[#00a884]">
              Semua
            </span>
            {unreadFromPeer > 0 && (
              <span className="rounded-full bg-[#202c33] px-3 py-1 text-xs font-medium text-[#aebac1]">
                Belum dibaca {unreadFromPeer}
              </span>
            )}
          </div>
        </div>

        {/* Contact List */}
        <div className="flex-1 overflow-y-auto">
          {peer && peerMatchesSearch && (
            <button
              type="button"
              onClick={() => {
                setChatOpen(true);
                setUnreadFromPeer(0);
              }}
              className={[
                "flex w-full items-center gap-3 px-3.5 py-3 text-left transition border-b border-[#202c33]/70 cursor-pointer",
                chatOpen ? "bg-[#2a3942]" : "hover:bg-[#202c33]/80",
              ].join(" ")}
            >
              <div className="relative shrink-0">
                <div
                  className="flex h-12 w-12 items-center justify-center rounded-full text-base font-bold text-white"
                  style={{ backgroundColor: peer.avatarColor }}
                >
                  {peer.initials}
                </div>
                <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#111b21] bg-[#00a884]" />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[15px] font-medium text-[#e9edef]">
                    {peer.displayName}
                  </span>
                  <span
                    className={[
                      "shrink-0 text-[11px]",
                      unreadFromPeer > 0 ? "text-[#00a884]" : "text-[#8696a0]",
                    ].join(" ")}
                  >
                    {lastMessage ? formatTimeWib(lastMessage.timestamp) : ""}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1 truncate text-[13px] text-[#8696a0]">
                    {lastMessage?.from === currentUser && (
                      <CheckCheck
                        className={[
                          "h-3.5 w-3.5 shrink-0",
                          lastMessage.read ? "text-[#53bdeb]" : "text-[#8696a0]",
                        ].join(" ")}
                      />
                    )}
                    {lastMessage?.mediaType === "image" && (
                      <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                    )}
                    {lastMessage?.mediaType === "video" && (
                      <Film className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">{lastPreview}</span>
                  </p>
                  {unreadFromPeer > 0 && (
                    <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#00a884] px-1.5 text-[11px] font-semibold text-[#111b21]">
                      {unreadFromPeer}
                    </span>
                  )}
                </div>
              </div>
            </button>
          )}
        </div>
      </aside>

      {/* RIGHT CHAT PANEL */}
      <main
        className={[
          "relative flex h-full flex-1 flex-col bg-[#0b141a]",
          chatOpen ? "flex" : "hidden md:flex",
        ].join(" ")}
      >
        {/* Subtle wallpaper */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage:
              "radial-gradient(#e9edef 1px, transparent 1px), radial-gradient(#e9edef 1px, transparent 1px)",
            backgroundSize: "34px 34px",
            backgroundPosition: "0 0, 17px 17px",
          }}
        />

        {/* Chat Header */}
        <header className="relative z-10 flex h-[58px] shrink-0 items-center justify-between bg-[#202c33] px-4 border-l border-[#2a3942]/50">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#aebac1] hover:bg-white/10 md:hidden cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
              style={{ backgroundColor: peer?.avatarColor ?? "#e17076" }}
            >
              {peer?.initials ?? "?"}
            </div>
            <div className="min-w-0">
              <div className="truncate text-[15px] font-medium text-[#e9edef]">
                {peer?.displayName ?? "Memuat..."}
              </div>
              <div className="truncate text-[11px] text-[#00a884]">
                online · @{peer?.username ?? ""}
              </div>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-[10px] tracking-[0.14em] uppercase text-[#8696a0]">
            <span>SECONDCHAT · VERCEL LOCAL</span>
          </div>
        </header>

        {/* Messages Feed */}
        <div className="relative z-10 flex-1 overflow-y-auto px-4 py-4 sm:px-8 md:px-12 space-y-1.5">
          {loading && messages.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-[#8696a0]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Memuat percakapan...
            </div>
          ) : (
            messagesWithDividers.map((item) => {
              if (item.kind === "divider") {
                return (
                  <div key={item.key} className="flex justify-center py-2">
                    <span className="rounded-lg bg-[#182229] px-3 py-1 text-[11px] font-medium tracking-wide text-[#8696a0] shadow">
                      {item.label}
                    </span>
                  </div>
                );
              }

              const msg = item.message;
              const isMe = msg.from === currentUser;
              const mediaUrl = msg.mediaId
                ? `/api/secondchat/media/${msg.mediaId}`
                : null;

              return (
                <div
                  key={item.key}
                  className={[
                    "flex w-full",
                    isMe ? "justify-end" : "justify-start",
                  ].join(" ")}
                >
                  <div
                    className={[
                      "relative max-w-[84%] sm:max-w-[68%] rounded-xl px-2.5 py-2 text-[14px] leading-[19px] shadow-sm break-words",
                      isMe
                        ? "bg-[#005c4b] text-[#e9edef] rounded-tr-none"
                        : "bg-[#202c33] text-[#e9edef] rounded-tl-none",
                    ].join(" ")}
                  >
                    {/* Image Attachment */}
                    {mediaUrl && msg.mediaType === "image" && (
                      <button
                        type="button"
                        onClick={() => setLightboxUrl(mediaUrl)}
                        className="mb-1.5 block overflow-hidden rounded-lg bg-black/25 cursor-zoom-in"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={mediaUrl}
                          alt={msg.mediaName || "Gambar"}
                          className="max-h-[300px] w-full object-cover transition hover:scale-[1.01]"
                        />
                      </button>
                    )}

                    {/* Video Attachment */}
                    {mediaUrl && msg.mediaType === "video" && (
                      <div className="mb-1.5 overflow-hidden rounded-lg bg-black">
                        <video
                          src={mediaUrl}
                          controls
                          playsInline
                          preload="metadata"
                          className="max-h-[300px] w-full"
                        />
                      </div>
                    )}

                    {/* Text / Caption + Timestamp */}
                    <div className="flex flex-wrap items-end justify-between gap-x-3">
                      {msg.text ? (
                        <span className="whitespace-pre-wrap">{msg.text}</span>
                      ) : (
                        <span className="text-[11px] text-white/55">
                          {msg.mediaName ?? ""}
                        </span>
                      )}
                      <span className="ml-auto inline-flex items-center gap-1 pt-0.5 text-[10.5px] leading-none text-white/60 select-none">
                        <span>{formatTimeWib(msg.timestamp)}</span>
                        {isMe && (
                          <CheckCheck
                            className={[
                              "h-3.5 w-3.5",
                              msg.read ? "text-[#53bdeb]" : "text-white/55",
                            ].join(" ")}
                          />
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Pending Media Preview */}
        {pendingPreviewUrl && pendingFile && (
          <div className="relative z-20 mx-3 mb-2 flex items-center gap-3 rounded-xl border border-[#2a3942] bg-[#182229] p-2.5 shadow-lg">
            <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-black">
              {pendingMediaType === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={pendingPreviewUrl}
                  alt="Preview"
                  className="h-full w-full object-cover"
                />
              ) : (
                <video
                  src={pendingPreviewUrl}
                  className="h-full w-full object-cover"
                  muted
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-white">
                {pendingFile.name}
              </div>
              <div className="text-[11px] text-[#8696a0]">
                {pendingMediaType === "image" ? "Gambar" : "Video"} ·{" "}
                {formatBytes(pendingFile.size)}
              </div>
            </div>
            <button
              type="button"
              onClick={clearPendingFile}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#8696a0] hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Quick Emoji Picker */}
        {showEmoji && (
          <div className="relative z-20 mx-3 mb-2 flex flex-wrap gap-1.5 rounded-xl border border-[#2a3942] bg-[#202c33] p-2.5 shadow-xl">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  setDraft((prev) => prev + emoji);
                  composerRef.current?.focus();
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-lg transition hover:bg-white/10 cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* Error Toast */}
        {errorToast && (
          <div className="relative z-20 mx-3 mb-2 flex items-center justify-between rounded-lg border border-red-500/30 bg-red-500/15 px-3 py-1.5 text-xs text-red-300">
            <span>{errorToast}</span>
            <button
              type="button"
              onClick={() => setErrorToast(null)}
              className="ml-2 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Composer */}
        <footer className="relative z-10 flex items-end gap-1.5 sm:gap-2 bg-[#202c33] px-2.5 py-2.5 sm:px-4">
          <button
            type="button"
            onClick={() => setShowEmoji((v) => !v)}
            title="Emoji"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#8696a0] transition hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <Smile className="h-5 w-5" />
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Kirim Gambar atau Video (maks 4 MB)"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#8696a0] transition hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <Paperclip className="h-5 w-5" />
          </button>

          <textarea
            ref={composerRef}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              pendingFile ? "Tambahkan keterangan..." : "Ketik pesan"
            }
            className="max-h-28 min-h-[42px] flex-1 resize-none rounded-lg bg-[#2a3942] px-4 py-2.5 text-[14px] text-[#e9edef] placeholder-[#8696a0] outline-none"
          />

          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={(!draft.trim() && !pendingFile) || sending}
            title="Kirim"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-[#111b21] transition hover:bg-[#06cf9c] disabled:bg-[#2a3942] disabled:text-[#8696a0] cursor-pointer"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4 translate-x-[-1px]" />
            )}
          </button>
        </footer>
      </main>

      {/* Image Lightbox */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm cursor-zoom-out"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute right-5 top-5 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightboxUrl}
            alt="Preview penuh"
            className="max-h-[90vh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
