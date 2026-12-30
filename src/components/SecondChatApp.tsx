"use client";

import {
  ArrowLeft,
  Camera,
  CheckCheck,
  Download,
  FileText,
  Film,
  ImageIcon,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MessageCircle,
  MessageSquarePlus,
  Paperclip,
  Search,
  Send,
  ShieldCheck,
  Smile,
  UserPlus,
  X,
} from "lucide-react";
import { SecondChatCameraModal } from "@/components/SecondChatCameraModal";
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

interface PublicUser {
  username: string;
  displayName: string;
  bio: string;
  avatarColor: string;
  initials: string;
  createdAt: number;
}

type MediaCategory = "image" | "video" | "file";

interface ChatMessage {
  id: string;
  from: string;
  to: string;
  text: string;
  timestamp: number;
  read: boolean;
  encrypted?: boolean;
  mediaId?: string;
  mediaType?: MediaCategory;
  mediaMime?: string;
  mediaName?: string;
  mediaSize?: number;
}

interface ThreadSummary {
  peer: PublicUser;
  lastMessage: string;
  lastMediaType?: MediaCategory;
  lastFromMe: boolean;
  lastRead: boolean;
  lastTimestamp: number;
  unreadCount: number;
}

interface SecondChatAppProps {
  embedded?: boolean;
}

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

