"use client";

import { motion, AnimatePresence } from "framer-motion";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  ScanFace,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

type FaceApiModule = typeof import("@vladmandic/face-api");

let cachedFaceApi: FaceApiModule | null = null;
let modelsLoadedPromise: Promise<FaceApiModule> | null = null;

async function loadLightweightFaceModels(): Promise<FaceApiModule> {
  if (cachedFaceApi && modelsLoadedPromise) {
    await modelsLoadedPromise;
    return cachedFaceApi;
  }

  modelsLoadedPromise = (async () => {
    const faceapi = await import("@vladmandic/face-api");
    const modelUrl = "/models";
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri(modelUrl),
      faceapi.nets.faceRecognitionNet.loadFromUri(modelUrl),
    ]);
    cachedFaceApi = faceapi;
    return faceapi;
  })();

  try {
    return await modelsLoadedPromise;
  } catch (err) {
    modelsLoadedPromise = null;
    throw err;
  }
}

interface FaceScanModalProps {
  open: boolean;
  mode: "verify" | "enroll";
  onClose: () => void;
  onSuccess: () => void;
}

export function FaceScanModal({
  open,
  mode,
  onClose,
  onSuccess,
}: FaceScanModalProps) {
  const [status, setStatus] = useState<
    "pin_gate" | "loading" | "ready" | "scanning" | "success" | "error" | "not_enrolled"
  >(mode === "enroll" ? "pin_gate" : "loading");
  const [message, setMessage] = useState(
    mode === "enroll"
      ? "Masukkan PIN 6 digit Brigade State untuk mendaftarkan atau mengelola Face ID."
      : "Menyiapkan model ringan..."
  );
  const [enrolledCount, setEnrolledCount] = useState(0);
  const [busy, setBusy] = useState(false);

  // PIN confirmation state for enroll/delete
  const [pinInput, setPinInput] = useState("");
  const [confirmedPin, setConfirmedPin] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const autoScanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const scanningLockRef = useRef(false);
  const activeSessionRef = useRef(false);

  // Keep latest callbacks in refs so parent re-renders (e.g. 1s clock tick)
  // NEVER restart the camera!
  const onSuccessRef = useRef(onSuccess);
  const onCloseRef = useRef(onClose);
  const confirmedPinRef = useRef<string | null>(null);

  useEffect(() => {
    onSuccessRef.current = onSuccess;
  }, [onSuccess]);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    confirmedPinRef.current = confirmedPin;
  }, [confirmedPin]);

  const stopEverything = useCallback(() => {
    if (autoScanTimerRef.current) {
      clearInterval(autoScanTimerRef.current);
      autoScanTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    scanningLockRef.current = false;
  }, []);

  const extractDescriptor = useCallback(async (): Promise<number[] | null> => {
    const video = videoRef.current;
    const faceapi = cachedFaceApi;
    if (!video || !faceapi || video.readyState < 2) return null;

    const detection = await faceapi
      .detectSingleFace(
        video,
        new faceapi.TinyFaceDetectorOptions({
          inputSize: 224,
          scoreThreshold: 0.5,
        })
      )
      .withFaceLandmarks(true)
      .withFaceDescriptor();

    if (!detection) return null;
    return Array.from(detection.descriptor);
  }, []);

  const runVerifyAttempt = useCallback(async () => {
    if (scanningLockRef.current || !activeSessionRef.current) return;
    scanningLockRef.current = true;
    try {
      const descriptor = await extractDescriptor();
      if (!descriptor || !activeSessionRef.current) {
        scanningLockRef.current = false;
        return;
      }

      if (autoScanTimerRef.current) {
        clearInterval(autoScanTimerRef.current);
        autoScanTimerRef.current = null;
      }

      setStatus("scanning");
      setMessage("Memverifikasi wajah...");

      const res = await fetch("/api/auth/face/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ descriptor }),
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));

      if (!activeSessionRef.current) return;

      if (res.ok && data.ok) {
        setStatus("success");
        setMessage("Wajah dikenali! Membuka...");
        stopEverything();
        setTimeout(() => {
          onSuccessRef.current();
          onCloseRef.current();
        }, 650);
        return;
      }

      if (data.code === "NOT_ENROLLED") {
        setStatus("not_enrolled");
        setMessage(
          "Belum ada wajah terdaftar. Login dengan PIN lalu tekan tombol Face ID di beranda untuk mendaftarkan wajah."
        );
        stopEverything();
        return;
      }

      setStatus("error");
      setMessage(
        data.error ?? "Wajah tidak cocok. Posisikan wajah di tengah frame."
      );
      scanningLockRef.current = false;
    } catch {
      scanningLockRef.current = false;
      if (!activeSessionRef.current) return;
      setStatus("error");
      setMessage("Gagal memverifikasi wajah. Coba lagi.");
    }
  }, [extractDescriptor, stopEverything]);

  const startCameraAndModels = useCallback(
    async (targetMode: "verify" | "enroll") => {
      stopEverything();
      setStatus("loading");
      setMessage("Menyiapkan kamera & model ringan...");

      try {
        const statusRes = await fetch("/api/auth/face/status", {
          cache: "no-store",
        });
        const statusData = await statusRes.json().catch(() => ({}));
        const isEnrolled = Boolean(statusData.enrolled);
        setEnrolledCount(Number(statusData.count ?? 0));

        if (!activeSessionRef.current) return;

        if (targetMode === "verify" && !isEnrolled) {
          setStatus("not_enrolled");
          setMessage(
            "Belum ada wajah terdaftar. Login dengan PIN 6 digit lalu ketuk tombol Face ID di beranda untuk mendaftarkan wajah."
          );
          return;
        }

        if (
          typeof navigator === "undefined" ||
          !navigator.mediaDevices ||
          !navigator.mediaDevices.getUserMedia
        ) {
          setStatus("error");
          setMessage(
            "Browser tidak mendukung kamera. Gunakan HTTPS di Chrome/Safari."
          );
          return;
        }

        const [stream] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: "user" },
              width: { ideal: 320 },
              height: { ideal: 320 },
            },
            audio: false,
          }),
          loadLightweightFaceModels(),
        ]);

        if (!activeSessionRef.current) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        setStatus("ready");
        setMessage(
          targetMode === "verify"
            ? "Arahkan wajah ke dalam lingkaran..."
            : "Arahkan wajah lurus ke kamera, lalu ketuk Daftarkan Wajah."
        );

        if (targetMode === "verify") {
          autoScanTimerRef.current = setInterval(() => {
            void runVerifyAttempt();
          }, 700);
        }
      } catch {
        if (!activeSessionRef.current) return;
        setStatus("error");
        setMessage(
          "Izin kamera ditolak atau gagal memuat model wajah. Pastikan akses kamera diizinkan."
        );
      }
    },
    [runVerifyAttempt, stopEverything]
  );

  // Only start/stop when `open` or `mode` actually changes (immune to parent 1s clock ticks!)
  useEffect(() => {
    if (!open) {
      activeSessionRef.current = false;
      stopEverything();
      setPinInput("");
      setConfirmedPin(null);
      setPinError(null);
      return;
    }

    activeSessionRef.current = true;
    setPinInput("");
    setConfirmedPin(null);
    setPinError(null);
    setBusy(false);

    if (mode === "enroll") {
      setStatus("pin_gate");
      setMessage(
        "Masukkan PIN 6 digit Brigade State untuk mendaftarkan atau mengelola Face ID."
      );
    } else {
      void startCameraAndModels("verify");
    }

    return () => {
      activeSessionRef.current = false;
      stopEverything();
    };
  }, [open, mode, startCameraAndModels, stopEverything]);

  const handleConfirmPinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.trim();
    if (!/^\d{6}$/.test(cleaned)) {
      setPinError("PIN wajib 6 digit angka.");
      return;
    }
    setBusy(true);
    setPinError(null);
    try {
      const res = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode: cleaned }),
        cache: "no-store",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setPinError(
          res.status === 429
            ? `Terlalu banyak percobaan. Tunggu ${data.retryAfter ?? 60} detik.`
            : "PIN Brigade State salah."
        );
        setPinInput("");
        return;
      }
      setConfirmedPin(cleaned);
      setPinInput("");
      void startCameraAndModels("enroll");
    } catch {
      setPinError("Koneksi terputus. Coba lagi.");
    } finally {
      setBusy(false);
    }
  };

  const handleEnrollCapture = async () => {
    if (busy || !confirmedPinRef.current) return;
    setBusy(true);
    setStatus("scanning");
    setMessage("Merekam pola wajah (tanpa menyimpan foto)...");
    try {
      const descriptor = await extractDescriptor();
      if (!descriptor) {
        setStatus("ready");
        setMessage(
          "Wajah belum terdeteksi. Hadap lurus ke kamera & pastikan cukup cahaya."
        );
        return;
      }

      const res = await fetch("/api/auth/face/enroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          descriptor,
          pin: confirmedPinRef.current,
        }),
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.ok) {
        setStatus("error");
        setMessage(data.error ?? "Gagal mendaftarkan wajah.");
        return;
      }

      setEnrolledCount(Number(data.count ?? 1));
      setStatus("success");
      setMessage(
        `Wajah berhasil didaftarkan (${data.count ?? 1}/3 sampel terenkripsi)!`
      );
      stopEverything();
      setTimeout(() => {
        if (activeSessionRef.current) {
          onSuccessRef.current();
          onCloseRef.current();
        }
      }, 900);
    } catch {
      setStatus("error");
      setMessage("Terjadi kesalahan saat menyimpan data wajah.");
    } finally {
      setBusy(false);
    }
  };

  const handleClearFaces = async () => {
    if (busy || !confirmedPinRef.current) return;
    setBusy(true);
    try {
      const res = await fetch("/api/auth/face/enroll", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: confirmedPinRef.current }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setStatus("error");
        setMessage(data.error ?? "Gagal menghapus data wajah.");
        return;
      }
      setEnrolledCount(0);
      setStatus("ready");
      setMessage("Data wajah lama dihapus. Arahkan wajah lalu tekan Daftarkan.");
    } finally {
      setBusy(false);
    }
  };

  const handleClose = () => {
    activeSessionRef.current = false;
    stopEverything();
    onCloseRef.current();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={handleClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-xs sm:max-w-sm rounded-3xl border border-white/15 bg-[#0c0d10]/95 p-6 text-center shadow-2xl"
          >
            <button
              type="button"
              onClick={handleClose}
              aria-label="Tutup scan wajah"
              className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-white/60 transition hover:bg-white/15 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex flex-col items-center">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-sans font-semibold tracking-[0.22em] text-white/50 uppercase">
                <ScanFace className="h-3.5 w-3.5 text-white/75" />
                {mode === "verify" ? "FACE LOGIN" : "DAFTAR FACE ID"}
              </span>

              {status === "pin_gate" ? (
                <form
                  onSubmit={handleConfirmPinSubmit}
                  className="mt-6 flex w-full flex-col items-center gap-4"
                >
                  <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/20 bg-white/5 text-white/85">
                    <KeyRound className="h-7 w-7" />
                  </div>
                  <p className="text-xs leading-relaxed text-white/70">
                    {message}
                  </p>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    autoFocus
                    placeholder="••••••"
                    value={pinInput}
                    onChange={(e) => {
                      setPinInput(e.target.value.replace(/\D/g, "").slice(0, 6));
                      if (pinError) setPinError(null);
                    }}
                    className="w-full rounded-2xl border border-white/20 bg-white/10 px-4 py-3 text-center font-sans text-lg tracking-[0.45em] text-white placeholder-white/30 outline-none focus:border-white/55"
                  />
                  {pinError && (
                    <p className="text-xs text-red-400">{pinError}</p>
                  )}
                  <button
                    type="submit"
                    disabled={busy || pinInput.length !== 6}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-white py-2.5 text-xs font-semibold tracking-wide text-black transition hover:bg-white/90 disabled:opacity-40 cursor-pointer"
                  >
                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Verifikasi PIN & Buka Kamera</span>
                  </button>
                </form>
              ) : (
                <>
                  {/* Circular Scanner Viewport */}
                  <div
                    className={[
                      "relative mt-5 flex h-52 w-52 items-center justify-center overflow-hidden rounded-full border-2 bg-black transition-colors duration-300",
                      status === "success"
                        ? "border-emerald-400 shadow-[0_0_32px_rgba(52,211,153,0.4)]"
                        : status === "error"
                        ? "border-red-400/80 shadow-[0_0_24px_rgba(248,113,113,0.28)]"
                        : status === "scanning" || status === "ready"
                        ? "border-white/55 shadow-[0_0_28px_rgba(255,255,255,0.12)]"
                        : "border-white/20",
                    ].join(" ")}
                  >
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className={[
                        "h-full w-full object-cover scale-x-[-1]",
                        status === "not_enrolled" ? "hidden" : "",
                      ].join(" ")}
                    />

                    {status === "loading" && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/65">
                        <Loader2 className="h-7 w-7 animate-spin text-white/80" />
                      </div>
                    )}

                    {status === "success" && (
                      <div className="absolute inset-0 flex items-center justify-center bg-emerald-500/25 backdrop-blur-[2px]">
                        <CheckCircle2 className="h-14 w-14 text-emerald-400" />
                      </div>
                    )}

                    {status === "not_enrolled" && (
                      <ScanFace className="h-14 w-14 text-white/30" />
                    )}

                    {status === "ready" && mode === "verify" && (
                      <motion.div
                        initial={{ y: -90 }}
                        animate={{ y: 90 }}
                        transition={{
                          repeat: Infinity,
                          repeatType: "reverse",
                          duration: 1.8,
                          ease: "easeInOut",
                        }}
                        className="pointer-events-none absolute inset-x-4 h-[2px] bg-gradient-to-r from-transparent via-white/75 to-transparent"
                      />
                    )}
                  </div>

                  <p
                    className={[
                      "mt-5 min-h-[38px] text-xs leading-relaxed font-sans",
                      status === "success"
                        ? "text-emerald-300"
                        : status === "error"
                        ? "text-red-300"
                        : "text-white/70",
                    ].join(" ")}
                  >
                    {message}
                  </p>

                  <div className="mt-4 flex w-full flex-col gap-2">
                    {mode === "enroll" &&
                      (status === "ready" || status === "error") && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleEnrollCapture()}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-white py-2.5 text-xs font-semibold tracking-wide text-black transition hover:bg-white/90 disabled:opacity-50 cursor-pointer"
                        >
                          {busy && (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          )}
                          <span>Daftarkan Wajah ({enrolledCount}/3)</span>
                        </button>
                      )}

                    {mode === "enroll" && enrolledCount > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleClearFaces()}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-red-400/30 bg-red-500/10 py-2 text-[11px] font-medium text-red-300 transition hover:bg-red-500/20 disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Hapus Data Wajah</span>
                      </button>
                    )}

                    {mode === "verify" && status === "error" && (
                      <button
                        type="button"
                        onClick={() => void startCameraAndModels("verify")}
                        className="w-full rounded-full bg-white/15 py-2.5 text-xs font-semibold text-white transition hover:bg-white/25 cursor-pointer"
                      >
                        Coba Scan Ulang
                      </button>
                    )}

                    {status === "not_enrolled" && (
                      <button
                        type="button"
                        onClick={handleClose}
                        className="w-full rounded-full bg-white/15 py-2.5 text-xs font-semibold text-white transition hover:bg-white/25 cursor-pointer"
                      >
                        Kembali ke PIN
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
