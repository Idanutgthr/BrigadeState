"use client";

import {
  ArrowLeft,
  Ban,
  Bell,
  BellRing,
  Camera,
  Check,
  CheckCheck,
  CircleDashed,
  CornerUpLeft,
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
  Mic,
  Paperclip,
  Pencil,
  Phone,
  Search,
  Send,
  ShieldCheck,
  Smile,
  Trash2,
  UserPlus,
  Video,
  X,
} from "lucide-react";
import { SecondChatCameraModal } from "@/components/SecondChatCameraModal";
import {
  SecondChatCallOverlay,
  type ActiveCallSession,
} from "@/components/SecondChatCallOverlay";
import {
  isSecondChatPermissionsDone,
  SecondChatPermissionsGate,
} from "@/components/SecondChatPermissionsGate";
import { SecondChatProfileModal } from "@/components/SecondChatProfileModal";
import { SecondChatStatusView } from "@/components/SecondChatStatusView";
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
  avatarMediaId?: string;
  createdAt: number;
}

type MediaCategory = "image" | "video" | "audio" | "file";

interface ReplyPreview {
  id: string;
  from: string;
  text: string;
  mediaType?: MediaCategory;
}

interface ChatMessage {
  id: string;
  from: string;
  to: string;
  text: string;
  timestamp: number;
  read: boolean;
  encrypted?: boolean;
  edited?: boolean;
  deletedForEveryone?: boolean;
  replyTo?: ReplyPreview;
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

function formatRecordSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "audio/webm";
}

