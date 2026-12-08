"use client";

import { useEffect } from "react";

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        ready: () => void;
        expand: () => void;
        close?: () => void;
        enableClosingConfirmation?: () => void;
        disableVerticalSwipes?: () => void;
        onEvent?: (eventType: string, callback: () => void) => void;
        offEvent?: (eventType: string, callback: () => void) => void;
        viewportHeight?: number;
        viewportStableHeight?: number;
        isExpanded?: boolean;
        initData?: string;
        initDataUnsafe?: Record<string, unknown>;
      };
    };
  }
}

export function TelegramWebAppInit() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    const tg = window.Telegram?.WebApp;
    let baseHeight = window.innerHeight;

    const updateViewportMetrics = () => {
      const vv = window.visualViewport;
      const vvHeight = vv ? vv.height : window.innerHeight;
      const tgHeight =
        tg && typeof tg.viewportHeight === "number" && tg.viewportHeight > 0
          ? tg.viewportHeight
          : window.innerHeight;

      const activeHeight = Math.min(vvHeight, tgHeight, window.innerHeight);
      if (activeHeight > baseHeight) {
        baseHeight = activeHeight;
      }

      document.documentElement.style.setProperty(
        "--app-height",
        `${Math.round(activeHeight)}px`
      );

      const activeTag = document.activeElement?.tagName;
      const hasInputFocus =
        activeTag === "INPUT" ||
        activeTag === "TEXTAREA" ||
        activeTag === "SELECT";

      const isKeyboardOpen =
        activeHeight < baseHeight * 0.78 ||
        (hasInputFocus && activeHeight < baseHeight - 100);

      document.body.classList.toggle("is-keyboard-open", isKeyboardOpen);

      if (window.scrollX !== 0 || (isKeyboardOpen && tg)) {
        window.scrollTo(0, 0);
      }
    };

    if (tg) {
      try {
        tg.ready();
        tg.expand();
        if (typeof tg.enableClosingConfirmation === "function") {
          tg.enableClosingConfirmation();
        }
        if (typeof tg.disableVerticalSwipes === "function") {
          tg.disableVerticalSwipes();
        }
        document.body.classList.add("is-tg-webapp");
        tg.onEvent?.("viewportChanged", updateViewportMetrics);
      } catch (err) {
        console.warn("Telegram WebApp init warning:", err);
      }
    }

    updateViewportMetrics();

    const vv = window.visualViewport;
    vv?.addEventListener("resize", updateViewportMetrics);
    vv?.addEventListener("scroll", updateViewportMetrics);
    window.addEventListener("resize", updateViewportMetrics);
    window.addEventListener("focusin", updateViewportMetrics);
    window.addEventListener("focusout", () => {
      setTimeout(updateViewportMetrics, 80);
    });

    return () => {
      tg?.offEvent?.("viewportChanged", updateViewportMetrics);
      vv?.removeEventListener("resize", updateViewportMetrics);
      vv?.removeEventListener("scroll", updateViewportMetrics);
      window.removeEventListener("resize", updateViewportMetrics);
      window.removeEventListener("focusin", updateViewportMetrics);
    };
  }, []);

  return null;
}
