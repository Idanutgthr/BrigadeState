"use client";

import {
  FlipHorizontal2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ProfileUser } from "@/components/SecondChatProfileModal";

export interface ActiveCallSession {
  role: "caller" | "callee";
  mode: "audio" | "video";
  peer: ProfileUser;
  callId?: string;
  initialOffer?: RTCSessionDescriptionInit | null;
}

interface SecondChatCallOverlayProps {
  session: ActiveCallSession;
  onClose: () => void;
}

function buildRtcConfig(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
    { urls: "stun:global.stun.twilio.com:3478" },
  ];

  // Optional TURN server (recommended for strict cellular/carrier-grade NAT networks)
  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL;
  const turnUser = process.env.NEXT_PUBLIC_TURN_USERNAME;
  const turnCred = process.env.NEXT_PUBLIC_TURN_CREDENTIAL;
  if (turnUrl) {
    iceServers.push({
      urls: turnUrl.split(",").map((u) => u.trim()).filter(Boolean),
      ...(turnUser ? { username: turnUser } : {}),
      ...(turnCred ? { credential: turnCred } : {}),
    });
  }

  return { iceServers, iceCandidatePoolSize: 4 };
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function SecondChatCallOverlay({
  session,
  onClose,
}: SecondChatCallOverlayProps) {
  const [phase, setPhase] = useState<
    "outgoing" | "incoming" | "connecting" | "connected" | "ended"
  >(session.role === "caller" ? "outgoing" : "incoming");
  const [statusLabel, setStatusLabel] = useState(
    session.role === "caller" ? "Memanggil..." : "Panggilan masuk"
  );
  const [error, setError] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [iceDebug, setIceDebug] = useState("init");
  const [audioBlocked, setAudioBlocked] = useState(false);

  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(session.mode === "audio");
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [flipRemote, setFlipRemote] = useState(true);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const callIdRef = useRef<string | undefined>(session.callId);
  const addedCandidatesRef = useRef<Set<string>>(new Set());
  const pendingLocalIceRef = useRef<RTCIceCandidateInit[]>([]);
  const iceFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const durationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const closedRef = useRef(false);

  const cleanup = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (durationTimerRef.current) {
      clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    if (iceFlushTimerRef.current) {
      clearTimeout(iceFlushTimerRef.current);
      iceFlushTimerRef.current = null;
    }
    pendingLocalIceRef.current = [];
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
  }, []);

  const finishAndClose = useCallback(
    (label: string) => {
      if (closedRef.current) return;
      closedRef.current = true;
      setPhase("ended");
      setStatusLabel(label);
      cleanup();
      setTimeout(() => onClose(), 1100);
    },
    [cleanup, onClose]
  );

  const startDurationTimer = useCallback(() => {
    if (durationTimerRef.current) return;
    durationTimerRef.current = setInterval(() => {
      setDuration((prev) => prev + 1);
    }, 1000);
  }, []);

  // Batch ICE candidates to prevent concurrent PATCH requests from overwriting each other!
  const flushLocalIceCandidates = useCallback(async () => {
    const id = callIdRef.current;
    if (!id || pendingLocalIceRef.current.length === 0) return;
    const batch = pendingLocalIceRef.current.splice(0);
    try {
      await fetch("/api/secondchat/calls", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          action: "ice",
          candidates: batch,
        }),
      });
    } catch {
      // Put back on failure for next flush
      pendingLocalIceRef.current.unshift(...batch);
    }
  }, []);

  const queueIceCandidate = useCallback(
    (candidate: RTCIceCandidate) => {
      pendingLocalIceRef.current.push(candidate.toJSON());
      if (iceFlushTimerRef.current) return;
      iceFlushTimerRef.current = setTimeout(() => {
        iceFlushTimerRef.current = null;
        void flushLocalIceCandidates();
      }, 300);
    },
    [flushLocalIceCandidates]
  );

  const bindRemoteMedia = useCallback(() => {
    const stream = remoteStreamRef.current;
    if (!stream) return;
    if (session.mode === "video" && remoteVideoRef.current) {
      if (remoteVideoRef.current.srcObject !== stream) {
        remoteVideoRef.current.srcObject = stream;
      }
      void remoteVideoRef.current.play().catch(() => undefined);
    }
    if (remoteAudioRef.current) {
      if (remoteAudioRef.current.srcObject !== stream) {
        remoteAudioRef.current.srcObject = stream;
      }
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    }
  }, [session.mode]);

  // Always re-bind local & remote video/audio refs whenever phase/camOff changes
  useEffect(() => {
    if (
      session.mode === "video" &&
      localVideoRef.current &&
      localStreamRef.current
    ) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      void localVideoRef.current.play().catch(() => undefined);
    }
    bindRemoteMedia();
  }, [phase, camOff, session.mode, bindRemoteMedia]);

  const attachRemoteTrack = useCallback(
    (track: MediaStreamTrack, streams: readonly MediaStream[]) => {
      if (!remoteStreamRef.current) {
        remoteStreamRef.current = streams[0] ? streams[0] : new MediaStream();
      }
      const existing = remoteStreamRef.current
        .getTracks()
        .some((t) => t.id === track.id);
      if (!existing) {
        remoteStreamRef.current.addTrack(track);
      }
      bindRemoteMedia();
      setPhase("connected");
      setStatusLabel("Terhubung");
      startDurationTimer();
    },
    [bindRemoteMedia, startDurationTimer]
  );

  const acquireMediaStream = useCallback(
    async (wantVideo: boolean): Promise<{ stream: MediaStream; audioOnlyFallback: boolean }> => {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        throw new Error(
          "Browser ini tidak mendukung panggilan kamera/mikrofon. Pastikan dibuka lewat HTTPS di Chrome atau Safari."
        );
      }

      const attempts: Array<{ constraints: MediaStreamConstraints; fallback: boolean }> =
        wantVideo
          ? [
              {
                constraints: {
                  audio: { echoCancellation: true, noiseSuppression: true },
                  video: { facingMode: { ideal: facing } },
                },
                fallback: false,
              },
              {
                constraints: { audio: true, video: true },
                fallback: false,
              },
              {
                constraints: { audio: true, video: false },
                fallback: true,
              },
            ]
          : [
              {
                constraints: {
                  audio: { echoCancellation: true, noiseSuppression: true },
                  video: false,
                },
                fallback: false,
              },
              {
                constraints: { audio: true, video: false },
                fallback: false,
              },
            ];

      let lastError: unknown = null;
      for (const attempt of attempts) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia(attempt.constraints);
          return { stream, audioOnlyFallback: attempt.fallback };
        } catch (err) {
          lastError = err;
          // If user explicitly denied permission, don't keep re-prompting with audio+video
          const errName =
            err && typeof err === "object" && "name" in err
              ? String((err as { name: unknown }).name)
              : "";
          if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
            if (!attempt.fallback) {
              continue;
            }
            break;
          }
        }
      }

      const name =
        lastError && typeof lastError === "object" && "name" in lastError
          ? String((lastError as { name: unknown }).name)
          : "";

      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        throw new Error(
          "Izin mikrofon/kamera ditolak. Ketuk ikon gembok di address bar browser → Izinkan Kamera & Mikrofon."
        );
      }
      if (name === "NotReadableError" || name === "TrackStartError") {
        throw new Error(
          "Kamera/mikrofon sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi."
        );
      }
      if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        throw new Error("Kamera atau mikrofon tidak ditemukan di perangkat ini.");
      }

      throw new Error(
        "Tidak dapat mengakses kamera/mikrofon. Periksa izin browser di perangkat Anda."
      );
    },
    [facing]
  );

  const createPeerConnection = useCallback(
    async (wantVideo: boolean) => {
      // Release any previous local tracks first (prevents NotReadableError on Android)
      if (localStreamRef.current) {
        for (const t of localStreamRef.current.getTracks()) t.stop();
        localStreamRef.current = null;
      }

      const { stream, audioOnlyFallback } = await acquireMediaStream(wantVideo);
      if (audioOnlyFallback) {
        setCamOff(true);
        setError("Kamera tidak tersedia — lanjut dengan suara saja.");
      }

      localStreamRef.current = stream;
      if (wantVideo && !audioOnlyFallback && localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        void localVideoRef.current.play().catch(() => undefined);
      }

      const pc = new RTCPeerConnection(buildRtcConfig());
      pcRef.current = pc;

      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }

      pc.ontrack = (ev) => {
        attachRemoteTrack(ev.track, ev.streams);
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          queueIceCandidate(ev.candidate);
        }
      };

      pc.oniceconnectionstatechange = () => {
        setIceDebug(
          `${pc.iceConnectionState} · V${remoteStreamRef.current?.getVideoTracks().length ?? 0} A${remoteStreamRef.current?.getAudioTracks().length ?? 0}`
        );
      };

      pc.onconnectionstatechange = () => {
        setIceDebug(
          `${pc.connectionState}/${pc.iceConnectionState} · V${remoteStreamRef.current?.getVideoTracks().length ?? 0} A${remoteStreamRef.current?.getAudioTracks().length ?? 0}`
        );
        if (pc.connectionState === "connected") {
          bindRemoteMedia();
          setPhase("connected");
          setStatusLabel("Terhubung");
          startDurationTimer();
        } else if (pc.connectionState === "failed") {
          setError(
            "Jaringan memblokir koneksi P2P langsung (NAT ketat). Tambahkan server TURN di Vercel."
          );
          setTimeout(() => finishAndClose("Koneksi panggilan gagal"), 2600);
        } else if (pc.connectionState === "disconnected") {
          setStatusLabel("Menyambungkan ulang...");
        }
      };

      return pc;
    },
    [
      acquireMediaStream,
      attachRemoteTrack,
      bindRemoteMedia,
      finishAndClose,
      queueIceCandidate,
      startDurationTimer,
    ]
  );

  const addRemoteCandidates = useCallback(
    async (candidates: RTCIceCandidateInit[]) => {
      const pc = pcRef.current;
      if (!pc || !pc.remoteDescription) return;
      for (const c of candidates) {
        const sig = JSON.stringify(c);
        if (addedCandidatesRef.current.has(sig)) continue;
        addedCandidatesRef.current.add(sig);
        try {
          await pc.addIceCandidate(new RTCIceCandidate(c));
        } catch {
          // ignore duplicate/late candidate
        }
      }
    },
    []
  );

  const startCallPolling = useCallback(
    (id: string) => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      pollTimerRef.current = setInterval(async () => {
        if (closedRef.current) return;
        try {
          const res = await fetch(
            `/api/secondchat/calls?callId=${encodeURIComponent(id)}`,
            { cache: "no-store" }
          );
          if (!res.ok) return;
          const data = await res.json();
          const call = data.call;
          if (!call) return;

          if (call.status === "rejected") {
            finishAndClose("Panggilan ditolak");
            return;
          }
          if (call.status === "ended" || call.status === "missed") {
            finishAndClose("Panggilan berakhir");
            return;
          }

          const pc = pcRef.current;
          if (
            session.role === "caller" &&
            call.status === "accepted" &&
            call.answer &&
            pc &&
            !pc.remoteDescription
          ) {
            setPhase("connecting");
            setStatusLabel("Menghubungkan...");
            await pc.setRemoteDescription(new RTCSessionDescription(call.answer));
          }

          const remoteCands =
            session.role === "caller"
              ? call.calleeCandidates ?? []
              : call.callerCandidates ?? [];
          await addRemoteCandidates(remoteCands);
        } catch {
          // retry next tick
        }
      }, 1500);
    },
    [addRemoteCandidates, finishAndClose, session.role]
  );

  // Caller auto-initiates WebRTC offer
  useEffect(() => {
    if (session.role !== "caller") return;
    let active = true;

    const initiate = async () => {
      try {
        const pc = await createPeerConnection(session.mode === "video");
        if (!active) return;

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        const res = await fetch("/api/secondchat/calls", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: session.peer.username,
            mode: session.mode,
            offer,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok || !data.call?.id) {
          setError(data.error ?? "Gagal memulai panggilan.");
          setTimeout(() => onClose(), 1800);
          return;
        }

        callIdRef.current = data.call.id;
        setStatusLabel("Berdering...");
        // Flush any ICE candidates collected before callId came back!
        void flushLocalIceCandidates();
        startCallPolling(data.call.id);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Izin mikrofon/kamera ditolak atau perangkat tidak tersedia."
        );
        setTimeout(() => onClose(), 3200);
      }
    };

    void initiate();
    return () => {
      active = false;
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Callee polls for caller hangup while ringing
  useEffect(() => {
    if (session.role !== "callee" || !session.callId) return;
    startCallPolling(session.callId);
    return () => {
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAccept = async () => {
    if (!session.callId || !session.initialOffer) return;
    setPhase("connecting");
    setStatusLabel("Menghubungkan...");
    try {
      const pc = await createPeerConnection(session.mode === "video");
      await pc.setRemoteDescription(
        new RTCSessionDescription(session.initialOffer)
      );
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      const res = await fetch("/api/secondchat/calls", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: session.callId,
          action: "accept",
          answer,
        }),
      });
      const data = await res.json();
      if (data.ok && data.call?.callerCandidates) {
        await addRemoteCandidates(data.call.callerCandidates);
      }
      void flushLocalIceCandidates();
      bindRemoteMedia();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal mengakses mikrofon/kamera."
      );
      setPhase("incoming");
      setStatusLabel("Panggilan masuk");
    }
  };

  const handleReject = async () => {
    const id = callIdRef.current;
    if (id) {
      void fetch("/api/secondchat/calls", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "reject" }),
      });
    }
    finishAndClose("Panggilan ditolak");
  };

  const handleHangup = async () => {
    const id = callIdRef.current;
    if (id) {
      void fetch("/api/secondchat/calls", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "end" }),
      });
    }
    finishAndClose("Panggilan diakhiri");
  };

  const toggleMute = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !muted;
    for (const track of stream.getAudioTracks()) {
      track.enabled = !next;
    }
    setMuted(next);
  };

  const toggleCamera = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !camOff;
    for (const track of stream.getVideoTracks()) {
      track.enabled = !next;
    }
    setCamOff(next);
  };

  const flipCamera = async () => {
    if (session.mode !== "video" || !pcRef.current) return;
    const nextFacing = facing === "user" ? "environment" : "user";
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextFacing } },
        audio: false,
      });
      const newTrack = newStream.getVideoTracks()[0];
      if (!newTrack) return;

      const sender = pcRef.current
        .getSenders()
        .find((s) => s.track?.kind === "video");
      if (sender) {
        await sender.replaceTrack(newTrack);
      }

      if (localStreamRef.current) {
        for (const old of localStreamRef.current.getVideoTracks()) {
          old.stop();
          localStreamRef.current.removeTrack(old);
        }
        localStreamRef.current.addTrack(newTrack);
      }
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      setFacing(nextFacing);
    } catch {
      // ignore if single-camera device
    }
  };

  const avatarSrc = session.peer.avatarMediaId
    ? `/api/secondchat/media/${session.peer.avatarMediaId}`
    : null;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-between bg-[#0b141a] text-white overflow-hidden">
      {/* Hidden audio element for voice playback */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Fullscreen Remote Video (video mode) */}
      {session.mode === "video" && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          muted
          className={[
            "absolute inset-0 h-full w-full object-cover bg-black",
            flipRemote ? "scale-x-[-1]" : "",
          ].join(" ")}
        />
      )}

      {/* Gradient scrim for readability */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/65 via-transparent to-black/75"
      />

      {/* Top Info */}
      <div className="relative z-10 flex w-full flex-col items-center pt-12 sm:pt-14 px-6 text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[10px] font-semibold tracking-widest uppercase text-[#00a884] backdrop-blur-md">
          {session.mode === "video" ? "Video Call · E2EE" : "Voice Call · E2EE"}
        </span>

        {session.mode === "audio" || phase !== "connected" ? (
          <div
            className={[
              "mt-8 flex h-28 w-28 sm:h-32 sm:w-32 items-center justify-center overflow-hidden rounded-full text-4xl font-bold text-white shadow-2xl border-2 border-white/20",
              phase === "outgoing" || phase === "incoming" ? "animate-pulse" : "",
            ].join(" ")}
            style={{ backgroundColor: session.peer.avatarColor }}
          >
            {avatarSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatarSrc}
                alt={session.peer.displayName}
                className="h-full w-full object-cover"
              />
            ) : (
              session.peer.initials
            )}
          </div>
        ) : null}

        <h2 className="mt-5 text-2xl font-semibold tracking-tight text-white drop-shadow">
          {session.peer.displayName}
        </h2>
        <p className="mt-1 text-sm text-white/75 tabular-nums">
          {phase === "connected" ? formatDuration(duration) : statusLabel}
        </p>
        <p className="mt-1 font-mono text-[10px] text-white/45">
          {iceDebug}
        </p>
        {audioBlocked && (
          <button
            type="button"
            onClick={() => bindRemoteMedia()}
            className="mt-2 rounded-full bg-[#00a884] px-3.5 py-1 text-xs font-semibold text-[#111b21] cursor-pointer"
          >
            Ketuk untuk aktifkan suara
          </button>
        )}
        {error && <p className="mt-3 text-xs text-red-400">{error}</p>}
      </div>

      {/* Picture-in-Picture Local Video Preview */}
      {session.mode === "video" && phase !== "incoming" && (
        <div className="fixed right-4 top-20 z-20 h-36 w-24 sm:h-44 sm:w-32 overflow-hidden rounded-2xl border border-white/25 bg-black shadow-2xl">
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className={[
              "h-full w-full object-cover",
              camOff ? "opacity-0" : "opacity-100",
            ].join(" ")}
          />
          {camOff && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#182229] text-white/60">
              <VideoOff className="h-6 w-6" />
            </div>
          )}
        </div>
      )}

      {/* Bottom Controls */}
      <div className="relative z-10 flex w-full items-center justify-center gap-5 pb-[max(2.5rem,env(safe-area-inset-bottom))] px-6">
        {phase === "incoming" ? (
          <>
            <button
              type="button"
              onClick={() => void handleReject()}
              title="Tolak panggilan"
              className="flex h-16 w-16 items-center justify-center rounded-full bg-red-500 text-white shadow-xl transition hover:bg-red-600 active:scale-95 cursor-pointer"
            >
              <PhoneOff className="h-7 w-7" />
            </button>
            <button
              type="button"
              onClick={() => void handleAccept()}
              title="Terima panggilan"
              className="flex h-16 w-16 items-center justify-center rounded-full bg-[#00a884] text-white shadow-xl transition hover:bg-[#06cf9c] active:scale-95 animate-bounce cursor-pointer"
            >
              {session.mode === "video" ? (
                <Video className="h-7 w-7" />
              ) : (
                <Phone className="h-7 w-7" />
              )}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={toggleMute}
              title={muted ? "Nyalakan mic" : "Bisukan mic"}
              className={[
                "flex h-13 w-13 items-center justify-center rounded-full backdrop-blur-md transition cursor-pointer",
                muted
                  ? "bg-white text-[#111b21]"
                  : "bg-white/15 text-white hover:bg-white/25",
              ].join(" ")}
            >
              {muted ? (
                <MicOff className="h-5 w-5" />
              ) : (
                <Mic className="h-5 w-5" />
              )}
            </button>

            {session.mode === "video" && (
              <>
                <button
                  type="button"
                  onClick={toggleCamera}
                  title={camOff ? "Nyalakan kamera" : "Matikan kamera"}
                  className={[
                    "flex h-13 w-13 items-center justify-center rounded-full backdrop-blur-md transition cursor-pointer",
                    camOff
                      ? "bg-white text-[#111b21]"
                      : "bg-white/15 text-white hover:bg-white/25",
                  ].join(" ")}
                >
                  {camOff ? (
                    <VideoOff className="h-5 w-5" />
                  ) : (
                    <Video className="h-5 w-5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void flipCamera()}
                  title="Balik kamera depan/belakang"
                  className="flex h-13 w-13 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition hover:bg-white/25 cursor-pointer"
                >
                  <RefreshCw className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setFlipRemote((v) => !v)}
                  title="Flip horizontal video (sumbu Y)"
                  className={[
                    "flex h-13 w-13 items-center justify-center rounded-full backdrop-blur-md transition cursor-pointer",
                    flipRemote
                      ? "bg-white text-[#111b21]"
                      : "bg-white/15 text-white hover:bg-white/25",
                  ].join(" ")}
                >
                  <FlipHorizontal2 className="h-5 w-5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void handleHangup()}
              title="Akhiri panggilan"
              className="flex h-15 w-15 items-center justify-center rounded-full bg-red-500 text-white shadow-xl transition hover:bg-red-600 active:scale-95 cursor-pointer"
            >
              <PhoneOff className="h-6 w-6" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
