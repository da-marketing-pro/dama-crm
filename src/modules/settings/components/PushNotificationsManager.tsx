"use client";

import { useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  CheckCircle2,
  AlertCircle,
  Send,
  Smartphone,
  Share,
  Loader2,
} from "lucide-react";

interface PushNotificationsManagerProps {
  initialSubscriptionCount: number;
  vapidPublicKey: string;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function PushNotificationsManager({
  initialSubscriptionCount,
  vapidPublicKey,
}: PushNotificationsManagerProps) {
  const [isReady, setIsReady] = useState(false);
  const [isIosBrowserMode, setIsIosBrowserMode] = useState(false);
  const [isSupported, setIsSupported] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [subscriptionCount, setSubscriptionCount] = useState(initialSubscriptionCount);

  const [isToggling, setIsToggling] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Read-only environment and existing subscription check on mount
  // (NEVER calls Notification.requestPermission() automatically!)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const ua = navigator.userAgent || "";
    const isIosDevice =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);

    if (isIosDevice && !isStandalone) {
      setIsIosBrowserMode(true);
      setIsReady(true);
      return;
    }

    const supported =
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;

    setIsSupported(supported);

    if (!supported) {
      setIsReady(true);
      return;
    }

    setPermission(Notification.permission);

    navigator.serviceWorker
      .getRegistration("/")
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => {
        setIsSubscribed(Boolean(sub));
      })
      .catch(() => {})
      .finally(() => {
        setIsReady(true);
      });
  }, []);

  // Strictly triggered by user click gesture (required by iOS Safari PWA)
  const handleTogglePush = async () => {
    if (isToggling) return;
    setStatusMessage(null);

    if (!vapidPublicKey) {
      setStatusMessage({
        type: "error",
        text: "На сервере не настроен ключ NEXT_PUBLIC_VAPID_PUBLIC_KEY.",
      });
      return;
    }

    setIsToggling(true);

    try {
      let registration = await navigator.serviceWorker.getRegistration("/");
      if (!registration) {
        registration = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });
      }
      await navigator.serviceWorker.ready;

      // Turn OFF
      if (isSubscribed) {
        const existingSub = await registration.pushManager.getSubscription();
        if (existingSub) {
          const endpoint = existingSub.endpoint;
          await existingSub.unsubscribe();
          await fetch("/api/push/unsubscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint }),
          });
        }
        setIsSubscribed(false);
        setSubscriptionCount((c) => Math.max(0, c - 1));
        setStatusMessage({
          type: "success",
          text: "Push-уведомления на этом устройстве отключены.",
        });
        return;
      }

      // Turn ON — request permission inside onClick handler!
      const perm = await Notification.requestPermission();
      setPermission(perm);

      if (perm !== "granted") {
        setStatusMessage({
          type: "error",
          text:
            perm === "denied"
              ? "Уведомления заблокированы. Разрешите их в настройках iPhone (Настройки → Уведомления → CRM) или браузера."
              : "Разрешение на отправку уведомлений не было выдано.",
        });
        return;
      }

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey.buffer as ArrayBuffer,
        });
      }

      const subJson = subscription.toJSON();
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          keys: subJson.keys,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Ошибка сохранения подписки");
      }

      setIsSubscribed(true);
      setSubscriptionCount((c) => Math.max(1, c + 1));
      setStatusMessage({
        type: "success",
        text: "Push-уведомления включены! Теперь вы будете получать уведомления о новых заявках и сообщениях.",
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Не удалось переключить push-уведомления";
      setStatusMessage({ type: "error", text: message });
    } finally {
      setIsToggling(false);
    }
  };

  const handleSendTest = async () => {
    if (isTesting) return;
    setStatusMessage(null);
    setIsTesting(true);

    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setStatusMessage({
          type: "error",
          text: data.error || "Не удалось отправить тестовое уведомление",
        });
      } else {
        setStatusMessage({
          type: "success",
          text: `Тестовое уведомление отправлено (устройств: ${data.sent}). Проверьте шторку или экран блокировки.`,
        });
      }
    } catch {
      setStatusMessage({
        type: "error",
        text: "Ошибка сети при отправке тестового уведомления",
      });
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-sm space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isSubscribed
                ? "bg-emerald-100 text-emerald-700"
                : "bg-blue-100 text-blue-700"
            }`}
          >
            {isSubscribed ? (
              <Bell className="w-5 h-5" />
            ) : (
              <Smartphone className="w-5 h-5" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Push-уведомления на смартфоне
              </h3>
              {subscriptionCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Подключено устройств: {subscriptionCount}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              Мгновенные уведомления на экран блокировки iPhone и браузера о новых заявках, сделках и входящих сообщениях WhatsApp
            </p>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {!isReady ? (
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          <span>Проверка поддержки push-уведомлений...</span>
        </div>
      ) : isIosBrowserMode ? (
        /* iOS Safari non-standalone warning card */
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
            <Share className="w-4 h-4" />
          </div>
          <div className="space-y-1 text-xs leading-relaxed">
            <p className="font-bold text-amber-950">
              На iPhone уведомления работают только после установки CRM на экран «Домой» (Поделиться → На экран «Домой»)
            </p>
            <p className="text-amber-800/90">
              После добавления иконки откройте CRM с рабочего стола iPhone, перейдите в Настройки и включите переключатель.
            </p>
          </div>
        </div>
      ) : !isSupported ? (
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-xs flex items-center gap-2.5">
          <BellOff className="w-4 h-4 text-slate-400 shrink-0" />
          <span>
            Текущий браузер не поддерживает Web Push-уведомления. Откройте CRM в Safari (установив на экран «Домой» на iOS), Chrome или Edge.
          </span>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Toggle Row */}
          <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-semibold text-slate-900">
                {isSubscribed
                  ? "Уведомления на этом устройстве активны"
                  : "Включить уведомления на этом устройстве"}
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {permission === "denied"
                  ? "Доступ запрещён в настройках браузера или устройства"
                  : "Нажмите переключатель, чтобы разрешить доставку push-уведомлений"}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={isSubscribed}
              aria-label="Переключить push-уведомления на смартфоне"
              disabled={isToggling}
              onClick={handleTogglePush}
              className={`relative inline-flex h-8 w-14 min-w-[56px] min-h-[44px] items-center justify-center rounded-full transition-colors cursor-pointer shrink-0 disabled:opacity-60`}
            >
              <span
                className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                  isSubscribed ? "bg-emerald-600" : "bg-slate-300"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    isSubscribed ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </span>
            </button>
          </div>

          {/* Test Push Action */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={handleSendTest}
              disabled={isTesting || (!isSubscribed && subscriptionCount === 0)}
              className="min-h-[44px] md:min-h-0 px-4 py-2.5 md:py-2 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isTesting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>
                {isTesting ? "Отправка..." : "Отправить тестовое уведомление"}
              </span>
            </button>

            <span className="text-[11px] text-slate-400">
              Уведомления приходят при новых заявках, сделках и входящих в WhatsApp
            </span>
          </div>
        </div>
      )}

      {/* Status Alert */}
      {statusMessage && (
        <div
          role="alert"
          className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
            statusMessage.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          {statusMessage.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}
    </div>
  );
}
