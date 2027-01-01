"use client";

import Image from "next/image";
import { AnimatePresence, motion, type Variants } from "framer-motion";
import {
  Lock,
  ArrowLeft,
  ArrowUpRight,
  ShieldCheck,
  Loader2,
  MessageCircle,
  MessagesSquare,
  Music2,
  ScanFace,
} from "lucide-react";
import { WhatsAppApp } from "@/components/WhatsAppApp";
import { SecondChatApp } from "@/components/SecondChatApp";
import { TikTokApp } from "@/components/TikTokApp";
import { FaceScanModal } from "@/components/FaceScanModal";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";

type Slide = 1 | 2 | 3;

interface BrigadeAppProps {
  initialAuthenticated: boolean;
}

const PIN_LENGTH = 6;

const INDONESIAN_DAYS = [
  "MINGGU",
  "SENIN",
  "SELASA",
  "RABU",
  "KAMIS",
  "JUMAT",
  "SABTU",
];

const INDONESIAN_MONTHS = [
  "JANUARI",
  "FEBRUARI",
  "MARET",
  "APRIL",
  "MEI",
  "JUNI",
  "JULI",
  "AGUSTUS",
  "SEPTEMBER",
  "OKTOBER",
  "NOVEMBER",
  "DESEMBER",
];

type EmbeddedApp = "whatsapp" | "secondchat" | "tiktok" | null;

const APP_SLOTS: Array<{ id: string; label: string; app?: Exclude<EmbeddedApp, null> }> = [
  { id: "slot-1", label: "WhatsApp", app: "whatsapp" },
  { id: "slot-2", label: "SecondChat", app: "secondchat" },
  { id: "slot-3", label: "TikTok", app: "tiktok" },
  { id: "slot-4", label: "APK ICON" },
  { id: "slot-5", label: "APK ICON" },
  { id: "slot-6", label: "APK ICON" },
];

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const EASE_ELEGANT = [0.22, 1, 0.36, 1] as const;

const slide3ItemVariants: Variants = {
  hidden: { opacity: 0, y: 26 },
  visible: (delayIndex: number) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.72,
      delay: 0.12 + delayIndex * 0.08,
      ease: EASE_ELEGANT,
    },
  }),
};

function formatIndonesianClock(now: Date): { time: string; date: string } {
  // Display real-time clock in WIB (Asia/Jakarta) with dot separator like "12.00"
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    weekday: "short",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const dayIndex = weekdayMap[map.weekday] ?? now.getDay();
  const monthIndex = Math.max(0, Number(map.month ?? "1") - 1);
  const hour = map.hour === "24" ? "00" : (map.hour ?? "00");
  const minute = map.minute ?? "00";

  return {
    time: `${hour}.${minute}`,
    date: `${INDONESIAN_DAYS[dayIndex]}, ${map.day} ${INDONESIAN_MONTHS[monthIndex]} ${map.year}`,
  };
}

