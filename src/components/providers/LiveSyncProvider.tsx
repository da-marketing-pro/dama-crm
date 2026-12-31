"use client";

import { useEffect, useRef, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";

const SYNCED_PREFIXES = ["/deals", "/tasks", "/projects", "/broadcasts", "/contacts", "/whatsapp"];
const POLL_INTERVAL_MS = 10_000;
const MIN_REFRESH_GAP_MS = 2_000;

function isUserActivelyEditing(): boolean {
  if (typeof document === "undefined") return false;
  const active = document.activeElement;
  if (!active) return false;
  const tag = active.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  if ((active as HTMLElement).isContentEditable) {
    return true;
  }
  return false;
}

export function LiveSyncProvider() {
  const router = useRouter();
  const pathname = usePathname();
  const [, startTransition] = useTransition();
  const lastRefreshRef = useRef<number>(0);

  useEffect(() => {
    const isSyncedRoute =
      pathname === "/" ||
      SYNCED_PREFIXES.some((prefix) => pathname?.startsWith(prefix));
    if (!isSyncedRoute) return;

    const triggerRefresh = (force = false) => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      if (!force && isUserActivelyEditing()) {
        return;
      }
      const now = Date.now();
      if (now - lastRefreshRef.current < MIN_REFRESH_GAP_MS) {
        return;
      }
      lastRefreshRef.current = now;
      startTransition(() => {
        router.refresh();
      });
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        triggerRefresh(true);
      }
    };

    const handleFocus = () => {
      triggerRefresh(true);
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        triggerRefresh(true);
      }
    };

    const handleOnline = () => {
      triggerRefresh(true);
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("online", handleOnline);

    const intervalId = window.setInterval(() => {
      triggerRefresh(false);
    }, POLL_INTERVAL_MS);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("online", handleOnline);
      window.clearInterval(intervalId);
    };
  }, [pathname, router, startTransition]);

  return null;
}
