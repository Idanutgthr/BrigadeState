"use client";

import {
  Camera,
  Check,
  RefreshCw,
  RotateCcw,
  Square,
  Video,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

interface SecondChatCameraModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File, mediaType: "image" | "video") => void;
}

type CaptureMode = "photo" | "video";

const MAX_RECORD_SECONDS = 25;

function pickSupportedVideoMime(): string {
  if (typeof MediaRecorder === "undefined") return "video/webm";
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "video/webm";
}

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function SecondChatCameraModal({
  open,
  onClose,
  onCapture,
}: SecondChatCameraModalProps) {
  const [mode, setMode] = useState<CaptureMode>("photo");
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [capturedType, setCapturedType] = useState<"image" | "video">("image");

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopStream = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsRecording(false);
    setRecordSeconds(0);
  }, []);

  const clearPreview = useCallback(() => {
    if (capturedUrl) {
      URL.revokeObjectURL(capturedUrl);
    }
    setCapturedFile(null);
    setCapturedUrl(null);
  }, [capturedUrl]);

  const startCamera = useCallback(async () => {
    if (!open || capturedFile) return;
    stopStream();
    setStarting(true);
    setError(null);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setError(
        "Browser tidak mendukung akses kamera langsung. Pastikan menggunakan HTTPS atau localhost."
      );
      setStarting(false);
      return;
    }

    try {
      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: mode === "video",
      };

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch {
        // Retry without audio if microphone is unavailable/denied in video mode
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing } },
          audio: false,
        });
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch {
      setError(
        "Izin kamera ditolak atau kamera tidak ditemukan. Izinkan akses kamera di browser Anda."
      );
    } finally {
      setStarting(false);
    }
  }, [capturedFile, facing, mode, open, stopStream]);

  useEffect(() => {
    if (open) {
      void startCamera();
    } else {
      stopStream();
      clearPreview();
    }
    return () => {
      stopStream();
    };
  }, [open, mode, facing, capturedFile, startCamera, stopStream, clearPreview]);

  const handleClose = () => {
    stopStream();
    clearPreview();
    onClose();
  };

  const handleTakePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (facing === "user") {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `camera-${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        const url = URL.createObjectURL(blob);
        stopStream();
        setCapturedType("image");
        setCapturedFile(file);
        setCapturedUrl(url);
      },
      "image/jpeg",
      0.88
    );
  };

  const stopRecording = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    setIsRecording(false);
  }, []);

  const handleStartRecording = () => {
    const stream = streamRef.current;
    if (!stream || isRecording) return;

    try {
      const mimeType = pickSupportedVideoMime();
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 1_000_000, // Keep file compact (~1 MB per 8s) for Vercel 4 MB limit
      });
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const cleanMime = mimeType.split(";")[0] || "video/webm";
        const ext = cleanMime.includes("mp4") ? "mp4" : "webm";
        const blob = new Blob(chunksRef.current, { type: cleanMime });
        if (blob.size > 0) {
          const file = new File([blob], `video-${Date.now()}.${ext}`, {
            type: cleanMime,
          });
          const url = URL.createObjectURL(blob);
          stopStream();
          setCapturedType("video");
          setCapturedFile(file);
          setCapturedUrl(url);
        }
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setRecordSeconds(0);

      timerRef.current = setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORD_SECONDS) {
            stopRecording();
          }
          return next;
        });
      }, 1000);
    } catch {
      setError("Gagal memulai perekaman video di browser ini.");
    }
  };

  const handleUseCapture = () => {
    if (!capturedFile) return;
    onCapture(capturedFile, capturedType);
    handleClose();
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6 backdrop-blur-sm">
      <div className="relative flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#2a3942] bg-[#111b21] shadow-2xl">
        {/* Top Bar */}
        <div className="flex items-center justify-between bg-[#202c33] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Camera className="h-4 w-4 text-[#00a884]" />
            <span>Kamera SecondChat</span>
            {isRecording && (
              <span className="ml-2 inline-flex items-center gap-1.5 rounded-full bg-red-500/20 px-2.5 py-0.5 text-[11px] font-mono text-red-400">
                <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                {formatSeconds(recordSeconds)} / {formatSeconds(MAX_RECORD_SECONDS)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#aebac1] hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Camera Viewport / Preview */}
        <div className="relative flex aspect-[4/3] sm:aspect-video w-full items-center justify-center bg-black overflow-hidden">
          {capturedUrl ? (
            capturedType === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={capturedUrl}
                alt="Hasil foto"
                className="h-full w-full object-contain"
              />
            ) : (
              <video
                src={capturedUrl}
                controls
                autoPlay
                playsInline
                className="h-full w-full object-contain"
              />
            )
          ) : error ? (
            <div className="px-6 text-center text-xs leading-relaxed text-red-300">
              {error}
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className={[
                  "h-full w-full object-cover",
                  facing === "user" ? "scale-x-[-1]" : "",
                ].join(" ")}
              />
              {starting && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs text-white/80">
                  Menyiapkan kamera...
                </div>
              )}
            </>
          )}
        </div>

        {/* Controls Footer */}
        <div className="flex flex-col gap-3 bg-[#111b21] px-4 py-4">
          {capturedUrl ? (
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  clearPreview();
                }}
                className="inline-flex items-center gap-2 rounded-full border border-[#2a3942] bg-[#202c33] px-5 py-2.5 text-xs font-semibold text-[#e9edef] transition hover:bg-[#2a3942] cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Ulangi</span>
              </button>
              <button
                type="button"
                onClick={handleUseCapture}
                className="inline-flex items-center gap-2 rounded-full bg-[#00a884] px-6 py-2.5 text-xs font-semibold text-[#111b21] transition hover:bg-[#06cf9c] cursor-pointer"
              >
                <Check className="h-4 w-4" />
                <span>Gunakan {capturedType === "image" ? "Foto" : "Video"}</span>
              </button>
            </div>
          ) : (
            <>
              {/* Mode Toggle */}
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() => setMode("photo")}
                  className={[
                    "inline-flex items-center gap-1.5 rounded-full px-4 py-1 text-xs font-medium transition cursor-pointer disabled:opacity-40",
                    mode === "photo"
                      ? "bg-[#0a332c] text-[#00a884]"
                      : "text-[#8696a0] hover:text-white",
                  ].join(" ")}
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>Foto</span>
                </button>
                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() => setMode("video")}
                  className={[
                    "inline-flex items-center gap-1.5 rounded-full px-4 py-1 text-xs font-medium transition cursor-pointer disabled:opacity-40",
                    mode === "video"
                      ? "bg-[#0a332c] text-[#00a884]"
                      : "text-[#8696a0] hover:text-white",
                  ].join(" ")}
                >
                  <Video className="h-3.5 w-3.5" />
                  <span>Video</span>
                </button>
              </div>

              {/* Shutter Row */}
              <div className="flex items-center justify-between px-6">
                <div className="w-10" />

                {mode === "photo" ? (
                  <button
                    type="button"
                    disabled={Boolean(error) || starting}
                    onClick={handleTakePhoto}
                    title="Ambil Foto"
                    className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-white/20 transition hover:bg-white/35 active:scale-95 disabled:opacity-35 cursor-pointer"
                  >
                    <span className="h-11 w-11 rounded-full bg-white" />
                  </button>
                ) : isRecording ? (
                  <button
                    type="button"
                    onClick={stopRecording}
                    title="Hentikan Rekam"
                    className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-red-400 bg-red-500/20 transition active:scale-95 cursor-pointer"
                  >
                    <Square className="h-6 w-6 fill-red-500 text-red-500 rounded-sm" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(error) || starting}
                    onClick={handleStartRecording}
                    title="Mulai Rekam Video"
                    className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-red-500/20 transition hover:bg-red-500/35 active:scale-95 disabled:opacity-35 cursor-pointer"
                  >
                    <span className="h-11 w-11 rounded-full bg-red-500" />
                  </button>
                )}

                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() =>
                    setFacing((prev) =>
                      prev === "environment" ? "user" : "environment"
                    )
                  }
                  title="Balik Kamera"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-[#202c33] text-[#aebac1] transition hover:bg-[#2a3942] hover:text-white disabled:opacity-35 cursor-pointer"
                >
                  <RefreshCw className="h-4.5 w-4.5" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