function PinDotsInput({
  value,
  onChange,
  disabled,
  error,
  autoFocus = true,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  error?: boolean;
  autoFocus?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) {
      const t = setTimeout(() => inputRef.current?.focus(), 80);
      return () => clearTimeout(t);
    }
  }, [autoFocus]);

  return (
    <div
      onClick={() => inputRef.current?.focus()}
      className="relative flex justify-center gap-2 sm:gap-2.5 cursor-text"
    >
      <input
        ref={inputRef}
        type="password"
        inputMode="numeric"
        maxLength={6}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
        aria-label="Masukkan 6 digit PIN"
        className="sr-only"
      />
      {Array.from({ length: 6 }).map((_, idx) => {
        const filled = idx < value.length;
        const active = idx === value.length && !disabled;
        return (
          <div
            key={idx}
            className={[
              "flex h-12 w-10 sm:h-14 sm:w-12 items-center justify-center rounded-xl border transition-all",
              error
                ? "border-red-400/70 bg-red-500/15"
                : active
                ? "border-[#00a884] bg-[#2a3942] shadow-[0_0_0_2px_rgba(0,168,132,0.2)]"
                : "border-[#2a3942] bg-[#182229]",
            ].join(" ")}
          >
            {filled && (
              <span className="h-3 w-3 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]" />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function SecondChatApp({ embedded = true }: SecondChatAppProps) {
  const [initializing, setInitializing] = useState(true);
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);
  const [directory, setDirectory] = useState<PublicUser[]>([]);

  // Login screen state
  const [loginSearch, setLoginSearch] = useState("");
  const [selectedLoginUser, setSelectedLoginUser] = useState<PublicUser | null>(
    null
  );
  const [loginPin, setLoginPin] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Add User Modal (Admin PIN -> New User Form)
  const [showAddUser, setShowAddUser] = useState(false);
  const [addStep, setAddStep] = useState<"admin-pin" | "form">("admin-pin");
  const [adminPin, setAdminPin] = useState("");
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [addSuccess, setAddSuccess] = useState<string | null>(null);
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newBio, setNewBio] = useState("");
  const [newUserPin, setNewUserPin] = useState("");

  // Authenticated Chat State
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(false);
  const [activePeer, setActivePeer] = useState<PublicUser | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sidebarSearch, setSidebarSearch] = useState("");
  const [showNewChatPicker, setShowNewChatPicker] = useState(false);

  const [draft, setDraft] = useState("");
  const [showEmoji, setShowEmoji] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  // Media attachment state
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [pendingMediaType, setPendingMediaType] = useState<MediaCategory | null>(
    null
  );
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [showCamera, setShowCamera] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const prevMsgCountRef = useRef(0);
  const reqSeqRef = useRef(0);
  const recentSentRef = useRef<Map<string, { message: ChatMessage; sentAt: number }>>(
    new Map()
  );

  const fetchUsers = useCallback(async () => {
    try {
      const res = await fetch("/api/secondchat/users", { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/";
        return;
      }
      const data = await res.json();
      if (data.ok && Array.isArray(data.users)) {
        setDirectory(data.users);
      }
    } catch {
      // ignore
    }
  }, []);

  // Bootstrap session + user directory
  useEffect(() => {
    const boot = async () => {
      try {
        const [authRes] = await Promise.all([
          fetch("/api/secondchat/auth", { cache: "no-store" }),
          fetchUsers(),
        ]);
        if (authRes.status === 401) {
          window.location.href = "/";
          return;
        }
        const authData = await authRes.json();
        if (authData.ok && authData.user) {
          setCurrentUser(authData.user);
        }
      } finally {
        setInitializing(false);
      }
    };
    void boot();
  }, [fetchUsers]);

  // Clean up object URLs
  useEffect(() => {
    return () => {
      if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    };
  }, [pendingPreviewUrl]);

  const fetchChatState = useCallback(
    async (
      peerUsername: string | null,
      markRead: boolean,
      showSpinner = false,
      showThreadSpinner = false
    ) => {
      const requestId = ++reqSeqRef.current;
      if (showSpinner && peerUsername) setLoadingMessages(true);
      if (showThreadSpinner) setLoadingThreads(true);
      try {
        const url = peerUsername
          ? `/api/secondchat/messages?peer=${encodeURIComponent(peerUsername)}&markRead=${markRead ? "1" : "0"}`
          : "/api/secondchat/messages";
        const res = await fetch(url, { cache: "no-store" });
        if (res.status === 401) {
          setCurrentUser(null);
          return;
        }
        if (!res.ok) return;
        const data = await res.json();

        // Ignore stale poll responses that started before a newer request or send
        if (requestId !== reqSeqRef.current) return;

        if (data.ok) {
          setThreads(Array.isArray(data.threads) ? data.threads : []);
          if (peerUsername) {
            const incoming: ChatMessage[] = Array.isArray(data.messages)
              ? data.messages
              : [];
            const now = Date.now();
            const mergedMap = new Map<string, ChatMessage>();
            for (const m of incoming) {
              mergedMap.set(m.id, m);
              // Confirmed on server, no longer need local guard
              recentSentRef.current.delete(m.id);
            }
            // Keep recently sent messages for up to 15s even if server CDN lags
            for (const [id, entry] of recentSentRef.current.entries()) {
              if (now - entry.sentAt > 15_000) {
                recentSentRef.current.delete(id);
                continue;
              }
              if (entry.message.to === peerUsername && !mergedMap.has(id)) {
                mergedMap.set(id, entry.message);
              }
            }
            const mergedList = Array.from(mergedMap.values()).sort(
              (a, b) => a.timestamp - b.timestamp
            );
            setMessages(mergedList);
            if (data.peer) setActivePeer(data.peer);
          }
        }
      } finally {
        if (showSpinner && peerUsername) setLoadingMessages(false);
        if (showThreadSpinner) setLoadingThreads(false);
      }
    },
    []
  );

  // Poll threads & active conversation when logged in
  useEffect(() => {
    if (!currentUser) return;
    void fetchChatState(
      activePeer?.username ?? null,
      Boolean(activePeer),
      Boolean(activePeer),
      threads.length === 0
    );
    const timer = setInterval(() => {
      void fetchChatState(activePeer?.username ?? null, Boolean(activePeer), false, false);
    }, 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePeer?.username, currentUser?.username, fetchChatState]);

  useEffect(() => {
    if (messages.length !== prevMsgCountRef.current) {
      prevMsgCountRef.current = messages.length;
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length]);

  const submitUserPin = useCallback(
    async (candidatePin: string) => {
      if (!selectedLoginUser || loginBusy || candidatePin.length !== 6) return;
      setLoginBusy(true);
      setLoginError(null);
      try {
        const res = await fetch("/api/secondchat/auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: selectedLoginUser.username,
            pin: candidatePin,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setLoginError(data.error ?? "PIN salah.");
          setTimeout(() => setLoginPin(""), 350);
          return;
        }
        setLoadingThreads(true);
        setCurrentUser(data.user);
        setSelectedLoginUser(null);
        setLoginPin("");
        setActivePeer(null);
        setMessages([]);
        setShowNewChatPicker(false);
        await Promise.all([
          fetchUsers(),
          fetchChatState(null, false, false, true),
        ]);
      } catch {
        setLoginError("Koneksi terputus. Coba lagi.");
      } finally {
        setLoginBusy(false);
      }
    },
    [fetchChatState, fetchUsers, loginBusy, selectedLoginUser]
  );

  const handleLoginPinChange = (next: string) => {
    setLoginPin(next);
    if (loginError) setLoginError(null);
    if (next.length === 6) {
      void submitUserPin(next);
    }
  };

  const verifyAdminPin = useCallback(
    async (candidateAdminPin: string) => {
      if (addBusy || candidateAdminPin.length !== 6) return;
      setAddBusy(true);
      setAddError(null);
      try {
        const res = await fetch("/api/secondchat/users", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "verify-admin",
            adminPin: candidateAdminPin,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setAddError(data.error ?? "PIN Admin Brigade State salah.");
          setTimeout(() => setAdminPin(""), 350);
          return;
        }
        setAdminToken(data.adminToken);
        setAdminPin("");
        setAddStep("form");
      } catch {
        setAddError("Gagal memverifikasi PIN admin.");
      } finally {
        setAddBusy(false);
      }
    },
    [addBusy]
  );

  const handleAdminPinChange = (next: string) => {
    setAdminPin(next);
    if (addError) setAddError(null);
    if (next.length === 6) {
      void verifyAdminPin(next);
    }
  };

  const handleCreateUserSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken || addBusy) return;
    if (!/^\d{6}$/.test(newUserPin)) {
      setAddError("PIN user wajib tepat 6 digit angka.");
      return;
    }
    setAddBusy(true);
    setAddError(null);
    try {
      const res = await fetch("/api/secondchat/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          adminToken,
          displayName: newDisplayName,
          username: newUsername,
          bio: newBio,
          pin: newUserPin,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setAddError(data.error ?? "Gagal menambahkan user.");
        return;
      }
      setAddSuccess(`Akun @${data.user.username} berhasil ditambahkan!`);
      setNewDisplayName("");
      setNewUsername("");
      setNewBio("");
      setNewUserPin("");
      setAdminToken(null);
      await fetchUsers();
      setTimeout(() => {
        setShowAddUser(false);
        setAddStep("admin-pin");
        setAddSuccess(null);
      }, 1200);
    } catch {
      setAddError("Terjadi kesalahan saat menyimpan user baru.");
    } finally {
      setAddBusy(false);
    }
  };

  const closeAddUserModal = () => {
    setShowAddUser(false);
    setAddStep("admin-pin");
    setAdminPin("");
    setAdminToken(null);
    setAddError(null);
    setAddSuccess(null);
    setNewDisplayName("");
    setNewUsername("");
    setNewBio("");
    setNewUserPin("");
  };

  const handleLogoutSecondChat = async () => {
    try {
      await fetch("/api/secondchat/auth", { method: "DELETE" });
    } finally {
      setCurrentUser(null);
      setActivePeer(null);
      setMessages([]);
      setThreads([]);
      setSidebarSearch("");
      setShowNewChatPicker(false);
      clearPendingFile();
      void fetchUsers();
    }
  };

  const clearPendingFile = () => {
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    setPendingFile(null);
    setPendingPreviewUrl(null);
    setPendingMediaType(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorToast("Ukuran maksimal file 4 MB.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    let category: MediaCategory = "file";
    if (file.type.startsWith("image/")) category = "image";
    else if (file.type.startsWith("video/")) category = "video";

    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    setErrorToast(null);
    setPendingFile(file);
    setPendingMediaType(category);
    setPendingPreviewUrl(
      category === "image" || category === "video"
        ? URL.createObjectURL(file)
        : null
    );
    composerRef.current?.focus();
  };

  const handleSend = async () => {
    if (!currentUser || !activePeer || sending) return;
    const text = draft.trim();
    if (!text && !pendingFile) return;

    setSending(true);
    setErrorToast(null);
    setShowEmoji(false);

    try {
      let confirmed: ChatMessage;

      if (pendingFile) {
        // Atomic single request: encrypts & uploads media AND creates message together
        const formData = new FormData();
        formData.append("to", activePeer.username);
        formData.append("text", text);
        formData.append("file", pendingFile);

        const uploadRes = await fetch("/api/secondchat/upload", {
          method: "POST",
          body: formData,
        });
        const uploadData = await uploadRes.json();
        if (!uploadRes.ok || !uploadData.ok || !uploadData.message) {
          setErrorToast(
            uploadData.error ?? "Gagal mengenkripsi & mengirim media."
          );
          setSending(false);
          return;
        }
        confirmed = uploadData.message;
      } else {
        const sendRes = await fetch("/api/secondchat/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: activePeer.username,
            text,
          }),
        });
        const sendData = await sendRes.json();
        if (!sendRes.ok || !sendData.ok || !sendData.message) {
          setErrorToast(sendData.error ?? "Gagal mengirim pesan terenkripsi.");
          setSending(false);
          return;
        }
        confirmed = sendData.message;
      }

      setDraft("");
      clearPendingFile();

      // Invalidate any in-flight poll that started before this send finished
      reqSeqRef.current += 1;
      recentSentRef.current.set(confirmed.id, {
        message: confirmed,
        sentAt: Date.now(),
      });

      setMessages((prev) => {
        if (prev.some((m) => m.id === confirmed.id)) return prev;
        return [...prev, confirmed].sort((a, b) => a.timestamp - b.timestamp);
      });
      // Immediately update sidebar thread preview for instant feel
      setThreads((prev) => {
        const summary: ThreadSummary = {
          peer: activePeer,
          lastMessage: confirmed.text,
          lastMediaType: confirmed.mediaType,
          lastFromMe: true,
          lastRead: confirmed.read,
          lastTimestamp: confirmed.timestamp,
          unreadCount: 0,
        };
        const rest = prev.filter((t) => t.peer.username !== activePeer.username);
        return [summary, ...rest].sort(
          (a, b) => b.lastTimestamp - a.lastTimestamp
        );
      });
      composerRef.current?.focus();
    } catch {
      setErrorToast("Koneksi terputus saat mengirim pesan.");
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const filteredLoginUsers = useMemo(() => {
    const q = loginSearch.trim().toLowerCase();
    return directory.filter((u) => {
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q)
      );
    });
  }, [directory, loginSearch]);

  const otherUsers = useMemo(() => {
    if (!currentUser) return [];
    const q = sidebarSearch.trim().toLowerCase();
    return directory.filter((u) => {
      if (u.username === currentUser.username) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q)
      );
    });
  }, [currentUser, directory, sidebarSearch]);

  const filteredThreads = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.peer.displayName.toLowerCase().includes(q) ||
        t.peer.username.toLowerCase().includes(q) ||
        t.lastMessage.toLowerCase().includes(q)
    );
  }, [sidebarSearch, threads]);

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

  if (initializing) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#0b141a] text-[#8696a0]">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#00a884]" />
        <span className="text-sm">Memuat SecondChat...</span>
      </div>
    );
  }

  /* ========================== LOGIN SCREEN (MULTI-USER + SEARCH + PIN + ADD USER) ========================== */
  if (!currentUser) {
    return (
      <div
        className={[
          "relative flex w-full items-center justify-center overflow-y-auto bg-[#0b141a] text-[#e9edef] font-sans p-3.5 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))]",
          embedded ? "h-full" : "h-[100dvh]",
        ].join(" ")}
      >
        {/* Subtle dark dot pattern */}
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

        <div className="relative z-10 flex w-full max-w-md max-h-[96%] flex-col rounded-2xl border border-[#2a3942] bg-[#111b21]/95 p-5 sm:p-7 shadow-2xl overflow-y-auto">
          {/* Header */}
          <div className="flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#00a884] to-[#005c4b] text-white shadow-lg">
                <MessageCircle className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold tracking-tight text-white">
                  SecondChat
                </h2>
                <p className="flex items-center gap-1 text-[11px] text-[#00a884]">
                  <Lock className="h-3 w-3" />
                  <span>Terenkripsi AES-256-GCM</span>
                </p>
              </div>
            </div>

            {!selectedLoginUser && (
              <button
                type="button"
                onClick={() => {
                  setShowAddUser(true);
                  setAddStep("admin-pin");
                  setAddError(null);
                  setAddSuccess(null);
                }}
                title="Tambah User Baru (Kunci Admin Brigade State)"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#00a884]/40 bg-[#00a884]/10 px-3 py-2 text-xs font-semibold text-[#00a884] transition hover:bg-[#00a884]/20 cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Add User</span>
              </button>
            )}
          </div>

          {/* VIEW A: Search & Pick User */}
          {!selectedLoginUser ? (
            <div className="mt-5 flex min-h-0 flex-1 flex-col">
              <div className="flex items-center gap-2.5 rounded-xl border border-[#2a3942] bg-[#202c33] px-3.5 py-2.5 focus-within:border-[#00a884] shrink-0">
                <Search className="h-4 w-4 text-[#8696a0]" />
                <input
                  type="text"
                  autoComplete="off"
                  value={loginSearch}
                  onChange={(e) => setLoginSearch(e.target.value)}
                  placeholder="Cari nama atau @username..."
                  className="w-full bg-transparent text-sm text-white placeholder-[#8696a0] outline-none"
                />
                {loginSearch && (
                  <button
                    type="button"
                    onClick={() => setLoginSearch("")}
                    className="text-[#8696a0] hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="mt-3 text-[11px] uppercase tracking-wider text-[#8696a0] shrink-0">
                Pilih Akun ({filteredLoginUsers.length})
              </div>

              <div className="mt-2 flex-1 space-y-2 overflow-y-auto pr-1 min-h-[180px] max-h-[320px]">
                {filteredLoginUsers.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#2a3942] py-10 text-center text-xs text-[#8696a0]">
                    User tidak ditemukan.
                  </div>
                ) : (
                  filteredLoginUsers.map((user) => (
                    <button
                      key={user.username}
                      type="button"
                      onClick={() => {
                        setSelectedLoginUser(user);
                        setLoginPin("");
                        setLoginError(null);
                      }}
                      className="flex w-full items-center gap-3 rounded-xl border border-[#2a3942] bg-[#202c33]/80 px-3.5 py-3 text-left transition hover:border-[#00a884]/70 hover:bg-[#2a3942] cursor-pointer"
                    >
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                        style={{ backgroundColor: user.avatarColor }}
                      >
                        {user.initials}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-white">
                          {user.displayName}
                        </div>
                        <div className="truncate text-xs text-[#8696a0]">
                          @{user.username}
                        </div>
                      </div>
                      <KeyRound className="h-4 w-4 text-[#8696a0]" />
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : (
            /* VIEW B: Enter 6-Digit User PIN */
            <div className="mt-6 flex flex-col items-center text-center">
              <button
                type="button"
                onClick={() => {
                  setSelectedLoginUser(null);
                  setLoginPin("");
                  setLoginError(null);
                }}
                className="self-start mb-3 inline-flex items-center gap-1.5 text-xs text-[#8696a0] hover:text-white cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Pilih user lain</span>
              </button>

              <span
                className="flex h-16 w-16 items-center justify-center rounded-full text-xl font-bold text-white shadow-lg"
                style={{ backgroundColor: selectedLoginUser.avatarColor }}
              >
                {selectedLoginUser.initials}
              </span>
              <h3 className="mt-3 text-lg font-semibold text-white">
                {selectedLoginUser.displayName}
              </h3>
              <p className="text-xs text-[#8696a0]">
                @{selectedLoginUser.username} · Masukkan 6 digit PIN Anda
              </p>

              <div className="mt-6 w-full">
                <PinDotsInput
                  value={loginPin}
                  onChange={handleLoginPinChange}
                  disabled={loginBusy}
                  error={Boolean(loginError)}
                />
              </div>

              <div className="mt-4 min-h-[20px]">
                {loginBusy ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#00a884]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Memverifikasi PIN...
                  </span>
                ) : loginError ? (
                  <p className="text-xs text-red-400">{loginError}</p>
                ) : null}
              </div>
            </div>
          )}
        </div>

        {/* ADD USER MODAL (Admin PIN -> Form) */}
        {showAddUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-[#2a3942] bg-[#111b21] p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-white">
                  <ShieldCheck className="h-5 w-5 text-[#00a884]" />
                  <h3 className="text-base font-semibold">
                    {addStep === "admin-pin"
                      ? "Verifikasi Kunci Admin"
                      : "Tambah User Baru"}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={closeAddUserModal}
                  className="text-[#8696a0] hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {addStep === "admin-pin" ? (
                <div className="mt-5 text-center">
                  <p className="text-xs leading-relaxed text-[#aebac1]">
                    Masukkan <strong className="text-white">PIN Brigade State</strong>{" "}
                    sebagai kunci admin untuk menambah user baru di SecondChat.
                  </p>
                  <div className="mt-5">
                    <PinDotsInput
                      value={adminPin}
                      onChange={handleAdminPinChange}
                      disabled={addBusy}
                      error={Boolean(addError)}
                    />
                  </div>
                  <div className="mt-4 min-h-[20px]">
                    {addBusy ? (
                      <span className="inline-flex items-center gap-1.5 text-xs text-[#00a884]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Memverifikasi admin...
                      </span>
                    ) : addError ? (
                      <p className="text-xs text-red-400">{addError}</p>
                    ) : null}
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreateUserSubmit} className="mt-4 space-y-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-[#aebac1]">
                      Nama Tampilan
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Contoh: Bima"
                      value={newDisplayName}
                      onChange={(e) => setNewDisplayName(e.target.value)}
                      className="w-full rounded-lg border border-[#2a3942] bg-[#202c33] px-3 py-2 text-sm text-white placeholder-[#8696a0] outline-none focus:border-[#00a884]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[#aebac1]">
                      Username (huruf kecil, tanpa spasi)
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Contoh: bima"
                      value={newUsername}
                      onChange={(e) =>
                        setNewUsername(
                          e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, "")
                        )
                      }
                      className="w-full rounded-lg border border-[#2a3942] bg-[#202c33] px-3 py-2 text-sm text-white placeholder-[#8696a0] outline-none focus:border-[#00a884]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[#aebac1]">
                      PIN User (6 digit angka)
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      required
                      maxLength={6}
                      placeholder="••••••"
                      value={newUserPin}
                      onChange={(e) =>
                        setNewUserPin(e.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                      className="w-full rounded-lg border border-[#2a3942] bg-[#202c33] px-3 py-2 text-sm tracking-[0.35em] text-white placeholder-[#8696a0] outline-none focus:border-[#00a884]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[#aebac1]">
                      Bio (opsional)
                    </label>
                    <input
                      type="text"
                      placeholder="Brigade State"
                      value={newBio}
                      onChange={(e) => setNewBio(e.target.value)}
                      className="w-full rounded-lg border border-[#2a3942] bg-[#202c33] px-3 py-2 text-sm text-white placeholder-[#8696a0] outline-none focus:border-[#00a884]"
                    />
                  </div>

                  {addError && (
                    <p className="text-xs text-red-400">{addError}</p>
                  )}
                  {addSuccess && (
                    <p className="text-xs text-[#00a884]">{addSuccess}</p>
                  )}

                  <button
                    type="submit"
                    disabled={addBusy}
                    className="w-full rounded-xl bg-[#00a884] py-2.5 text-sm font-semibold text-[#111b21] transition hover:bg-[#06cf9c] disabled:opacity-50 cursor-pointer"
                  >
                    {addBusy ? "Menyimpan..." : "Simpan User Baru"}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  /* ========================== MAIN WHATSAPP-STYLE SECONDCHAT ========================== */
  return (
    <div
      className={[
        "relative flex w-full min-h-0 overflow-hidden bg-[#111b21] text-[#e9edef] font-sans",
        embedded ? "h-full" : "h-[100dvh]",
      ].join(" ")}
    >
      {/* LEFT SIDEBAR: Chat History + New Chat Picker */}
      <aside
        className={[
          "flex h-full min-h-0 w-full flex-col border-r border-[#2a3942] bg-[#111b21] md:w-[290px] lg:w-[350px] shrink-0 overflow-hidden",
          activePeer ? "hidden md:flex" : "flex",
        ].join(" ")}
      >
        <header className="flex h-[58px] items-center justify-between bg-[#202c33] px-3.5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
              style={{ backgroundColor: currentUser.avatarColor }}
            >
              {currentUser.initials}
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white">
                {currentUser.displayName}
              </div>
              <div className="truncate text-[11px] text-[#00a884]">
                @{currentUser.username}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowNewChatPicker((v) => !v)}
              title="Mulai Chat Baru"
              className={[
                "flex h-9 w-9 items-center justify-center rounded-full transition cursor-pointer",
                showNewChatPicker
                  ? "bg-[#00a884] text-[#111b21]"
                  : "text-[#aebac1] hover:bg-white/10 hover:text-white",
              ].join(" ")}
            >
              <MessageSquarePlus className="h-[19px] w-[19px]" />
            </button>
            <button
              type="button"
              onClick={() => void handleLogoutSecondChat()}
              title="Keluar / Ganti Akun"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#aebac1] transition hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <LogOut className="h-[17px] w-[17px]" />
            </button>
          </div>
        </header>

        {/* Search Bar */}
        <div className="px-3 py-2.5 border-b border-[#202c33]">
          <div className="flex items-center gap-2.5 rounded-lg bg-[#202c33] px-3 py-1.5">
            <Search className="h-4 w-4 text-[#8696a0]" />
            <input
              type="text"
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
              placeholder={
                showNewChatPicker
                  ? "Cari teman untuk mulai chat..."
                  : "Cari obrolan atau user"
              }
              className="w-full bg-transparent text-sm text-[#e9edef] placeholder-[#8696a0] outline-none"
            />
            {sidebarSearch && (
              <button
                type="button"
                onClick={() => setSidebarSearch("")}
                className="text-[#8696a0] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* List: either New Chat Picker OR Chat History */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {showNewChatPicker || sidebarSearch.trim().length > 0 ? (
            <div>
              <div className="flex items-center justify-between px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#00a884]">
                <span>Pilih User untuk Chat</span>
                {showNewChatPicker && (
                  <button
                    type="button"
                    onClick={() => setShowNewChatPicker(false)}
                    className="text-[#8696a0] hover:text-white cursor-pointer"
                  >
                    Tutup
                  </button>
                )}
              </div>
              {otherUsers.length === 0 ? (
                <div className="px-6 py-10 text-center text-xs text-[#8696a0]">
                  Tidak ada user lain ditemukan.
                </div>
              ) : (
                otherUsers.map((user) => (
                  <button
                    key={user.username}
                    type="button"
                    onClick={() => {
                      setActivePeer(user);
                      setMessages([]);
                      setShowNewChatPicker(false);
                      setSidebarSearch("");
                      void fetchChatState(user.username, true, true);
                    }}
                    className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition border-b border-[#202c33]/60 hover:bg-[#202c33] cursor-pointer"
                  >
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                      style={{ backgroundColor: user.avatarColor }}
                    >
                      {user.initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-medium text-[#e9edef]">
                        {user.displayName}
                      </div>
                      <div className="truncate text-xs text-[#8696a0]">
                        @{user.username} · {user.bio}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          ) : loadingThreads ? (
            <div className="flex h-full items-center justify-center px-6 text-center text-xs text-[#8696a0]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#00a884]" />
              <span>Memuat riwayat chat...</span>
            </div>
          ) : filteredThreads.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#202c33] text-[#00a884]">
                <MessageSquarePlus className="h-6 w-6" />
              </div>
              <p className="mt-3 text-sm font-medium text-[#e9edef]">
                Belum ada riwayat chat
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#8696a0]">
                Pilih teman yang ingin Anda hubungi untuk memulai percakapan
                terenkripsi.
              </p>
              <button
                type="button"
                onClick={() => setShowNewChatPicker(true)}
                className="mt-4 rounded-full bg-[#00a884] px-4 py-2 text-xs font-semibold text-[#111b21] transition hover:bg-[#06cf9c] cursor-pointer"
              >
                Pilih User
              </button>
            </div>
          ) : (
            filteredThreads.map((t) => {
              const isSelected = activePeer?.username === t.peer.username;
              const preview =
                t.lastMediaType === "image"
                  ? `Foto${t.lastMessage ? `: ${t.lastMessage}` : ""}`
                  : t.lastMediaType === "video"
                  ? `Video${t.lastMessage ? `: ${t.lastMessage}` : ""}`
                  : t.lastMediaType === "file"
                  ? `File${t.lastMessage ? `: ${t.lastMessage}` : ""}`
                  : t.lastMessage;

              return (
                <button
                  key={t.peer.username}
                  type="button"
                  onClick={() => {
                    setActivePeer(t.peer);
                    void fetchChatState(t.peer.username, true, true);
                  }}
                  className={[
                    "flex w-full items-center gap-3 px-3.5 py-3 text-left transition border-b border-[#202c33]/70 cursor-pointer",
                    isSelected ? "bg-[#2a3942]" : "hover:bg-[#202c33]/80",
                  ].join(" ")}
                >
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                    style={{ backgroundColor: t.peer.avatarColor }}
                  >
                    {t.peer.initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[15px] font-medium text-[#e9edef]">
                        {t.peer.displayName}
                      </span>
                      <span
                        className={[
                          "shrink-0 text-[11px]",
                          t.unreadCount > 0 ? "text-[#00a884]" : "text-[#8696a0]",
                        ].join(" ")}
                      >
                        {formatTimeWib(t.lastTimestamp)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1 truncate text-[13px] text-[#8696a0]">
                        {t.lastFromMe && (
                          <CheckCheck
                            className={[
                              "h-3.5 w-3.5 shrink-0",
                              t.lastRead ? "text-[#53bdeb]" : "text-[#8696a0]",
                            ].join(" ")}
                          />
                        )}
                        {t.lastMediaType === "image" && (
                          <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                        )}
                        {t.lastMediaType === "video" && (
                          <Film className="h-3.5 w-3.5 shrink-0" />
                        )}
                        {t.lastMediaType === "file" && (
                          <FileText className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="truncate">{preview}</span>
                      </p>
                      {t.unreadCount > 0 && (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#00a884] px-1.5 text-[11px] font-semibold text-[#111b21]">
                          {t.unreadCount}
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

      {/* RIGHT PANEL: Empty Welcome State OR Active Chat */}
      <main
        className={[
          "relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0b141a]",
          activePeer ? "flex" : "hidden md:flex",
        ].join(" ")}
      >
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

        {!activePeer ? (
          <div className="relative z-10 flex h-full flex-col items-center justify-center p-8 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#00a884]/10 text-[#00a884]">
              <Lock className="h-9 w-9" />
            </div>
            <h2 className="mt-6 text-2xl font-light text-[#e9edef]">
              SecondChat
            </h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-[#8696a0]">
              Pilih riwayat percakapan di sebelah kiri atau klik tombol{" "}
              <strong className="text-[#e9edef]">Chat Baru</strong> untuk memilih
              user yang ingin Anda hubungi.
            </p>
            <button
              type="button"
              onClick={() => setShowNewChatPicker(true)}
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#00a884] px-5 py-2.5 text-xs font-semibold text-[#111b21] transition hover:bg-[#06cf9c] cursor-pointer"
            >
              <MessageSquarePlus className="h-4 w-4" />
              <span>Mulai Chat Baru</span>
            </button>
            <div className="mt-8 inline-flex items-center gap-1.5 text-[11px] text-[#8696a0]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#00a884]" />
              <span>
                Semua pesan, foto, video, dan file dienkripsi dengan AES-256-GCM
              </span>
            </div>
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <header className="relative z-10 flex h-[54px] sm:h-[58px] shrink-0 items-center justify-between bg-[#202c33] px-3 sm:px-4 border-l border-[#2a3942]/50">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setActivePeer(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[#aebac1] hover:bg-white/10 md:hidden cursor-pointer"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                  style={{ backgroundColor: activePeer.avatarColor }}
                >
                  {activePeer.initials}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-medium text-[#e9edef]">
                    {activePeer.displayName}
                  </div>
                  <div className="truncate text-[11px] text-[#00a884]">
                    @{activePeer.username} · {activePeer.bio}
                  </div>
                </div>
              </div>

              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[#0a332c] px-2.5 py-1 text-[10px] font-semibold tracking-wider text-[#00a884] uppercase">
                <Lock className="h-3 w-3" />
                <span>AES-256-GCM</span>
              </div>
            </header>

            {/* Messages Area */}
            <div className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-3 sm:px-8 md:px-12 space-y-1.5">
              {/* Encryption Notice Banner */}
              <div className="flex justify-center pb-2">
                <div className="inline-flex max-w-md items-center gap-2 rounded-lg bg-[#182229] px-3.5 py-2 text-center text-[11px] text-[#ffd279] shadow">
                  <Lock className="h-3 w-3 shrink-0" />
                  <span>
                    Pesan, foto, video, dan file di obrolan ini dienkripsi
                    dengan AES-256-GCM.
                  </span>
                </div>
              </div>

              {loadingMessages && messages.length === 0 ? (
                <div className="flex h-48 items-center justify-center text-xs text-[#8696a0]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Mendekripsi percakapan...
                </div>
              ) : messagesWithDividers.length === 0 ? (
                <div className="flex h-40 items-center justify-center text-xs text-[#8696a0]">
                  Belum ada pesan dengan {activePeer.displayName}. Mulai
                  percakapan di bawah!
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
                  const isMe = msg.from === currentUser.username;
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
                        {mediaUrl && msg.mediaType === "image" && (
                          <button
                            type="button"
                            onClick={() => setLightboxUrl(mediaUrl)}
                            className="mb-1.5 block overflow-hidden rounded-lg bg-black/25 cursor-zoom-in"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={mediaUrl}
                              alt={msg.mediaName || "Gambar terenkripsi"}
                              className="max-h-[300px] w-full object-cover transition hover:scale-[1.01]"
                            />
                          </button>
                        )}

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

                        {mediaUrl && msg.mediaType === "file" && (
                          <a
                            href={mediaUrl}
                            download={msg.mediaName || "file"}
                            className="mb-1.5 flex items-center gap-3 rounded-lg bg-black/20 px-3 py-2.5 transition hover:bg-black/35"
                          >
                            <FileText className="h-7 w-7 shrink-0 text-[#00a884]" />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-medium text-white">
                                {msg.mediaName || "Dokumen"}
                              </div>
                              <div className="text-[10px] text-white/60">
                                {formatBytes(msg.mediaSize)} · Terenkripsi
                              </div>
                            </div>
                            <Download className="h-4 w-4 shrink-0 text-white/70" />
                          </a>
                        )}

                        <div className="flex flex-wrap items-end justify-between gap-x-3">
                          {msg.text ? (
                            <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{msg.text}</span>
                          ) : (
                            <span className="text-[11px] text-white/55">
                              {msg.mediaType !== "file" ? msg.mediaName ?? "" : ""}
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
            {pendingFile && (
              <div className="relative z-20 mx-3 mb-2 flex items-center gap-3 rounded-xl border border-[#2a3942] bg-[#182229] p-2.5 shadow-lg">
                <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-black/40">
                  {pendingMediaType === "image" && pendingPreviewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={pendingPreviewUrl}
                      alt="Preview"
                      className="h-full w-full object-cover"
                    />
                  ) : pendingMediaType === "video" && pendingPreviewUrl ? (
                    <video
                      src={pendingPreviewUrl}
                      className="h-full w-full object-cover"
                      muted
                    />
                  ) : (
                    <FileText className="h-6 w-6 text-[#00a884]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-white">
                    {pendingFile.name}
                  </div>
                  <div className="text-[11px] text-[#8696a0]">
                    {pendingMediaType === "image"
                      ? "Gambar"
                      : pendingMediaType === "video"
                      ? "Video"
                      : "File"}{" "}
                    · {formatBytes(pendingFile.size)} · Akan dienkripsi AES-256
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
            <footer className="relative z-10 flex w-full min-w-0 shrink-0 items-end gap-0.5 sm:gap-2 bg-[#202c33] px-1.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4 sm:py-2.5">
              <button
                type="button"
                onClick={() => setShowEmoji((v) => !v)}
                title="Emoji"
                className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full text-[#8696a0] transition hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <Smile className="h-5 w-5" />
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Kirim Gambar, Video, atau File (maks 4 MB)"
                className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full text-[#8696a0] transition hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <Paperclip className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setShowCamera(true)}
                title="Ambil Foto atau Rekam Video dari Kamera"
                className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full text-[#8696a0] transition hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <Camera className="h-5 w-5" />
              </button>

              <textarea
                ref={composerRef}
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  pendingFile ? "Keterangan..." : "Ketik pesan"
                }
                className="min-w-0 max-h-28 min-h-[38px] sm:min-h-[42px] flex-1 resize-none rounded-lg bg-[#2a3942] px-3 py-2 text-base sm:text-[14px] text-[#e9edef] placeholder-[#8696a0] outline-none"
              />

              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={(!draft.trim() && !pendingFile) || sending}
                title="Kirim"
                className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-[#111b21] transition hover:bg-[#06cf9c] disabled:bg-[#2a3942] disabled:text-[#8696a0] cursor-pointer"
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

      {/* Camera Capture Modal (Photo & Video) */}
      <SecondChatCameraModal
        open={showCamera}
        onClose={() => setShowCamera(false)}
        onCapture={(file, mediaType) => {
          if (file.size > MAX_UPLOAD_BYTES) {
            setErrorToast("Ukuran hasil rekaman melebihi batas 4 MB.");
            return;
          }
          if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
          setErrorToast(null);
          setPendingFile(file);
          setPendingMediaType(mediaType);
          setPendingPreviewUrl(URL.createObjectURL(file));
          setTimeout(() => composerRef.current?.focus(), 80);
        }}
      />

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