export function BrigadeApp({ initialAuthenticated }: BrigadeAppProps) {
  const [slide, setSlide] = useState<Slide>(initialAuthenticated ? 3 : 1);
  const [pin, setPin] = useState<string>("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [retryCountdown, setRetryCountdown] = useState(0);
  const [clock, setClock] = useState<{ time: string; date: string }>({
    time: "--.--",
    date: "",
  });
  const [activeApp, setActiveApp] = useState<EmbeddedApp>(null);
  const [faceModalMode, setFaceModalMode] = useState<"verify" | "enroll" | null>(
    null
  );
  const [mobileViewport, setMobileViewport] = useState<{
    height: number;
    offsetTop: number;
  } | null>(null);

  // Lock embedded app height strictly to the visible Android/iOS viewport (including soft keyboard)
  useEffect(() => {
    if (!activeApp || typeof window === "undefined") {
      setMobileViewport(null);
      return;
    }

    const update = () => {
      const vv = window.visualViewport;
      if (vv) {
        setMobileViewport({
          height: Math.round(vv.height),
          offsetTop: Math.round(vv.offsetTop),
        });
      } else {
        setMobileViewport({
          height: window.innerHeight,
          offsetTop: 0,
        });
      }
    };

    update();
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [activeApp]);

  const hiddenInputRef = useRef<HTMLInputElement>(null);
  const installPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [installNotice, setInstallNotice] = useState<string | null>(null);

  // Register lightweight service worker & listen for Android install prompt
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      installPromptRef.current = e as BeforeInstallPromptEvent;
    };

    const onInstalled = () => {
      installPromptRef.current = null;
      setInstallNotice("Pintasan Brigade State berhasil ditambahkan ke beranda!");
      setTimeout(() => setInstallNotice(null), 3500);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const handleInstallShortcut = useCallback(async () => {
    const isStandalone =
      typeof window !== "undefined" &&
      (window.matchMedia("(display-mode: standalone)").matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone ===
          true);

    if (isStandalone) {
      setInstallNotice("Pintasan Brigade State sudah terpasang di beranda.");
      setTimeout(() => setInstallNotice(null), 3200);
      return;
    }

    const promptEvent = installPromptRef.current;
    if (promptEvent) {
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome === "accepted") {
          installPromptRef.current = null;
        }
      } catch {
        setInstallNotice(
          "Ketuk menu titik tiga (⋮) di browser lalu pilih 'Tambahkan ke layar utama'."
        );
        setTimeout(() => setInstallNotice(null), 5000);
      }
      return;
    }

    setInstallNotice(
      "Untuk menambah pintasan: ketuk menu browser (⋮ di Chrome / Bagikan di Safari) → pilih 'Tambahkan ke layar utama'."
    );
    setTimeout(() => setInstallNotice(null), 5500);
  }, []);

  // Live clock for Slide 3
  useEffect(() => {
    const updateClock = () => setClock(formatIndonesianClock(new Date()));
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  // Countdown timer when rate-limited (429)
  useEffect(() => {
    if (retryCountdown <= 0) return;
    const timer = setInterval(() => {
      setRetryCountdown((prev) => {
        if (prev <= 1) {
          setErrorMessage(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [retryCountdown]);

  // Focus hidden input when entering Slide 2
  useEffect(() => {
    if (slide === 2) {
      const id = setTimeout(() => {
        hiddenInputRef.current?.focus({ preventScroll: true });
      }, 300);
      return () => clearTimeout(id);
    }
  }, [slide]);

  const submitPasscode = useCallback(
    async (candidate: string) => {
      if (isVerifying || retryCountdown > 0 || candidate.length !== PIN_LENGTH) {
        return;
      }

      setIsVerifying(true);
      setErrorMessage(null);

      try {
        const res = await fetch("/api/auth/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ passcode: candidate }),
          cache: "no-store",
        });

        if (res.ok) {
          setPin("");
          setErrorMessage(null);
          setSlide(3);
          return;
        }

        if (res.status === 429) {
          const data = (await res.json().catch(() => ({}))) as {
            retryAfter?: number;
          };
          const waitSeconds = data.retryAfter ?? 60;
          setRetryCountdown(waitSeconds);
          setErrorMessage("TOO_MANY_ATTEMPTS");
          setShakeKey((k) => k + 1);
          setPin("");
          return;
        }

        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };

        if (res.status >= 500 || errData.error === "SERVER_MISCONFIGURED") {
          setErrorMessage("ENV BELUM DIKONFIGURASI");
          setShakeKey((k) => k + 1);
          setTimeout(() => {
            setPin("");
            hiddenInputRef.current?.focus({ preventScroll: true });
          }, 480);
          return;
        }

        setErrorMessage("WRONG PASSWORD");
        setShakeKey((k) => k + 1);
        setTimeout(() => {
          setPin("");
          hiddenInputRef.current?.focus({ preventScroll: true });
        }, 480);
      } catch {
        setErrorMessage("CONNECTION ERROR");
        setShakeKey((k) => k + 1);
        setTimeout(() => setPin(""), 480);
      } finally {
        setIsVerifying(false);
      }
    },
    [isVerifying, retryCountdown]
  );

  const handlePinChange = useCallback(
    (rawValue: string) => {
      if (isVerifying || retryCountdown > 0) return;
      const digitsOnly = rawValue.replace(/\D/g, "").slice(0, PIN_LENGTH);
      if (digitsOnly.length > 0 && errorMessage === "WRONG PASSWORD") {
        setErrorMessage(null);
      }
      setPin(digitsOnly);
      if (digitsOnly.length === PIN_LENGTH) {
        void submitPasscode(digitsOnly);
      }
    },
    [errorMessage, isVerifying, retryCountdown, submitPasscode]
  );

  const handlePaste = useCallback(
    (e: ClipboardEvent<HTMLInputElement>) => {
      e.preventDefault();
      const pasted = e.clipboardData.getData("text");
      handlePinChange(pasted);
    },
    [handlePinChange]
  );

  // Global keyboard handler for Slides 1 & 2
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (slide === 1) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setSlide(2);
        }
        return;
      }

      if (slide === 2) {
        if (
          document.activeElement === hiddenInputRef.current ||
          isVerifying ||
          retryCountdown > 0
        ) {
          return;
        }

        if (/^\d$/.test(e.key)) {
          e.preventDefault();
          handlePinChange(pin + e.key);
        } else if (e.key === "Backspace") {
          e.preventDefault();
          handlePinChange(pin.slice(0, -1));
        } else if (e.key === "Escape") {
          e.preventDefault();
          handlePinChange("");
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlePinChange, isVerifying, pin, retryCountdown, slide]);

  const handleSlide1Advance = () => {
    if (slide === 1) {
      setSlide(2);
    }
  };

  const handleSlide1Key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setSlide(2);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setActiveApp(null);
      setPin("");
      setErrorMessage(null);
      setSlide(1);
    }
  };

  const showWrongPassword =
    errorMessage === "WRONG PASSWORD" ||
    errorMessage === "CONNECTION ERROR" ||
    errorMessage === "TOO_MANY_ATTEMPTS" ||
    errorMessage === "ENV BELUM DIKONFIGURASI";

  const promptText =
    errorMessage === "TOO_MANY_ATTEMPTS"
      ? `TERLALU BANYAK PERCOBAAN · ${retryCountdown}S`
      : errorMessage ?? "ENTER THE PASSCODE";

  return (
    <motion.main
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 1.1, ease: EASE_ELEGANT }}
      className="relative min-h-[100dvh] w-full overflow-hidden bg-black text-white select-none"
    >
      {/* Ambient Background Wave matching the PDF aesthetic */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 flex items-center justify-center overflow-hidden"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 1.6, ease: EASE_ELEGANT }}
          className="relative w-[105vw] max-w-[1680px] aspect-[16/7]"
        >
          <Image
            src="/images/bg-wave.png"
            alt=""
            fill
            priority
            sizes="100vw"
            className="object-contain opacity-65 brightness-[0.42] contrast-[1.45] saturate-[1.35]"
          />
        </motion.div>
        {/* Subtle dark vignette for depth */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(circle at 50% 50%, rgba(0,0,0,0) 35%, rgba(0,0,0,0.72) 100%)",
          }}
        />
      </div>

      {/* Top Corner Emblems (Slides 1 & 2) */}
      <AnimatePresence>
        {(slide === 1 || slide === 2) && (
          <motion.header
            key="corner-logos"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.75, delay: 0.15, ease: EASE_ELEGANT }}
            className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between px-6 pt-6 sm:px-10 sm:pt-8 md:px-12 md:pt-10"
          >
            <div className="relative h-14 w-12 sm:h-16 sm:w-14 md:h-[76px] md:w-[64px]">
              <Image
                src="/images/logo-akpol.png"
                alt="Logo Akademi Kepolisian"
                fill
                priority
                sizes="(max-width: 640px) 48px, 64px"
                className="object-contain drop-shadow-[0_2px_12px_rgba(0,0,0,0.7)]"
              />
            </div>
            <div className="relative h-14 w-14 sm:h-16 sm:w-16 md:h-[76px] md:w-[76px]">
              <Image
                src="/images/logo-polri.png"
                alt="Logo Kepolisian Negara Republik Indonesia"
                fill
                priority
                sizes="(max-width: 640px) 56px, 76px"
                className="object-contain drop-shadow-[0_2px_12px_rgba(0,0,0,0.7)]"
              />
            </div>
          </motion.header>
        )}
      </AnimatePresence>

      {/* Slide Content Layer */}
      <AnimatePresence mode="wait">
        {slide === 1 && (
          <motion.section
            key="slide-1"
            role="button"
            tabIndex={0}
            aria-label="Tap anywhere to continue to passcode entry"
            onClick={handleSlide1Advance}
            onKeyDown={handleSlide1Key}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.45, ease: EASE_ELEGANT } }}
            transition={{ duration: 0.9, ease: EASE_ELEGANT }}
            className="relative z-10 flex min-h-screen w-full cursor-pointer flex-col items-center justify-center px-6 focus:outline-none"
          >
            {/* Centered Title */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 1.0, delay: 0.25, ease: EASE_ELEGANT }}
              className="flex flex-col items-center text-center"
            >
              <span className="font-sans text-[1.85rem] font-bold tracking-[0.22em] text-white sm:text-[2.6rem] md:text-[3.35rem] leading-none pl-[0.22em]">
                BRIGADE
              </span>
              <h1 className="font-serif text-[4rem] font-normal tracking-[0.04em] text-white sm:text-[5.5rem] md:text-[7.2rem] leading-[0.95] mt-1">
                STATE
              </h1>
            </motion.div>

            {/* Bottom Prompt (Blinking 0% - 60% opacity) */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.8, delay: 0.85, ease: EASE_ELEGANT }}
              className="fixed inset-x-0 bottom-14 sm:bottom-16 md:bottom-20 flex justify-center px-6"
            >
              <p className="animate-blink-60 font-serif text-xs sm:text-sm md:text-[1.1rem] tracking-[0.28em] text-white uppercase text-center pl-[0.28em]">
                TAP ANYWHERE TO CONTINUE
              </p>
            </motion.div>
          </motion.section>
        )}

        {slide === 2 && (
          <motion.section
            key="slide-2"
            onClick={() => hiddenInputRef.current?.focus({ preventScroll: true })}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, y: -16, transition: { duration: 0.45, ease: EASE_ELEGANT } }}
            transition={{ duration: 0.5, ease: EASE_ELEGANT }}
            className="relative z-10 flex min-h-screen w-full cursor-text flex-col items-center justify-center px-6"
          >
            {/* Animated BRIGADE STATE Header moving upward */}
            <motion.div
              initial={{ opacity: 0, y: 64, scale: 1.08 }}
              animate={{ opacity: 1, y: -28, scale: 1 }}
              transition={{ duration: 0.85, ease: EASE_ELEGANT }}
              className="flex flex-col items-center text-center mb-10 sm:mb-12"
            >
              <span className="font-sans text-[1.6rem] font-bold tracking-[0.22em] text-white sm:text-[2.25rem] md:text-[2.95rem] leading-none pl-[0.22em]">
                BRIGADE
              </span>
              <h1 className="font-serif text-[3.4rem] font-normal tracking-[0.04em] text-white sm:text-[4.8rem] md:text-[6.2rem] leading-[0.95] mt-1">
                STATE
              </h1>
            </motion.div>

            {/* Hidden accessible input for keyboard & mobile numeric keypad */}
            <input
              ref={hiddenInputRef}
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={PIN_LENGTH}
              value={pin}
              onChange={(e) => handlePinChange(e.target.value)}
              onPaste={handlePaste}
              aria-label="Enter 6-digit passcode"
              className="sr-only"
              disabled={isVerifying || retryCountdown > 0}
            />

            {/* 6 Staggered Glassmorphic PIN Slots */}
            <motion.div
              key={shakeKey}
              animate={
                shakeKey > 0
                  ? { x: [0, -10, 10, -7, 7, -3, 3, 0] }
                  : { x: 0 }
              }
              transition={{ duration: 0.42, ease: "easeInOut" }}
              className="flex items-center justify-center gap-2.5 sm:gap-3.5 md:gap-4"
            >
              {Array.from({ length: PIN_LENGTH }).map((_, index) => {
                const isFilled = index < pin.length;
                const isActive =
                  index === pin.length && !isVerifying && retryCountdown === 0;

                return (
                  <motion.div
                    key={index}
                    initial={{ opacity: 0, y: 28, scale: 0.92 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{
                      duration: 0.55,
                      delay: 0.32 + index * 0.085,
                      ease: EASE_ELEGANT,
                    }}
                    className={[
                      "relative flex h-12 w-12 sm:h-16 sm:w-16 md:h-[78px] md:w-[74px] items-center justify-center rounded-[14px] sm:rounded-[18px] md:rounded-[22px] backdrop-blur-md transition-colors duration-200 border",
                      showWrongPassword && isFilled
                        ? "bg-red-500/35 border-red-400/50"
                        : isActive
                        ? "bg-white/40 border-white/50 shadow-[0_0_24px_rgba(255,255,255,0.12)]"
                        : "bg-white/30 border-white/15",
                    ].join(" ")}
                  >
                    <AnimatePresence mode="wait">
                      {isFilled && (
                        <motion.span
                          key="dot"
                          initial={{ scale: 0, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0, opacity: 0 }}
                          transition={{ duration: 0.16, ease: EASE_ELEGANT }}
                          className="h-3 w-3 sm:h-3.5 sm:w-3.5 md:h-4 md:w-4 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.65)]"
                        />
                      )}
                    </AnimatePresence>
                  </motion.div>
                );
              })}
            </motion.div>

            {/* Verifying Indicator */}
            <div className="mt-5 h-5 flex items-center justify-center">
              {isVerifying && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 0.7 }}
                  className="flex items-center gap-2 text-xs tracking-[0.2em] text-white/80 uppercase font-sans"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>VERIFYING</span>
                </motion.div>
              )}
            </div>

            {/* Optional Face Recognition Login Button */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.85, ease: EASE_ELEGANT }}
              className="mt-3"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFaceModalMode("verify");
                }}
                className="group inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-2 text-[11px] font-sans font-medium tracking-[0.16em] text-white/85 uppercase backdrop-blur-md transition hover:border-white/45 hover:bg-white/20 hover:text-white active:scale-95 cursor-pointer"
              >
                <ScanFace className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
                <span>Scan Wajah</span>
              </button>
            </motion.div>

            {/* Bottom Prompt (Blinking 0% - 60% opacity, replaced by WRONG PASSWORD on error) */}
            <div className="fixed inset-x-0 bottom-14 sm:bottom-16 md:bottom-20 flex justify-center px-6">
              <AnimatePresence mode="wait">
                <motion.div
                  key={promptText}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.3, ease: EASE_ELEGANT }}
                >
                  <p
                    className={[
                      "animate-blink-60 font-serif text-xs sm:text-sm md:text-[1.1rem] tracking-[0.28em] uppercase text-center pl-[0.28em]",
                      showWrongPassword ? "text-red-400" : "text-white",
                    ].join(" ")}
                  >
                    {promptText}
                  </p>
                </motion.div>
              </AnimatePresence>
            </div>
          </motion.section>
        )}

        {slide === 3 && (
          <motion.section
            key="slide-3"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.35 } }}
            transition={{ duration: 0.5, ease: EASE_ELEGANT }}
            style={
              activeApp && mobileViewport
                ? {
                    height: `${mobileViewport.height}px`,
                    top: `${mobileViewport.offsetTop}px`,
                  }
                : undefined
            }
            className={[
              "z-10 flex w-full flex-col justify-between overflow-hidden",
              activeApp
                ? "fixed inset-x-0 top-0 h-[100dvh] px-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-7 sm:py-6 md:px-12 md:py-8 bg-black sm:bg-transparent"
                : "relative min-h-[100dvh] px-6 py-8 sm:px-10 sm:py-10 md:px-16 md:py-12",
            ].join(" ")}
          >
            {/* Header Bar (adapts to mockup when an app is open inside Brigade State) */}
            {activeApp ? (
              <motion.header
                key="embedded-header"
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, ease: EASE_ELEGANT }}
                className="flex w-full shrink-0 items-center justify-between px-1.5 pt-0.5 pb-2.5 sm:px-0 sm:pt-0 sm:pb-5 bg-transparent"
              >
                <h1 className="font-sans text-sm sm:text-2xl md:text-[1.95rem] font-bold tracking-[0.08em] text-white uppercase">
                  BRIGADE STATE
                </h1>

                <div className="flex items-center gap-2.5 sm:gap-5">
                  <span className="font-sans text-sm sm:text-2xl md:text-[1.95rem] font-bold tracking-[-0.02em] text-white tabular-nums">
                    {clock.time}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveApp(null)}
                    aria-label="Kembali ke Beranda Brigade State"
                    className="group inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 sm:px-3.5 sm:py-1.5 text-[11px] sm:text-xs font-sans font-semibold tracking-[0.06em] text-white uppercase backdrop-blur-md transition hover:border-white/45 hover:bg-white/20 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
                    <span>Kembali</span>
                  </button>
                </div>
              </motion.header>
            ) : (
              <motion.header
                key="home-header"
                custom={0}
                variants={slide3ItemVariants}
                initial="hidden"
                animate="visible"
                className="relative flex w-full items-center justify-center pt-2"
              >
                <button
                  type="button"
                  onClick={() => void handleInstallShortcut()}
                  title="Ketuk untuk menambahkan pintasan ke beranda Android"
                  className="font-sans text-lg sm:text-xl md:text-[1.65rem] font-bold tracking-[0.14em] text-white uppercase pl-[0.14em] transition-opacity duration-200 hover:opacity-80 active:scale-[0.98] cursor-pointer focus:outline-none"
                >
                  BRIGADE STATE
                </button>

                {/* Minimalist Face ID Enroll & Security Lock Buttons */}
                <div className="absolute right-0 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFaceModalMode("enroll")}
                    title="Daftar / Kelola Face ID"
                    aria-label="Daftar atau kelola Face ID"
                    className="group inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-2 text-[11px] font-sans font-medium tracking-[0.1em] text-white/70 uppercase backdrop-blur-md transition-all duration-300 hover:border-white/35 hover:bg-white/15 hover:text-white cursor-pointer"
                  >
                    <ScanFace className="h-3.5 w-3.5 transition-transform duration-300 group-hover:scale-105" />
                    <span className="hidden sm:inline">FACE ID</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    title="Kunci & Keluar"
                    aria-label="Kunci sesi dan keluar"
                    className="group inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-2 text-[11px] font-sans font-medium tracking-[0.12em] text-white/70 uppercase backdrop-blur-md transition-all duration-300 hover:border-white/35 hover:bg-white/15 hover:text-white cursor-pointer"
                  >
                    <Lock className="h-3.5 w-3.5 transition-transform duration-300 group-hover:scale-105" />
                    <span className="hidden sm:inline">LOCK</span>
                  </button>
                </div>
              </motion.header>
            )}

            {/* Main Content: either Embedded App Window OR 2x3 Home Grid */}
            <AnimatePresence mode="wait">
              {activeApp ? (
                <motion.div
                  key={`embedded-${activeApp}`}
                  initial={{ opacity: 0, y: 18, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 14, scale: 0.985 }}
                  transition={{ duration: 0.4, ease: EASE_ELEGANT }}
                  className="relative flex flex-1 min-h-0 w-full flex-col overflow-hidden rounded-[18px] sm:rounded-[26px] border-[3px] sm:border-[8px] border-[#2c2c2e]/85 bg-[#111b21] shadow-[0_20px_60px_rgba(0,0,0,0.8)] sm:shadow-[0_28px_90px_rgba(0,0,0,0.85)]"
                >
                  {activeApp === "whatsapp" ? (
                    <WhatsAppApp
                      embedded
                      onBack={() => setActiveApp(null)}
                    />
                  ) : activeApp === "secondchat" ? (
                    <SecondChatApp embedded />
                  ) : (
                    <TikTokApp embedded />
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="home-grid"
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.35, ease: EASE_ELEGANT }}
                  className="mx-auto my-auto flex w-full max-w-[1220px] flex-col-reverse items-center justify-between gap-12 py-10 lg:flex-row lg:gap-16"
                >
                  {/* Left: 2x3 APK Icon Grid */}
                  <div className="grid grid-cols-3 gap-4 sm:gap-7 md:gap-9 lg:gap-10">
                    {APP_SLOTS.map((slot, idx) => {
                      const isWhatsApp = slot.id === "slot-1";
                      const isSecondChat = slot.id === "slot-2";
                      const isTikTok = slot.id === "slot-3";

                      const tileClass = isWhatsApp
                        ? "group relative flex h-24 w-24 sm:h-28 sm:w-28 md:h-[126px] md:w-[126px] flex-col items-center justify-center rounded-[20px] sm:rounded-[26px] bg-gradient-to-br from-[#25D366] to-[#128C7E] text-white shadow-[0_12px_36px_rgba(37,211,102,0.28)] backdrop-blur-sm transition-shadow duration-300 hover:shadow-[0_18px_48px_rgba(37,211,102,0.42)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                        : isSecondChat
                        ? "group relative flex h-24 w-24 sm:h-28 sm:w-28 md:h-[126px] md:w-[126px] flex-col items-center justify-center rounded-[20px] sm:rounded-[26px] bg-gradient-to-br from-[#00a884] via-[#007a63] to-[#005c4b] text-white shadow-[0_12px_36px_rgba(0,168,132,0.28)] backdrop-blur-sm transition-shadow duration-300 hover:shadow-[0_18px_48px_rgba(0,168,132,0.45)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                        : isTikTok
                        ? "group relative flex h-24 w-24 sm:h-28 sm:w-28 md:h-[126px] md:w-[126px] flex-col items-center justify-center rounded-[20px] sm:rounded-[26px] bg-[#0a0a0c] border border-white/15 text-white shadow-[4px_4px_0_rgba(254,44,85,0.45),-3px_-3px_0_rgba(37,244,238,0.4),0_12px_36px_rgba(0,0,0,0.65)] transition-all duration-300 hover:shadow-[5px_5px_0_rgba(254,44,85,0.75),-4px_-4px_0_rgba(37,244,238,0.65),0_18px_48px_rgba(0,0,0,0.85)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                        : "group relative flex h-24 w-24 sm:h-28 sm:w-28 md:h-[126px] md:w-[126px] flex-col items-center justify-center rounded-[20px] sm:rounded-[26px] bg-[#c7c7c7]/95 text-black shadow-[0_12px_36px_rgba(0,0,0,0.45)] backdrop-blur-sm transition-shadow duration-300 hover:bg-white hover:shadow-[0_18px_48px_rgba(255,255,255,0.14)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80";

                      const inner = isWhatsApp ? (
                        <>
                          <MessageCircle className="h-9 w-9 sm:h-10 sm:w-10 md:h-11 md:w-11 fill-white/15 stroke-[1.9] transition-transform duration-300 group-hover:scale-105" />
                          <span className="mt-1.5 font-sans text-[11px] sm:text-xs font-semibold tracking-[0.04em] text-white">
                            {slot.label}
                          </span>
                        </>
                      ) : isSecondChat ? (
                        <>
                          <MessagesSquare className="h-9 w-9 sm:h-10 sm:w-10 md:h-11 md:w-11 stroke-[1.85] transition-transform duration-300 group-hover:scale-105" />
                          <span className="mt-1.5 font-sans text-[10.5px] sm:text-[11.5px] font-semibold tracking-[0.02em] text-white">
                            {slot.label}
                          </span>
                        </>
                      ) : isTikTok ? (
                        <>
                          <Music2 className="h-9 w-9 sm:h-10 sm:w-10 md:h-11 md:w-11 stroke-[2.1] drop-shadow-[2px_2px_0_#FE2C55] transition-transform duration-300 group-hover:scale-105" />
                          <span className="mt-1.5 font-sans text-[11px] sm:text-xs font-semibold tracking-[0.04em] text-white">
                            {slot.label}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="font-sans text-[11px] sm:text-xs font-medium tracking-[0.06em] text-black/85">
                            {slot.label}
                          </span>
                          <ArrowUpRight className="mt-1 h-3.5 w-3.5 text-black/0 transition-all duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-black/60" />
                        </>
                      );

                      return (
                        <motion.div
                          key={slot.id}
                          custom={1 + idx}
                          variants={slide3ItemVariants}
                          initial="hidden"
                          animate="visible"
                          whileHover={{ y: -6, scale: 1.03 }}
                          whileTap={{ scale: 0.97 }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (slot.app) setActiveApp(slot.app);
                            }}
                            className={tileClass}
                          >
                            {inner}
                          </button>
                        </motion.div>
                      );
                    })}
                  </div>

                  {/* Right: Live Clock & Indonesian Date */}
                  <div className="flex flex-col items-center text-center lg:items-center lg:pr-4">
                    <motion.div
                      custom={7}
                      variants={slide3ItemVariants}
                      initial="hidden"
                      animate="visible"
                      className="font-sans text-[4.4rem] sm:text-[6.2rem] md:text-[7.5rem] lg:text-[8.4rem] font-bold leading-none tracking-[-0.03em] text-white tabular-nums drop-shadow-[0_4px_24px_rgba(0,0,0,0.35)]"
                    >
                      {clock.time}
                    </motion.div>
                    <motion.div
                      custom={8}
                      variants={slide3ItemVariants}
                      initial="hidden"
                      animate="visible"
                      className="mt-3 sm:mt-4 font-sans text-xs sm:text-sm md:text-[1.15rem] font-bold tracking-[0.12em] text-white uppercase"
                    >
                      {clock.date || "\u00A0"}
                    </motion.div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Install Shortcut Notice Toast */}
            <AnimatePresence>
              {installNotice && !activeApp && (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  transition={{ duration: 0.25 }}
                  onClick={() => setInstallNotice(null)}
                  className="fixed inset-x-4 bottom-12 z-40 mx-auto max-w-sm rounded-2xl border border-white/20 bg-[#18181b]/95 px-4 py-3 text-center text-xs leading-relaxed text-white shadow-2xl backdrop-blur-md cursor-pointer"
                >
                  {installNotice}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Subtle Bottom Security Status (hidden when app fills viewport) */}
            {!activeApp && (
              <motion.footer
                custom={9}
                variants={slide3ItemVariants}
                initial="hidden"
                animate="visible"
                className="flex w-full items-center justify-center gap-2 text-[10px] sm:text-[11px] font-sans tracking-[0.2em] text-white/35 uppercase"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-white/40" />
                <span>SECURED SESSION · WIB</span>
              </motion.footer>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* Lightweight Face Recognition Login / Enroll Modal */}
      <FaceScanModal
        open={faceModalMode !== null}
        mode={faceModalMode ?? "verify"}
        onClose={() => setFaceModalMode(null)}
        onSuccess={() => {
          if (faceModalMode === "verify") {
            setPin("");
            setErrorMessage(null);
            setSlide(3);
          }
        }}
      />
    </motion.main>
  );
}
