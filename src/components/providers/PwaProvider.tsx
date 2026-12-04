"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Share, X } from "lucide-react";

const DISMISS_STORAGE_KEY = "dama_crm_ios_pwa_banner_dismissed_at";
const DISMISS_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

function isIosSafariNotStandalone(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }

  const ua = navigator.userAgent || "";

  // Detect iPhone / iPad / iPod (including iPadOS desktop UA)
  const isIosDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  if (!isIosDevice) return false;

  // Exclude Telegram Mini App WebView
  const tgInitData = (
    window as Window & { Telegram?: { WebApp?: { initData?: string } } }
  ).Telegram?.WebApp?.initData;
  if (tgInitData || /Telegram/i.test(ua)) {
    return false;
  }

  // Exclude non-Safari browsers on iOS (Chrome, Firefox, Edge, Opera, Yandex, Instagram/FB in-app)
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser|FBAN|FBAV|Instagram|Line\//i.test(
    ua
  );
  const isSafari = /Safari/i.test(ua) && /AppleWebKit/i.test(ua);
  if (!isSafari || isOtherIosBrowser) {
    return false;
  }

  // Check if already launched as standalone PWA
  const navWithStandalone = navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    navWithStandalone.standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches;

  return !isStandalone;
}

export function PwaProvider() {
  const pathname = usePathname();
  const [showIosBanner, setShowIosBanner] = useState(false);

  const isAuthPage =
    pathname?.startsWith("/login") ||
    pathname?.startsWith("/forgot-password") ||
    pathname?.startsWith("/reset-password");

  // Register Service Worker
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    const isSecureContext =
      window.location.protocol === "https:" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";

    if (!isSecureContext) return;

    const registerSw = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch((err) => {
          console.warn("Service Worker registration failed:", err);
        });
    };

    if (document.readyState === "complete") {
      registerSw();
    } else {
      window.addEventListener("load", registerSw, { once: true });
      return () => window.removeEventListener("load", registerSw);
    }
  }, []);

  // Determine whether to show iOS Safari install prompt banner
  useEffect(() => {
    if (!isIosSafariNotStandalone()) return;

    try {
      const dismissedAtRaw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
      if (dismissedAtRaw) {
        const dismissedAt = Number(dismissedAtRaw);
        if (!Number.isNaN(dismissedAt) && Date.now() - dismissedAt < DISMISS_TTL_MS) {
          return;
        }
      }
    } catch {
      // Ignore storage access errors in private browsing
    }

    const timer = window.setTimeout(() => {
      setShowIosBanner(true);
    }, 1200);

    return () => window.clearTimeout(timer);
  }, []);

  const handleDismiss = () => {
    setShowIosBanner(false);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
  };

  if (!showIosBanner) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`ios-install-banner md:hidden fixed left-3 right-3 z-30 animate-in slide-in-from-bottom-4 fade-in duration-300 ${
        isAuthPage
          ? "bottom-[max(1rem,env(safe-area-inset-bottom,0px))]"
          : "bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))]"
      }`}
    >
      <div className="bg-slate-900/95 backdrop-blur-md text-white rounded-2xl shadow-xl border border-slate-700/80 px-3 py-2.5 flex items-center gap-2.5">
        <img
          src="/apple-touch-icon.png"
          alt="DAMA CRM"
          width={36}
          height={36}
          className="w-9 h-9 rounded-xl shrink-0 border border-white/15 shadow-xs"
        />

        <p className="flex-1 text-[12px] leading-snug text-slate-100">
          Чтобы установить CRM как приложение, нажмите{" "}
          <span className="inline-flex items-center gap-0.5 font-semibold text-sky-300 align-baseline">
            «Поделиться»
            <Share className="w-3.5 h-3.5 inline -mt-0.5 shrink-0" />
          </span>{" "}
          внизу экрана и выберите{" "}
          <span className="font-semibold text-white">«На экран Домой»</span>.
        </p>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Скрыть подсказку"
          className="min-w-[44px] min-h-[44px] -mr-1.5 flex items-center justify-center rounded-xl text-slate-400 hover:text-white active:bg-slate-800 transition-colors shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
