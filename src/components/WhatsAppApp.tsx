"use client";

import Link from "next/link";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Loader2,
  LogOut,
  MessageSquarePlus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Smile,
  Smartphone,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

interface SessionInfo {
  id: string;
  name: string;
  status: string;
  phone?: string;
}

interface ChatItem {
  id: string;
  name: string;
  isGroup: boolean;
  unreadCount: number;
  lastMessage: string;
  timestamp: number;
  fromMe?: boolean;
}

interface MessageItem {
  id: string;
  chatId: string;
  body: string;
  fromMe: boolean;
  timestamp: number;
  senderName?: string;
  ack?: number;
  type?: string;
  pending?: boolean;
}

type FilterMode = "all" | "unread" | "groups";

const QUICK_EMOJIS = [
  "👍", "🙏", "😊", "😂", "❤️", "🔥", "👌", "✅", "🎉", "😎", "🫡", "🤝",
];

function isSessionReady(status?: string): boolean {
  if (!status) return false;
  const s = status.toLowerCase();
  return s === "ready" || s === "connected" || s === "open" || s === "authenticated";
}

function formatChatTime(timestampMs: number): string {
  if (!timestampMs) return "";
  const date = new Date(timestampMs);
  const now = new Date();

  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (sameDay) {
    return new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Jakarta",
    })
      .format(date)
      .replace(":", ".");
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear();

  if (isYesterday) return "Kemarin";

  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(date);
}