function UserAvatar({
  user,
  sizeClass = "h-10 w-10 text-sm",
}: {
  user?: PublicUser | null;
  sizeClass?: string;
}) {
  const src = user?.avatarMediaId
    ? `/api/secondchat/media/${user.avatarMediaId}`
    : null;
  return (
    <div
      className={[
        sizeClass,
        "flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold text-white",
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
  );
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
  const [permsReady, setPermsReady] = useState(true);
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

  // Long-press action menu, swipe-to-reply & edit message state
  const [actionTarget, setActionTarget] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [swipeState, setSwipeState] = useState<{
    id: string;
    dx: number;
  } | null>(null);
  const [mutatingMsg, setMutatingMsg] = useState(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStartRef = useRef<{ x: number; y: number; msgId: string } | null>(
    null
  );
  const swipeTriggeredRef = useRef(false);

  // Profile modal, sidebar tab (Chat / Status), and Voice Note recorder
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<"chats" | "status">("chats");
  const [notifEnabled, setNotifEnabled] = useState(false);
  const [notifBusy, setNotifBusy] = useState(false);
  const [notifNotice, setNotifNotice] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const prevUnreadTotalRef = useRef(0);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const voiceDiscardRef = useRef(false);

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

  // Bootstrap session + user directory + check pre-entry permissions
  useEffect(() => {
    setPermsReady(isSecondChatPermissionsDone());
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

  // Check existing Push / Notification subscription status on mount
  useEffect(() => {
    if (!currentUser || typeof window === "undefined") return;
    if (!("Notification" in window)) return;
    if (Notification.permission !== "granted") {
      setNotifEnabled(false);
      return;
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => setNotifEnabled(Boolean(sub)))
        .catch(() => setNotifEnabled(false));
    } else {
      setNotifEnabled(true);
    }
  }, [currentUser]);

  // Subtle background-tab notification fallback when new unread messages arrive
  useEffect(() => {
    const totalUnread = threads.reduce((sum, t) => sum + t.unreadCount, 0);
    if (
      currentUser &&
      totalUnread > prevUnreadTotalRef.current &&
      typeof window !== "undefined" &&
      document.hidden &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      const latest = threads[0];
      try {
        new Notification(latest?.peer.displayName ?? "SecondChat", {
          body: "Pesan baru masuk · Ketuk untuk membuka",
          icon: "/icons/icon-192.png",
        });
      } catch {
        // ignore if mobile requires ServiceWorker notification
      }
    }
    prevUnreadTotalRef.current = totalUnread;
  }, [currentUser, threads]);

  // Poll for incoming Voice / Video calls when logged in and idle
  useEffect(() => {
    if (!currentUser || activeCall) return;
    const checkIncoming = async () => {
      try {
        const res = await fetch("/api/secondchat/calls", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        const inc = data.incoming;
        if (!inc || !inc.id || !inc.caller) return;
        const callerUser =
          directory.find((u) => u.username === inc.caller) ?? {
            username: inc.caller,
            displayName: inc.caller,
            bio: "Brigade State",
            avatarColor: "#00a884",
            initials: String(inc.caller[0] ?? "?").toUpperCase(),
            createdAt: Date.now(),
          };
        setActiveCall({
          role: "callee",
          mode: inc.mode === "video" ? "video" : "audio",
          peer: callerUser,
          callId: inc.id,
          initialOffer: inc.offer ?? null,
        });
      } catch {
        // silent poll
      }
    };

    const timer = setInterval(() => void checkIncoming(), 3000);
    return () => clearInterval(timer);
  }, [activeCall, currentUser, directory]);

  const urlBase64ToUint8Array = (base64String: string) => {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding)
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  };

  const handleToggleNotifications = async () => {
    if (notifBusy || typeof window === "undefined") return;
    if (!("Notification" in window) || !("serviceWorker" in navigator)) {
      setNotifNotice("Browser ini belum mendukung notifikasi push.");
      setTimeout(() => setNotifNotice(null), 3500);
      return;
    }

    setNotifBusy(true);
    setNotifNotice(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();

      if (existing && notifEnabled) {
        await fetch("/api/secondchat/push", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: existing.endpoint }),
        });
        await existing.unsubscribe();
        setNotifEnabled(false);
        setNotifNotice("Notifikasi latar belakang dimatikan.");
        setTimeout(() => setNotifNotice(null), 3000);
        return;
      }

      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setNotifNotice(
          "Izin notifikasi ditolak. Aktifkan di pengaturan browser/HP Anda."
        );
        setTimeout(() => setNotifNotice(null), 4000);
        return;
      }

      const keyRes = await fetch("/api/secondchat/push", { cache: "no-store" });
      const keyData = await keyRes.json();
      if (!keyData.ok || !keyData.enabled || !keyData.publicKey) {
        setNotifEnabled(true);
        setNotifNotice(
          "Notifikasi aktif (tambahkan VAPID key di Vercel untuk notif saat app ditutup penuh)."
        );
        setTimeout(() => setNotifNotice(null), 5000);
        return;
      }

      const sub =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
        }));

      const saveRes = await fetch("/api/secondchat/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });

      if (!saveRes.ok) {
        const err = await saveRes.json().catch(() => ({}));
        setNotifNotice(err.error ?? "Gagal mendaftarkan notifikasi.");
        setTimeout(() => setNotifNotice(null), 4000);
        return;
      }

      setNotifEnabled(true);
      setNotifNotice("Notifikasi aktif! Anda akan menerima notif walau di luar app.");
      setTimeout(() => setNotifNotice(null), 3500);
    } catch {
      setNotifNotice("Gagal mengaktifkan notifikasi di perangkat ini.");
      setTimeout(() => setNotifNotice(null), 4000);
    } finally {
      setNotifBusy(false);
    }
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

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const resetPress = () => {
    cancelLongPress();
    pressStartRef.current = null;
    swipeTriggeredRef.current = false;
    setSwipeState(null);
  };

  const SWIPE_REPLY_THRESHOLD = 52;

  const handleBubblePointerDown = (
    msg: ChatMessage,
    clientX: number,
    clientY: number
  ) => {
    cancelLongPress();
    swipeTriggeredRef.current = false;
    pressStartRef.current = { x: clientX, y: clientY, msgId: msg.id };
    longPressTimerRef.current = setTimeout(() => {
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        try {
          navigator.vibrate(25);
        } catch {
          // ignore
        }
      }
      setActionTarget(msg);
      resetPress();
    }, 480);
  };

  const handleBubblePointerMove = (
    msg: ChatMessage,
    clientX: number,
    clientY: number
  ) => {
    if (!pressStartRef.current || pressStartRef.current.msgId !== msg.id) return;
    const rawDx = clientX - pressStartRef.current.x;
    const absDy = Math.abs(clientY - pressStartRef.current.y);

    if (Math.abs(rawDx) > 8 || absDy > 8) {
      cancelLongPress();
    }

    // Horizontal swipe right to reply
    if (!msg.deletedForEveryone && rawDx > 8 && absDy < 28) {
      const clamped = Math.min(72, rawDx);
      setSwipeState({ id: msg.id, dx: clamped });
      if (clamped >= SWIPE_REPLY_THRESHOLD && !swipeTriggeredRef.current) {
        swipeTriggeredRef.current = true;
        if (typeof navigator !== "undefined" && navigator.vibrate) {
          try {
            navigator.vibrate(18);
          } catch {
            // ignore
          }
        }
      }
    }
  };

  const handleBubblePointerUp = (msg: ChatMessage) => {
    const shouldReply =
      swipeTriggeredRef.current &&
      pressStartRef.current?.msgId === msg.id &&
      !msg.deletedForEveryone;
    resetPress();
    if (shouldReply) {
      setEditingMsg(null);
      setReplyingTo(msg);
      setTimeout(() => composerRef.current?.focus(), 60);
    }
  };

  const scrollToMessage = (messageId: string) => {
    const el = document.getElementById(`sc-msg-${messageId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedId(messageId);
    setTimeout(() => {
      setHighlightedId((curr) => (curr === messageId ? null : curr));
    }, 1400);
  };

  const handleStartEdit = (msg: ChatMessage) => {
    setActionTarget(null);
    setReplyingTo(null);
    clearPendingFile();
    setEditingMsg(msg);
    setDraft(msg.text);
    setTimeout(() => composerRef.current?.focus(), 60);
  };

  const handleCancelEdit = () => {
    setEditingMsg(null);
    setDraft("");
  };

  const handleDeleteMessage = async (
    msg: ChatMessage,
    scope: "me" | "everyone"
  ) => {
    if (mutatingMsg) return;
    setMutatingMsg(true);
    setActionTarget(null);
    setErrorToast(null);
    try {
      const res = await fetch("/api/secondchat/messages", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: msg.id, scope }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorToast(data.error ?? "Gagal menghapus pesan.");
        return;
      }

      reqSeqRef.current += 1;
      recentSentRef.current.delete(msg.id);

      if (scope === "me") {
        setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      } else if (data.message) {
        setMessages((prev) =>
          prev.map((m) => (m.id === msg.id ? data.message : m))
        );
      }

      if (editingMsg?.id === msg.id) {
        setEditingMsg(null);
        setDraft("");
      }
      if (activePeer) {
        void fetchChatState(activePeer.username, true, false);
      }
    } catch {
      setErrorToast("Koneksi terputus saat menghapus pesan.");
    } finally {
      setMutatingMsg(false);
    }
  };

  const handleSend = async () => {
    if (!currentUser || !activePeer || sending) return;
    const text = draft.trim();
    if (!text && !pendingFile) return;

    setSending(true);
    setErrorToast(null);
    setShowEmoji(false);

    try {
      // Edit existing message mode
      if (editingMsg) {
        const res = await fetch("/api/secondchat/messages", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: editingMsg.id, text }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok || !data.message) {
          setErrorToast(data.error ?? "Gagal mengedit pesan.");
          setSending(false);
          return;
        }
        const updated: ChatMessage = data.message;
        reqSeqRef.current += 1;
        setMessages((prev) =>
          prev.map((m) => (m.id === updated.id ? updated : m))
        );
        setEditingMsg(null);
        setDraft("");
        void fetchChatState(activePeer.username, true, false);
        composerRef.current?.focus();
        setSending(false);
        return;
      }

      let confirmed: ChatMessage;

      if (pendingFile) {
        // Atomic single request: encrypts & uploads media AND creates message together
        const formData = new FormData();
        formData.append("to", activePeer.username);
        formData.append("text", text);
        if (replyingTo) {
          formData.append("replyToId", replyingTo.id);
        }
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
            replyToId: replyingTo?.id,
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
      setReplyingTo(null);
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
    if (e.key === "Escape") {
      if (editingMsg) {
        e.preventDefault();
        handleCancelEdit();
        return;
      }
      if (replyingTo) {
        e.preventDefault();
        setReplyingTo(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const cleanupVoice = () => {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (voiceStreamRef.current) {
      for (const track of voiceStreamRef.current.getTracks()) {
        track.stop();
      }
      voiceStreamRef.current = null;
    }
    voiceRecorderRef.current = null;
    setIsRecordingVoice(false);
    setVoiceSeconds(0);
  };

  const sendVoiceBlob = async (blob: Blob, mimeType: string) => {
    if (!activePeer || blob.size === 0) return;
    if (blob.size > MAX_UPLOAD_BYTES) {
      setErrorToast("Pesan suara terlalu panjang (maks 4 MB).");
      return;
    }
    const cleanMime = mimeType.split(";")[0] || "audio/webm";
    const ext = cleanMime.includes("mp4")
      ? "m4a"
      : cleanMime.includes("ogg")
      ? "ogg"
      : "webm";
    const file = new File([blob], `voice-${Date.now()}.${ext}`, {
      type: cleanMime,
    });

    setSending(true);
    setErrorToast(null);
    try {
      const formData = new FormData();
      formData.append("to", activePeer.username);
      formData.append("text", "");
      formData.append("file", file);

      const res = await fetch("/api/secondchat/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.message) {
        setErrorToast(data.error ?? "Gagal mengirim pesan suara.");
        return;
      }

      const confirmed: ChatMessage = data.message;
      reqSeqRef.current += 1;
      recentSentRef.current.set(confirmed.id, {
        message: confirmed,
        sentAt: Date.now(),
      });
      setMessages((prev) => {
        if (prev.some((m) => m.id === confirmed.id)) return prev;
        return [...prev, confirmed].sort((a, b) => a.timestamp - b.timestamp);
      });
      setThreads((prev) => {
        const summary: ThreadSummary = {
          peer: activePeer,
          lastMessage: "",
          lastMediaType: "audio",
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
    } catch {
      setErrorToast("Koneksi terputus saat mengirim pesan suara.");
    } finally {
      setSending(false);
    }
  };

  const handleStartVoiceRecording = async () => {
    if (isRecordingVoice || sending || !activePeer) return;
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setErrorToast("Browser tidak mendukung perekaman suara.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickSupportedAudioMime();
      const recorder = new MediaRecorder(stream, { mimeType });
      voiceStreamRef.current = stream;
      voiceRecorderRef.current = recorder;
      voiceChunksRef.current = [];
      voiceDiscardRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          voiceChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const shouldDiscard = voiceDiscardRef.current;
        const blob = new Blob(voiceChunksRef.current, {
          type: mimeType.split(";")[0] || "audio/webm",
        });
        cleanupVoice();
        if (!shouldDiscard && blob.size > 0) {
          void sendVoiceBlob(blob, mimeType);
        }
      };

      recorder.start(250);
      setIsRecordingVoice(true);
      setVoiceSeconds(0);
      voiceTimerRef.current = setInterval(() => {
        setVoiceSeconds((prev) => prev + 1);
      }, 1000);
    } catch {
      setErrorToast("Izin mikrofon ditolak atau mikrofon tidak ditemukan.");
      cleanupVoice();
    }
  };

  const handleStopVoiceRecording = (discard: boolean) => {
    voiceDiscardRef.current = discard;
    if (
      voiceRecorderRef.current &&
      voiceRecorderRef.current.state !== "inactive"
    ) {
      voiceRecorderRef.current.stop();
    } else {
      cleanupVoice();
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

  /* ========================== PRE-ENTRY PERMISSIONS PROMPT ========================== */
  if (!permsReady) {
    return (
      <SecondChatPermissionsGate
        embedded={embedded}
        onComplete={() => setPermsReady(true)}
      />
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
          <button
            type="button"
            onClick={() => setShowProfileModal(true)}
            title="Edit profil, foto, nama & bio"
            className="flex items-center gap-3 min-w-0 text-left hover:opacity-90 cursor-pointer"
          >
            <UserAvatar user={currentUser} sizeClass="h-9 w-9 text-sm" />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white">
                {currentUser.displayName}
              </div>
              <div className="truncate text-[11px] text-[#00a884]">
                @{currentUser.username} · Edit profil
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={notifBusy}
              onClick={() => void handleToggleNotifications()}
              title={
                notifEnabled
                  ? "Notifikasi aktif (ketuk untuk matikan)"
                  : "Aktifkan notifikasi saat di luar aplikasi"
              }
              className={[
                "flex h-9 w-9 items-center justify-center rounded-full transition cursor-pointer disabled:opacity-40",
                notifEnabled
                  ? "text-[#00a884] bg-[#00a884]/15 hover:bg-[#00a884]/25"
                  : "text-[#aebac1] hover:bg-white/10 hover:text-white",
              ].join(" ")}
            >
              {notifEnabled ? (
                <BellRing className="h-[18px] w-[18px]" />
              ) : (
                <Bell className="h-[18px] w-[18px]" />
              )}
            </button>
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

        {/* Notification Toast */}
        {notifNotice && (
          <div className="shrink-0 bg-[#0a332c] border-b border-[#00a884]/30 px-3.5 py-2 text-[11px] text-[#00a884]">
            {notifNotice}
          </div>
        )}

        {/* Tab Switcher: Chat | Status */}
        <div className="flex shrink-0 border-b border-[#202c33] bg-[#111b21] px-3 pt-2 gap-1.5">
          <button
            type="button"
            onClick={() => setSidebarTab("chats")}
            className={[
              "flex flex-1 items-center justify-center gap-1.5 rounded-t-lg border-b-2 py-2 text-xs font-semibold transition cursor-pointer",
              sidebarTab === "chats"
                ? "border-[#00a884] text-[#00a884]"
                : "border-transparent text-[#8696a0] hover:text-white",
            ].join(" ")}
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span>Chat</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSidebarTab("status");
              setShowNewChatPicker(false);
            }}
            className={[
              "flex flex-1 items-center justify-center gap-1.5 rounded-t-lg border-b-2 py-2 text-xs font-semibold transition cursor-pointer",
              sidebarTab === "status"
                ? "border-[#00a884] text-[#00a884]"
                : "border-transparent text-[#8696a0] hover:text-white",
            ].join(" ")}
          >
            <CircleDashed className="h-3.5 w-3.5" />
            <span>Status</span>
          </button>
        </div>

        {sidebarTab === "status" ? (
          <SecondChatStatusView currentUser={currentUser} />
        ) : (
          <>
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
                  : t.lastMediaType === "audio"
                  ? "Pesan suara"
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
                  <UserAvatar user={t.peer} sizeClass="h-12 w-12 text-sm" />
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
                        {t.lastMediaType === "audio" && (
                          <Mic className="h-3.5 w-3.5 shrink-0" />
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
          </>
        )}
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
                <UserAvatar user={activePeer} sizeClass="h-10 w-10 text-sm" />
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-medium text-[#e9edef]">
                    {activePeer.displayName}
                  </div>
                  <div className="truncate text-[11px] text-[#00a884]">
                    @{activePeer.username} · {activePeer.bio}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setActiveCall({
                      role: "caller",
                      mode: "video",
                      peer: activePeer,
                    })
                  }
                  title="Video Call"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[#aebac1] transition hover:bg-white/10 hover:text-[#00a884] cursor-pointer"
                >
                  <Video className="h-[19px] w-[19px]" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveCall({
                      role: "caller",
                      mode: "audio",
                      peer: activePeer,
                    })
                  }
                  title="Voice Call"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[#aebac1] transition hover:bg-white/10 hover:text-[#00a884] cursor-pointer"
                >
                  <Phone className="h-[17px] w-[17px]" />
                </button>
                <div className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[#0a332c] px-2.5 py-1 ml-1 text-[10px] font-semibold tracking-wider text-[#00a884] uppercase">
                  <Lock className="h-3 w-3" />
                  <span>AES-256-GCM</span>
                </div>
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

                  const swipeDx = swipeState?.id === msg.id ? swipeState.dx : 0;
                  const isHighlighted = highlightedId === msg.id;

                  return (
                    <div
                      id={`sc-msg-${msg.id}`}
                      key={item.key}
                      className={[
                        "relative flex w-full items-center transition-colors duration-500 rounded-xl",
                        isMe ? "justify-end" : "justify-start",
                        isHighlighted ? "bg-[#00a884]/20" : "",
                      ].join(" ")}
                    >
                      {/* Swipe-to-reply peeking icon */}
                      {swipeDx > 10 && (
                        <div
                          className="pointer-events-none absolute left-1 flex h-8 w-8 items-center justify-center rounded-full bg-[#202c33] text-[#00a884] shadow"
                          style={{
                            opacity: Math.min(1, swipeDx / SWIPE_REPLY_THRESHOLD),
                            transform: `scale(${
                              swipeDx >= SWIPE_REPLY_THRESHOLD ? 1.12 : 0.9
                            })`,
                          }}
                        >
                          <CornerUpLeft className="h-4 w-4" />
                        </div>
                      )}

                      <div
                        onPointerDown={(e) =>
                          handleBubblePointerDown(msg, e.clientX, e.clientY)
                        }
                        onPointerMove={(e) =>
                          handleBubblePointerMove(msg, e.clientX, e.clientY)
                        }
                        onPointerUp={() => handleBubblePointerUp(msg)}
                        onPointerCancel={resetPress}
                        onPointerLeave={() => {
                          if (swipeState?.id !== msg.id) cancelLongPress();
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          resetPress();
                          setActionTarget(msg);
                        }}
                        style={{
                          transform:
                            swipeDx > 0 ? `translateX(${swipeDx}px)` : undefined,
                          touchAction: "pan-y",
                        }}
                        className={[
                          "relative max-w-[84%] sm:max-w-[68%] rounded-xl px-2.5 py-2 text-[14px] leading-[19px] shadow-sm break-words select-none",
                          swipeDx > 0 ? "" : "transition-transform duration-200",
                          msg.deletedForEveryone
                            ? "bg-[#182229] text-[#8696a0] italic border border-[#2a3942]/60"
                            : isMe
                            ? "bg-[#005c4b] text-[#e9edef] rounded-tr-none"
                            : "bg-[#202c33] text-[#e9edef] rounded-tl-none",
                        ].join(" ")}
                      >
                        {msg.deletedForEveryone ? (
                          <div className="flex items-end gap-3">
                            <span className="inline-flex items-center gap-1.5 text-[13px]">
                              <Ban className="h-3.5 w-3.5 shrink-0 opacity-75" />
                              <span>
                                {isMe
                                  ? "Anda menghapus pesan ini"
                                  : "Pesan ini telah dihapus"}
                              </span>
                            </span>
                            <span className="text-[10.5px] leading-none text-white/45 not-italic">
                              {formatTimeWib(msg.timestamp)}
                            </span>
                          </div>
                        ) : (
                          <>
                        {/* Quoted Reply Preview */}
                        {msg.replyTo && (
                          <button
                            type="button"
                            onClick={() => scrollToMessage(msg.replyTo!.id)}
                            className="mb-1.5 flex w-full flex-col rounded-lg border-l-[3px] border-[#00a884] bg-black/25 px-2.5 py-1.5 text-left transition hover:bg-black/35 cursor-pointer"
                          >
                            <span className="text-[11px] font-semibold text-[#00a884]">
                              {msg.replyTo.from === currentUser.username
                                ? "Anda"
                                : activePeer.displayName}
                            </span>
                            <span className="truncate text-[12px] text-white/75">
                              {msg.replyTo.text ||
                                (msg.replyTo.mediaType === "image"
                                  ? "Foto"
                                  : msg.replyTo.mediaType === "video"
                                  ? "Video"
                                  : msg.replyTo.mediaType === "audio"
                                  ? "Pesan suara"
                                  : "File")}
                            </span>
                          </button>
                        )}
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

                        {mediaUrl && msg.mediaType === "audio" && (
                          <div className="mb-1 flex items-center gap-2 min-w-[210px] sm:min-w-[250px]">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/25 text-[#00a884]">
                              <Mic className="h-4 w-4" />
                            </div>
                            <audio
                              src={mediaUrl}
                              controls
                              preload="metadata"
                              className="h-8 w-full max-w-[220px]"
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
                            {msg.edited && (
                              <span className="italic opacity-80">diedit</span>
                            )}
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
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Reply Preview Banner */}
            {replyingTo && !editingMsg && (
              <div className="relative z-20 mx-2.5 mb-2 flex items-center gap-2.5 rounded-xl border-l-4 border-[#00a884] bg-[#182229] px-3 py-2 shadow-lg">
                <CornerUpLeft className="h-4 w-4 shrink-0 text-[#00a884]" />
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-[#00a884]">
                    Membalas{" "}
                    {replyingTo.from === currentUser.username
                      ? "Anda"
                      : activePeer.displayName}
                  </div>
                  <div className="truncate text-xs text-[#aebac1]">
                    {replyingTo.text ||
                      (replyingTo.mediaType === "image"
                        ? "Foto"
                        : replyingTo.mediaType === "video"
                        ? "Video"
                        : replyingTo.mediaType === "audio"
                        ? "Pesan suara"
                        : replyingTo.mediaName || "File")}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#8696a0] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Edit Message Banner */}
            {editingMsg && (
              <div className="relative z-20 mx-2.5 mb-2 flex items-center gap-2.5 rounded-xl border border-[#00a884]/40 bg-[#182229] px-3 py-2 shadow-lg">
                <Pencil className="h-4 w-4 shrink-0 text-[#00a884]" />
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-[#00a884]">
                    Edit pesan
                  </div>
                  <div className="truncate text-xs text-[#aebac1]">
                    {editingMsg.text}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#8696a0] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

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
              {isRecordingVoice ? (
                <div className="flex h-[40px] w-full items-center justify-between gap-2 px-1">
                  <button
                    type="button"
                    onClick={() => handleStopVoiceRecording(true)}
                    title="Batalkan rekaman"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-400 hover:bg-red-500/25 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <div className="flex flex-1 items-center justify-center gap-2 text-sm font-mono text-white">
                    <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" />
                    <span>{formatRecordSeconds(voiceSeconds)}</span>
                    <span className="text-xs font-sans text-[#8696a0]">
                      Merekam suara...
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleStopVoiceRecording(false)}
                    title="Kirim pesan suara"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-[#111b21] hover:bg-[#06cf9c] cursor-pointer"
                  >
                    <Send className="h-4 w-4 translate-x-[-1px]" />
                  </button>
                </div>
              ) : (
                <>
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
                accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Kirim Gambar, Video, Audio, atau File (maks 4 MB)"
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

              {draft.trim() || pendingFile || editingMsg ? (
                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={(!draft.trim() && !pendingFile) || sending}
                  title={editingMsg ? "Simpan perubahan" : "Kirim"}
                  className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-[#111b21] transition hover:bg-[#06cf9c] disabled:bg-[#2a3942] disabled:text-[#8696a0] cursor-pointer"
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : editingMsg ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Send className="h-4 w-4 translate-x-[-1px]" />
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStartVoiceRecording()}
                  disabled={sending}
                  title="Rekam pesan suara"
                  className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-[#111b21] transition hover:bg-[#06cf9c] disabled:opacity-40 cursor-pointer"
                >
                  <Mic className="h-4.5 w-4.5" />
                </button>
              )}
                </>
              )}
            </footer>
          </>
        )}
      </main>

      {/* Long-press / Context Message Action Sheet */}
      {actionTarget && (
        <div
          onClick={() => setActionTarget(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-3 sm:p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs overflow-hidden rounded-2xl border border-[#2a3942] bg-[#202c33] shadow-2xl"
          >
            <div className="border-b border-[#2a3942] px-4 py-3">
              <div className="truncate text-xs text-[#aebac1]">
                {actionTarget.deletedForEveryone
                  ? "Pesan telah dihapus"
                  : actionTarget.text ||
                    (actionTarget.mediaType === "image"
                      ? "Foto"
                      : actionTarget.mediaType === "video"
                      ? "Video"
                      : actionTarget.mediaName || "Lampiran")}
              </div>
            </div>

            <div className="flex flex-col py-1">
              {!actionTarget.deletedForEveryone && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingMsg(null);
                    setReplyingTo(actionTarget);
                    setActionTarget(null);
                    setTimeout(() => composerRef.current?.focus(), 60);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-[#e9edef] transition hover:bg-white/5 cursor-pointer"
                >
                  <CornerUpLeft className="h-4 w-4 text-[#00a884]" />
                  <span>Balas pesan</span>
                </button>
              )}
              {actionTarget.from === currentUser.username &&
                !actionTarget.deletedForEveryone && (
                  <button
                    type="button"
                    onClick={() => handleStartEdit(actionTarget)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-[#e9edef] transition hover:bg-white/5 cursor-pointer"
                  >
                    <Pencil className="h-4 w-4 text-[#00a884]" />
                    <span>Edit pesan</span>
                  </button>
                )}

              <button
                type="button"
                disabled={mutatingMsg}
                onClick={() => void handleDeleteMessage(actionTarget, "me")}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-[#e9edef] transition hover:bg-white/5 cursor-pointer"
              >
                <Trash2 className="h-4 w-4 text-[#aebac1]" />
                <span>Hapus untuk saya</span>
              </button>

              {actionTarget.from === currentUser.username &&
                !actionTarget.deletedForEveryone && (
                  <button
                    type="button"
                    disabled={mutatingMsg}
                    onClick={() =>
                      void handleDeleteMessage(actionTarget, "everyone")
                    }
                    className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-red-400 transition hover:bg-red-500/10 cursor-pointer"
                  >
                    <Ban className="h-4 w-4 text-red-400" />
                    <span>Hapus untuk semua</span>
                  </button>
                )}
            </div>

            <div className="border-t border-[#2a3942]">
              <button
                type="button"
                onClick={() => setActionTarget(null)}
                className="w-full py-3 text-center text-xs font-semibold tracking-wide text-[#8696a0] transition hover:bg-white/5 hover:text-white cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Voice / Video Call Overlay */}
      {activeCall && (
        <SecondChatCallOverlay
          session={activeCall}
          onClose={() => setActiveCall(null)}
        />
      )}

      {/* Edit Profile Modal */}
      <SecondChatProfileModal
        open={showProfileModal}
        user={currentUser}
        onClose={() => setShowProfileModal(false)}
        onUpdated={(updated) => {
          setCurrentUser(updated);
          void fetchUsers();
        }}
      />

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
