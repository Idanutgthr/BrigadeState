"use client";

import {
  Bell,
  Camera,
  CheckCircle2,
  FolderOpen,
  Loader2,
  Mic,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";

interface SecondChatPermissionsGateProps {
  embedded?: boolean;
  onComplete: () => void;
}

const PERMS_KEY = "brigade_secondchat_perms_done_v1";

export function markSecondChatPermissionsDone() {
  try {
    window.localStorage.setItem(PERMS_KEY, "1");
  } catch {
    // ignore
  }
}

export function isSecondChatPermissionsDone(): boolean {
  try {
    return window.localStorage.getItem(PERMS_KEY) === "1";
  } catch {
    return false;
  }
}

export function SecondChatPermissionsGate({
  embedded = true,
  onComplete,
}: SecondChatPermissionsGateProps) {
  const [busy, setBusy] = useState(false);
  const [camOk, setCamOk] = useState<boolean | null>(null);
  const [micOk, setMicOk] = useState<boolean | null>(null);
  const [notifOk, setNotifOk] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const handleRequestAll = async () => {
    setBusy(true);
    setNote(null);

    let gotCam = false;
    let gotMic = false;
    let gotNotif = false;

    // 1. Request Camera + Microphone together (immediately release tracks afterwards)
    if (
      typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      navigator.mediaDevices.getUserMedia
    ) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
        gotCam = stream.getVideoTracks().length > 0;
        gotMic = stream.getAudioTracks().length > 0;
        for (const t of stream.getTracks()) t.stop();
      } catch {
        // Fallback: try separately so at least one can succeed
        try {
          const a = await navigator.mediaDevices.getUserMedia({ audio: true });
          gotMic = a.getAudioTracks().length > 0;
          for (const t of a.getTracks()) t.stop();
        } catch {
          gotMic = false;
        }
        try {
          const v = await navigator.mediaDevices.getUserMedia({ video: true });
          gotCam = v.getVideoTracks().length > 0;
          for (const t of v.getTracks()) t.stop();
        } catch {
          gotCam = false;
        }
      }
    }

    setCamOk(gotCam);
    setMicOk(gotMic);

    // 2. Request Notifications (if supported)
    if (typeof window !== "undefined" && "Notification" in window) {
      try {
        if (Notification.permission === "granted") {
          gotNotif = true;
        } else if (Notification.permission !== "denied") {
          const result = await Notification.requestPermission();
          gotNotif = result === "granted";
        }
      } catch {
        gotNotif = false;
      }
    }
    setNotifOk(gotNotif);

    markSecondChatPermissionsDone();
    setBusy(false);

    if (gotCam && gotMic) {
      setTimeout(() => onComplete(), 450);
    } else {
      setNote(
        "Beberapa izin belum diaktifkan. Anda tetap bisa melanjutkan dan mengaktifkannya kapan saja di pengaturan browser (ikon gembok di address bar)."
      );
    }
  };

  const handleSkip = () => {
    markSecondChatPermissionsDone();
    onComplete();
  };

  const items = [
    {
      icon: Camera,
      title: "Kamera",
      desc: "Untuk ambil foto, video, dan Video Call",
      status: camOk,
    },
    {
      icon: Mic,
      title: "Mikrofon",
      desc: "Untuk Voice Note, Voice Call, dan Video Call",
      status: micOk,
    },
    {
      icon: FolderOpen,
      title: "File & Galeri",
      desc: "Untuk mengirim foto, video, dan dokumen (akses via pemilih sistem)",
      status: true,
    },
    {
      icon: Bell,
      title: "Notifikasi",
      desc: "Untuk pemberitahuan pesan & panggilan masuk",
      status: notifOk,
    },
  ];

  return (
    <div
      className={[
        "relative flex w-full items-center justify-center overflow-y-auto bg-[#0b141a] text-[#e9edef] font-sans p-4 sm:p-6",
        embedded ? "h-full" : "h-[100dvh]",
      ].join(" ")}
    >
      <div className="w-full max-w-sm rounded-2xl border border-[#2a3942] bg-[#111b21] p-6 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#00a884]/15 text-[#00a884]">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-white">
            Izin Akses SecondChat
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#8696a0]">
            Aktifkan izin berikut agar fitur chat, kamera, voice note, dan
            panggilan berjalan lancar di perangkat Anda.
          </p>
        </div>

        <div className="mt-5 space-y-2.5">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex items-center gap-3 rounded-xl border border-[#2a3942] bg-[#202c33]/70 px-3.5 py-2.5"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0a332c] text-[#00a884]">
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-[#8696a0] leading-snug">
                    {item.desc}
                  </div>
                </div>
                {item.status === true && (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#00a884]" />
                )}
              </div>
            );
          })}
        </div>

        {note && (
          <p className="mt-4 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
            {note}
          </p>
        )}

        <div className="mt-5 flex flex-col gap-2">
          {note ? (
            <button
              type="button"
              onClick={onComplete}
              className="w-full rounded-xl bg-[#00a884] py-2.5 text-sm font-semibold text-[#111b21] transition hover:bg-[#06cf9c] cursor-pointer"
            >
              Lanjut ke SecondChat
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRequestAll()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#00a884] py-2.5 text-sm font-semibold text-[#111b21] transition hover:bg-[#06cf9c] disabled:opacity-50 cursor-pointer"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{busy ? "Meminta izin..." : "Izinkan Semua & Lanjut"}</span>
            </button>
          )}
          {!note && (
            <button
              type="button"
              disabled={busy}
              onClick={handleSkip}
              className="w-full py-2 text-xs text-[#8696a0] hover:text-white cursor-pointer"
            >
              Lewati dulu
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