function formatBubbleTime(timestampMs: number): string {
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

function getInitials(name: string): string {
  const clean = name.replace(/[^\p{L}\p{N}\s]/gu, "").trim();
  if (!clean) return "WA";
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function normalizePhoneInput(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = "62" + digits.slice(1);
  return digits ? `${digits}@c.us` : "";
}

function MessageTick({ ack, pending }: { ack?: number; pending?: boolean }) {
  if (pending) return <Loader2 className="h-3 w-3 animate-spin text-white/55" />;
  if (typeof ack === "number" && ack >= 3) {
    return <CheckCheck className="h-3.5 w-3.5 text-[#53bdeb]" />;
  }
  if (typeof ack === "number" && ack >= 2) {
    return <CheckCheck className="h-3.5 w-3.5 text-[#8696a0]" />;
  }
  return <Check className="h-3.5 w-3.5 text-[#8696a0]" />;
}

export interface WhatsAppAppProps {
  embedded?: boolean;
  onBack?: () => void;
}

export function WhatsAppApp({ embedded = false, onBack }: WhatsAppAppProps) {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [reachable, setReachable] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<SessionInfo | null>(null);

  const [chats, setChats] = useState<ChatItem[]>([]);
  const [selectedChat, setSelectedChat] = useState<ChatItem | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);

  // Modals / pairing state
  const [showNewChat, setShowNewChat] = useState(false);
  const [newChatPhone, setNewChatPhone] = useState("");
  const [newChatName, setNewChatName] = useState("");
  const [showPairModal, setShowPairModal] = useState(false);
  const [qrData, setQrData] = useState<string | null>(null);
  const [pairPhone, setPairPhone] = useState("");
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const sessionReady = isSessionReady(activeSession?.status);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/wa/status", { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/";
        return;
      }
      const data = await res.json();
      setConfigured(Boolean(data.configured));
      setReachable(Boolean(data.reachable));
      setActiveSession(data.activeSession ?? null);
      setStatusError(data.error ?? null);
    } catch {
      setReachable(false);
      setStatusError("Gagal memeriksa status OpenWA.");
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const fetchChats = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch(
        `/api/wa/chats?sessionId=${encodeURIComponent(sessionId)}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.chats)) {
        setChats(data.chats);
      }
    } catch {
      // silent poll error
    }
  }, []);

  const fetchMessages = useCallback(
    async (sessionId: string, chatId: string, silent = false) => {
      if (!silent) setLoadingMessages(true);
      try {
        const res = await fetch(
          `/api/wa/messages?sessionId=${encodeURIComponent(sessionId)}&chatId=${encodeURIComponent(chatId)}&limit=80`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.messages)) {
          setMessages(data.messages);
        }
      } finally {
        if (!silent) setLoadingMessages(false);
      }
    },
    []
  );

  const fetchQr = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch("/api/wa/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "qr", sessionId }),
      });
      const data = await res.json();
      if (data.ok && data.qr) {
        setQrData(data.qr);
      }
    } catch {
      // ignore
    }
  }, []);

  // Initial status fetch
  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  // Poll status while waiting for connection
  useEffect(() => {
    if (!configured || sessionReady) return;
    const timer = setInterval(() => {
      void fetchStatus();
      if (activeSession?.id) {
        void fetchQr(activeSession.id);
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [activeSession?.id, configured, fetchQr, fetchStatus, sessionReady]);

  // Poll chats when session is ready
  useEffect(() => {
    if (!activeSession?.id || !sessionReady) return;
    void fetchChats(activeSession.id);
    const timer = setInterval(() => {
      void fetchChats(activeSession.id);
    }, 4000);
    return () => clearInterval(timer);
  }, [activeSession?.id, fetchChats, sessionReady]);

  // Load & poll active chat messages
  useEffect(() => {
    if (!activeSession?.id || !selectedChat?.id || !sessionReady) return;
    void fetchMessages(activeSession.id, selectedChat.id, false);
    const timer = setInterval(() => {
      void fetchMessages(activeSession.id, selectedChat.id, true);
    }, 3500);
    return () => clearInterval(timer);
  }, [activeSession?.id, fetchMessages, selectedChat?.id, sessionReady]);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, selectedChat?.id]);

  const handleSessionAction = async (
    action: "create" | "start" | "logout" | "qr" | "pair"
  ) => {
    setSessionBusy(true);
    setActionFeedback(null);
    try {
      const payload: Record<string, string> = { action };
      if (action === "create") payload.name = "brigade-wa";
      if (activeSession?.id && action !== "create") {
        payload.sessionId = activeSession.id;
      }
      if (action === "pair") {
        payload.phoneNumber = pairPhone;
      }

      const res = await fetch("/api/wa/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!data.ok) {
        setActionFeedback(data.error ?? "Aksi sesi gagal dijalankan.");
        return;
      }

      if (action === "qr" && data.qr) {
        setQrData(data.qr);
      } else if (action === "pair" && data.pairingCode) {
        setPairingCode(data.pairingCode);
      } else if (action === "logout") {
        setChats([]);
        setSelectedChat(null);
        setMessages([]);
        setQrData(null);
        setPairingCode(null);
      }

      await fetchStatus();
      if ((action === "start" || action === "create") && data.data?.id) {
        await fetchQr(String(data.data.id));
      } else if (action === "start" && activeSession?.id) {
        await fetchQr(activeSession.id);
      }
    } catch {
      setActionFeedback("Gagal menghubungi server OpenWA.");
    } finally {
      setSessionBusy(false);
    }
  };

  const handleSendMessage = async () => {
    if (!activeSession?.id || !selectedChat || !draft.trim() || sending) return;

    const text = draft.trim();
    const optimisticId = `temp-${Date.now()}`;
    const optimisticMsg: MessageItem = {
      id: optimisticId,
      chatId: selectedChat.id,
      body: text,
      fromMe: true,
      timestamp: Date.now(),
      pending: true,
    };

    setDraft("");
    setShowEmoji(false);
    setMessages((prev) => [...prev, optimisticMsg]);
    setSending(true);

    try {
      const res = await fetch("/api/wa/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: activeSession.id,
          chatId: selectedChat.id,
          text,
        }),
      });
      const data = await res.json();
      if (data.ok && data.message) {
        setMessages((prev) =>
          prev.map((m) => (m.id === optimisticId ? { ...data.message, pending: false } : m))
        );
        void fetchChats(activeSession.id);
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        setDraft(text);
        setActionFeedback(data.error ?? "Gagal mengirim pesan.");
      }
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setDraft(text);
      setActionFeedback("Koneksi terputus saat mengirim pesan.");
    } finally {
      setSending(false);
      composerRef.current?.focus();
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSendMessage();
    }
  };

  const handleStartNewChat = (e: FormEvent) => {
    e.preventDefault();
    const chatId = normalizePhoneInput(newChatPhone);
    if (!chatId) return;

    const existing = chats.find((c) => c.id === chatId);
    const chatObj: ChatItem = existing ?? {
      id: chatId,
      name: newChatName.trim() || chatId.replace("@c.us", ""),
      isGroup: false,
      unreadCount: 0,
      lastMessage: "",
      timestamp: Date.now(),
    };

    if (!existing) {
      setChats((prev) => [chatObj, ...prev]);
    }
    setSelectedChat(chatObj);
    setNewChatPhone("");
    setNewChatName("");
    setShowNewChat(false);
    setTimeout(() => composerRef.current?.focus(), 100);
  };

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return chats.filter((chat) => {
      if (filterMode === "unread" && chat.unreadCount <= 0) return false;
      if (filterMode === "groups" && !chat.isGroup) return false;
      if (!q) return true;
      return (
        chat.name.toLowerCase().includes(q) ||
        chat.id.toLowerCase().includes(q) ||
        chat.lastMessage.toLowerCase().includes(q)
      );
    });
  }, [chats, filterMode, searchQuery]);

  // Group messages with date dividers
  const messagesWithDividers = useMemo(() => {
    const items: Array<
      | { kind: "divider"; key: string; label: string }
      | { kind: "message"; key: string; message: MessageItem }
    > = [];
    let lastDateLabel = "";
    for (const msg of messages) {
      const label = formatDateDivider(msg.timestamp);
      if (label !== lastDateLabel) {
        items.push({ kind: "divider", key: `div-${msg.id}-${label}`, label });
        lastDateLabel = label;
      }
      items.push({ kind: "message", key: msg.id, message: msg });
    }
    return items;
  }, [messages]);

  return (
    <div
      className={[
        "flex w-full overflow-hidden bg-[#111b21] text-[#e9edef] font-sans",
        embedded ? "h-full" : "h-screen",
      ].join(" ")}
    >
      {/* LEFT SIDEBAR (Chat List) */}
      <aside
        className={[
          "flex h-full w-full flex-col border-r border-[#2a3942] bg-[#111b21] md:w-[360px] lg:w-[410px] shrink-0",
          selectedChat ? "hidden md:flex" : "flex",
        ].join(" ")}
      >
        {/* Sidebar Top Header */}
        <header className="flex h-[60px] items-center justify-between bg-[#202c33] px-3.5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {!embedded && (
              <Link
                href="/"
                title="Kembali ke Brigade State"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#aebac1] transition hover:bg-white/10 hover:text-white"
              >
                <ArrowLeft className="h-5 w-5" />
              </Link>
            )}
            <div className="relative flex h-9 w-9 items-center justify-center rounded-full bg-[#00a884]/20 text-[#00a884] font-semibold text-xs">
              WA
              <span
                className={[
                  "absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[#202c33]",
                  sessionReady
                    ? "bg-[#00a884]"
                    : reachable
                    ? "bg-amber-400"
                    : "bg-red-500",
                ].join(" ")}
              />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold leading-tight text-[#e9edef]">
                WhatsApp
              </div>
              <div className="truncate text-[11px] text-[#8696a0]">
                {loadingStatus
                  ? "Memeriksa koneksi..."
                  : !configured
                  ? "OpenWA belum dikonfigurasi"
                  : !reachable
                  ? "Server offline"
                  : sessionReady
                  ? activeSession?.phone || activeSession?.name || "Terhubung"
                  : activeSession
                  ? `Status: ${activeSession.status}`
                  : "Belum ada sesi"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowNewChat((v) => !v)}
              title="Chat Baru"
              disabled={!sessionReady}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#aebac1] transition hover:bg-white/10 hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <MessageSquarePlus className="h-[19px] w-[19px]" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPairModal(true);
                if (activeSession?.id) void fetchQr(activeSession.id);
              }}
              title="Tautkan Perangkat / QR"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#aebac1] transition hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <QrCode className="h-[19px] w-[19px]" />
            </button>
            <button
              type="button"
              onClick={() => {
                void fetchStatus();
                if (activeSession?.id && sessionReady) {
                  void fetchChats(activeSession.id);
                }
              }}
              title="Segarkan"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#aebac1] transition hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <RefreshCw className="h-[17px] w-[17px]" />
            </button>
          </div>
        </header>

        {/* New Chat Inline Panel */}
        {showNewChat && (
          <form
            onSubmit={handleStartNewChat}
            className="border-b border-[#2a3942] bg-[#182229] p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#00a884]">
              <span>MULAI CHAT BARU</span>
              <button
                type="button"
                onClick={() => setShowNewChat(false)}
                className="text-[#8696a0] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              placeholder="Nomor WA (contoh: 08123456789)"
              value={newChatPhone}
              onChange={(e) => setNewChatPhone(e.target.value)}
              className="w-full rounded-lg bg-[#2a3942] px-3 py-2 text-sm text-white placeholder-[#8696a0] outline-none focus:ring-1 focus:ring-[#00a884]"
              required
            />
            <input
              type="text"
              placeholder="Nama kontak (opsional)"
              value={newChatName}
              onChange={(e) => setNewChatName(e.target.value)}
              className="w-full rounded-lg bg-[#2a3942] px-3 py-2 text-sm text-white placeholder-[#8696a0] outline-none focus:ring-1 focus:ring-[#00a884]"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#00a884] py-2 text-xs font-semibold text-[#111b21] transition hover:bg-[#06cf9c] cursor-pointer"
            >
              BUKA CHAT
            </button>
          </form>
        )}

        {/* Search Bar */}
        <div className="px-3 py-2 border-b border-[#202c33]">
          <div className="flex items-center gap-3 rounded-lg bg-[#202c33] px-3 py-1.5">
            <Search className="h-4 w-4 text-[#8696a0] shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari atau mulai chat baru"
              className="w-full bg-transparent text-sm text-[#e9edef] placeholder-[#8696a0] outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-[#8696a0] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Filter Chips */}
          <div className="mt-2 flex items-center gap-1.5">
            {(
              [
                { id: "all", label: "Semua" },
                { id: "unread", label: "Belum dibaca" },
                { id: "groups", label: "Grup" },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilterMode(chip.id)}
                className={[
                  "rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer",
                  filterMode === chip.id
                    ? "bg-[#0a332c] text-[#00a884]"
                    : "bg-[#202c33] text-[#8696a0] hover:bg-[#2a3942] hover:text-[#e9edef]",
                ].join(" ")}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {/* Chat List */}
        <div className="flex-1 overflow-y-auto">
          {!sessionReady ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center text-sm text-[#8696a0]">
              <WifiOff className="mb-3 h-9 w-9 text-[#8696a0]/60" />
              <p className="font-medium text-[#e9edef]">
                {!configured
                  ? "OpenWA Belum Terhubung"
                  : "Sesi WhatsApp Belum Aktif"}
              </p>
              <p className="mt-1 text-xs leading-relaxed">
                {!configured
                  ? "Atur OPENWA_BASE_URL dan OPENWA_API_KEY di environment variable untuk mulai chat."
                  : "Klik ikon QR di kanan atas atau panel di sebelah kanan untuk menautkan akun WhatsApp Anda."}
              </p>
            </div>
          ) : filteredChats.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center text-xs text-[#8696a0]">
              <p>Belum ada percakapan yang ditampilkan.</p>
              <button
                type="button"
                onClick={() => setShowNewChat(true)}
                className="mt-3 rounded-full bg-[#00a884] px-4 py-1.5 font-semibold text-[#111b21] hover:bg-[#06cf9c] cursor-pointer"
              >
                Mulai Chat Baru
              </button>
            </div>
          ) : (
            filteredChats.map((chat) => {
              const active = selectedChat?.id === chat.id;
              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => {
                    setSelectedChat(chat);
                    setChats((prev) =>
                      prev.map((c) =>
                        c.id === chat.id ? { ...c, unreadCount: 0 } : c
                      )
                    );
                  }}
                  className={[
                    "flex w-full items-center gap-3 px-3.5 py-3 text-left transition border-b border-[#202c33]/70 cursor-pointer",
                    active ? "bg-[#2a3942]" : "hover:bg-[#202c33]/80",
                  ].join(" ")}
                >
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#6b7c85]/35 text-sm font-semibold text-[#e9edef]">
                    {chat.isGroup ? (
                      <Users className="h-5 w-5 text-[#aebac1]" />
                    ) : (
                      getInitials(chat.name)
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[15px] font-normal text-[#e9edef]">
                        {chat.name}
                      </span>
                      <span
                        className={[
                          "shrink-0 text-[11px]",
                          chat.unreadCount > 0 ? "text-[#00a884]" : "text-[#8696a0]",
                        ].join(" ")}
                      >
                        {formatChatTime(chat.timestamp)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1 truncate text-[13px] text-[#8696a0]">
                        {chat.fromMe && (
                          <CheckCheck className="h-3.5 w-3.5 shrink-0 text-[#8696a0]" />
                        )}
                        <span className="truncate">
                          {chat.lastMessage || "Ketuk untuk membuka percakapan"}
                        </span>
                      </p>
                      {chat.unreadCount > 0 && (
                        <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#00a884] px-1.5 text-[11px] font-semibold text-[#111b21]">
                          {chat.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* RIGHT MAIN PANEL */}
      <main
        className={[
          "relative flex h-full flex-1 flex-col bg-[#0b141a]",
          selectedChat ? "flex" : "hidden md:flex",
        ].join(" ")}
      >
        {/* Subtle WhatsApp dark wallpaper pattern */}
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

        {/* CASE 1: Setup / Not Connected */}
        {!loadingStatus && !configured && (
          <div className="relative z-10 flex h-full items-center justify-center p-6">
            <div className="w-full max-w-lg rounded-2xl border border-[#2a3942] bg-[#202c33] p-6 sm:p-8 shadow-2xl">
              <div className="flex items-center gap-3 text-[#00a884]">
                <Smartphone className="h-6 w-6" />
                <h2 className="text-lg font-semibold text-[#e9edef]">
                  Hubungkan dengan OpenWA
                </h2>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#aebac1]">
                Aplikasi WhatsApp ini terhubung langsung ke gateway open-source{" "}
                <strong className="text-white">rmyndharis/OpenWA</strong>. Karena
                Vercel adalah hosting <em>serverless</em>, jalankan OpenWA di server
                VPS / Docker / komputer Anda, lalu masukkan URL & API Key ke
                Environment Variables:
              </p>

              <div className="mt-4 rounded-xl bg-[#111b21] p-4 font-mono text-xs text-[#00a884] space-y-1.5 overflow-x-auto">
                <div>OPENWA_BASE_URL=https://openwa.domain-anda.com</div>
                <div>OPENWA_API_KEY=api_key_openwa_anda</div>
                <div className="text-[#8696a0]">
                  # Opsional: OPENWA_SESSION_ID=id_sesi
                </div>
              </div>

              <div className="mt-5 text-xs text-[#8696a0] space-y-1">
                <p className="font-semibold text-[#e9edef]">
                  Quick Start OpenWA (Docker):
                </p>
                <code className="block rounded-lg bg-[#111b21] px-3 py-2 text-[11px] text-[#d1d7db] overflow-x-auto">
                  git clone https://github.com/rmyndharis/OpenWA.git &amp;&amp; cd
                  OpenWA &amp;&amp; docker compose -f docker-compose.dev.yml up -d
                </code>
              </div>

              <div className="mt-6 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => void fetchStatus()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#00a884] px-4 py-2 text-xs font-semibold text-[#111b21] transition hover:bg-[#06cf9c] cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Cek Koneksi Lagi
                </button>
                {onBack ? (
                  <button
                    type="button"
                    onClick={onBack}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#3b4a54] px-4 py-2 text-xs font-medium text-[#e9edef] transition hover:bg-white/5 cursor-pointer"
                  >
                    Kembali ke Beranda
                  </button>
                ) : (
                  <Link
                    href="/"
                    className="inline-flex items-center gap-2 rounded-lg border border-[#3b4a54] px-4 py-2 text-xs font-medium text-[#e9edef] transition hover:bg-white/5"
                  >
                    Kembali ke Brigade State
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}

        {/* CASE 2: Configured but server unreachable or needs QR/pairing */}
        {!loadingStatus && configured && !sessionReady && (
          <div className="relative z-10 flex h-full items-center justify-center p-6">
            <div className="w-full max-w-md rounded-2xl border border-[#2a3942] bg-[#202c33] p-6 sm:p-8 text-center shadow-2xl">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#00a884]/15 text-[#00a884]">
                <QrCode className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-lg font-semibold text-[#e9edef]">
                {!reachable
                  ? "Server OpenWA Tidak Terjangkau"
                  : "Tautkan Perangkat WhatsApp"}
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-[#aebac1]">
                {!reachable
                  ? statusError ??
                    "Pastikan server OpenWA sedang berjalan dan OPENWA_BASE_URL serta OPENWA_API_KEY benar."
                  : activeSession
                  ? `Sesi "${activeSession.name}" berstatus: ${activeSession.status}. Scan QR code di WhatsApp ponsel Anda (Perangkat Tertaut).`
                  : "Belum ada sesi aktif. Buat sesi baru untuk mendapatkan QR code login."}
              </p>

              {qrData && (
                <div className="mx-auto mt-5 flex h-56 w-56 items-center justify-center rounded-xl bg-white p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={
                      qrData.startsWith("data:") || qrData.startsWith("http")
                        ? qrData
                        : `data:image/png;base64,${qrData}`
                    }
                    alt="WhatsApp QR Code"
                    className="h-full w-full object-contain"
                  />
                </div>
              )}

              {pairingCode && (
                <div className="mt-4 rounded-xl bg-[#111b21] p-3 text-center">
                  <div className="text-[11px] uppercase tracking-wider text-[#8696a0]">
                    Kode Tautan
                  </div>
                  <div className="mt-1 font-mono text-2xl font-bold tracking-[0.25em] text-[#00a884]">
                    {pairingCode}
                  </div>
                </div>
              )}

              {actionFeedback && (
                <p className="mt-3 text-xs text-red-400">{actionFeedback}</p>
              )}

              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {!activeSession && reachable && (
                  <button
                    type="button"
                    disabled={sessionBusy}
                    onClick={() => void handleSessionAction("create")}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#00a884] px-4 py-2 text-xs font-semibold text-[#111b21] hover:bg-[#06cf9c] disabled:opacity-50 cursor-pointer"
                  >
                    {sessionBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Buat Sesi Baru
                  </button>
                )}
                {activeSession && reachable && (
                  <>
                    <button
                      type="button"
                      disabled={sessionBusy}
                      onClick={() => void handleSessionAction("start")}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#00a884] px-4 py-2 text-xs font-semibold text-[#111b21] hover:bg-[#06cf9c] disabled:opacity-50 cursor-pointer"
                    >
                      {sessionBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Mulai Sesi
                    </button>
                    <button
                      type="button"
                      disabled={sessionBusy}
                      onClick={() => void handleSessionAction("qr")}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#3b4a54] px-4 py-2 text-xs font-medium text-[#e9edef] hover:bg-white/5 disabled:opacity-50 cursor-pointer"
                    >
                      Muat QR Code
                    </button>
                  </>
                )}
                {!reachable && (
                  <button
                    type="button"
                    onClick={() => void fetchStatus()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#00a884] px-4 py-2 text-xs font-semibold text-[#111b21] hover:bg-[#06cf9c] cursor-pointer"
                  >
                    Coba Lagi
                  </button>
                )}
              </div>

              {activeSession && reachable && (
                <div className="mt-5 border-t border-[#2a3942] pt-4 text-left">
                  <label className="block text-[11px] text-[#8696a0] mb-1.5">
                    Atau tautkan dengan nomor HP (Pairing Code):
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="08123456789"
                      value={pairPhone}
                      onChange={(e) => setPairPhone(e.target.value)}
                      className="flex-1 rounded-lg bg-[#111b21] px-3 py-2 text-xs text-white placeholder-[#8696a0] outline-none"
                    />
                    <button
                      type="button"
                      disabled={sessionBusy || !pairPhone.trim()}
                      onClick={() => void handleSessionAction("pair")}
                      className="rounded-lg bg-[#2a3942] px-3 py-2 text-xs font-medium text-[#00a884] hover:bg-[#374752] disabled:opacity-40 cursor-pointer"
                    >
                      Minta Kode
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* CASE 3: Connected, no chat selected */}
        {sessionReady && !selectedChat && (
          <div className="relative z-10 flex h-full flex-col items-center justify-center p-8 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#00a884]/10 text-[#00a884]">
              <Smartphone className="h-9 w-9" />
            </div>
            <h2 className="mt-6 text-2xl font-light text-[#e9edef]">
              Brigade State WhatsApp
            </h2>
            <p className="mt-2 max-w-md text-sm text-[#8696a0] leading-relaxed">
              Pilih percakapan di sebelah kiri atau mulai chat baru dengan teman
              Anda. Semua pesan dikirim melalui sesi OpenWA terenkripsi Anda.
            </p>
          </div>
        )}

        {/* CASE 4: Active Chat View */}
        {sessionReady && selectedChat && (
          <>
            {/* Chat Header */}
            <header className="relative z-10 flex h-[60px] shrink-0 items-center justify-between bg-[#202c33] px-3.5 border-l border-[#2a3942]/50">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedChat(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[#aebac1] hover:bg-white/10 md:hidden cursor-pointer"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#6b7c85]/35 text-xs font-semibold text-[#e9edef]">
                  {selectedChat.isGroup ? (
                    <Users className="h-4.5 w-4.5 text-[#aebac1]" />
                  ) : (
                    getInitials(selectedChat.name)
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-medium text-[#e9edef]">
                    {selectedChat.name}
                  </div>
                  <div className="truncate text-[11px] text-[#8696a0]">
                    {selectedChat.isGroup
                      ? "Grup WhatsApp"
                      : selectedChat.id.replace("@c.us", "")}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (activeSession?.id) {
                    void fetchMessages(activeSession.id, selectedChat.id, false);
                  }
                }}
                title="Muat ulang pesan"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#aebac1] transition hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </header>

            {/* Messages Area */}
            <div className="relative z-10 flex-1 overflow-y-auto px-4 py-4 sm:px-8 md:px-14 space-y-1.5">
              {loadingMessages && messages.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-[#8696a0]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Memuat pesan...
                </div>
              ) : messagesWithDividers.length === 0 ? (
                <div className="flex h-full items-center justify-center">
                  <div className="rounded-lg bg-[#182229] px-4 py-2 text-xs text-[#ffd279] shadow">
                    Belum ada riwayat pesan. Ketik pesan di bawah untuk memulai.
                  </div>
                </div>
              ) : (
                messagesWithDividers.map((item) => {
                  if (item.kind === "divider") {
                    return (
                      <div key={item.key} className="flex justify-center py-2.5">
                        <span className="rounded-lg bg-[#182229] px-3 py-1 text-[11px] font-medium tracking-wide text-[#8696a0] shadow">
                          {item.label}
                        </span>
                      </div>
                    );
                  }

                  const msg = item.message;
                  return (
                    <div
                      key={item.key}
                      className={[
                        "flex w-full",
                        msg.fromMe ? "justify-end" : "justify-start",
                      ].join(" ")}
                    >
                      <div
                        className={[
                          "relative max-w-[82%] sm:max-w-[68%] rounded-lg px-2.5 py-1.5 text-[14.2px] leading-[19px] shadow-sm break-words whitespace-pre-wrap",
                          msg.fromMe
                            ? "bg-[#005c4b] text-[#e9edef] rounded-tr-none"
                            : "bg-[#202c33] text-[#e9edef] rounded-tl-none",
                        ].join(" ")}
                      >
                        {!msg.fromMe && selectedChat.isGroup && msg.senderName && (
                          <div className="mb-0.5 text-[11px] font-semibold text-[#53bdeb]">
                            {msg.senderName}
                          </div>
                        )}
                        <span className="pr-14">{msg.body || `[${msg.type}]`}</span>
                        <span className="float-right ml-2 mt-1.5 inline-flex items-center gap-1 text-[10.5px] leading-none text-white/60 select-none">
                          <span>{formatBubbleTime(msg.timestamp)}</span>
                          {msg.fromMe && (
                            <MessageTick ack={msg.ack} pending={msg.pending} />
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Quick Emoji Picker */}
            {showEmoji && (
              <div className="relative z-20 mx-3 mb-2 flex flex-wrap gap-1.5 rounded-xl border border-[#2a3942] bg-[#202c33] p-2.5 shadow-xl sm:mx-4">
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
            {actionFeedback && (
              <div className="relative z-20 mx-4 mb-2 flex items-center justify-between rounded-lg bg-red-500/15 border border-red-500/30 px-3 py-1.5 text-xs text-red-300">
                <span>{actionFeedback}</span>
                <button
                  type="button"
                  onClick={() => setActionFeedback(null)}
                  className="ml-2 text-red-300 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Message Composer Bar */}
            <footer className="relative z-10 flex items-end gap-2 bg-[#202c33] px-3 py-2.5 sm:px-4">
              <button
                type="button"
                onClick={() => setShowEmoji((v) => !v)}
                title="Emoji"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#8696a0] transition hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <Smile className="h-5 w-5" />
              </button>

              <textarea
                ref={composerRef}
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                placeholder="Ketik pesan"
                className="max-h-28 min-h-[42px] flex-1 resize-none rounded-lg bg-[#2a3942] px-4 py-2.5 text-[14.5px] text-[#e9edef] placeholder-[#8696a0] outline-none"
              />

              <button
                type="button"
                onClick={() => void handleSendMessage()}
                disabled={!draft.trim() || sending}
                title="Kirim pesan"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-[#111b21] transition hover:bg-[#06cf9c] disabled:bg-[#2a3942] disabled:text-[#8696a0] cursor-pointer"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4 translate-x-[-1px]" />
                )}
              </button>
            </footer>
          </>
        )}
      </main>

      {/* Session / QR Modal */}
      {showPairModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-[#2a3942] bg-[#202c33] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#e9edef]">
                Status Sesi OpenWA
              </h3>
              <button
                type="button"
                onClick={() => setShowPairModal(false)}
                className="text-[#8696a0] hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-2 text-xs text-[#aebac1]">
              <div className="flex justify-between">
                <span>Konfigurasi Env:</span>
                <span className={configured ? "text-[#00a884]" : "text-red-400"}>
                  {configured ? "Aktif" : "Belum diisi"}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Server OpenWA:</span>
                <span className={reachable ? "text-[#00a884]" : "text-red-400"}>
                  {reachable ? "Online" : "Offline"}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Sesi:</span>
                <span className="text-white">{activeSession?.name ?? "-"}</span>
              </div>
              <div className="flex justify-between">
                <span>Status WhatsApp:</span>
                <span className={sessionReady ? "text-[#00a884]" : "text-amber-400"}>
                  {activeSession?.status ?? "none"}
                </span>
              </div>
            </div>

            {activeSession && (
              <div className="mt-5 flex flex-col gap-2">
                {!sessionReady && (
                  <button
                    type="button"
                    disabled={sessionBusy}
                    onClick={() => void handleSessionAction("start")}
                    className="w-full rounded-lg bg-[#00a884] py-2 text-xs font-semibold text-[#111b21] hover:bg-[#06cf9c] cursor-pointer"
                  >
                    Mulai / Tautkan Ulang Sesi
                  </button>
                )}
                <button
                  type="button"
                  disabled={sessionBusy}
                  onClick={() => {
                    void handleSessionAction("logout");
                    setShowPairModal(false);
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/20 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Putuskan Perangkat (Logout WA)
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
