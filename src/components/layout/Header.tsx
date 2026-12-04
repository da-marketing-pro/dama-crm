"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { DollarSign, Shield, UserCheck, Clock, Bell, Menu } from "lucide-react";
import { useTaskAlerts } from "@/contexts/TaskAlertsContext";
import { useMobileNav } from "@/contexts/MobileNavContext";

interface HeaderProps {
  title?: string;
  subtitle?: string;
  currencyRates?: {
    baseCurrency: string;
    rateUsd: number;
    rateRub: number;
  } | null;
}

export function Header({ title = "DAMA CRM", subtitle, currencyRates }: HeaderProps) {
  const { data: session } = useSession();
  const isAdmin = session?.user?.role === "ADMIN";
  const { toggleMobileMenu } = useMobileNav();
  const {
    upcoming30MinTask,
    upcoming30MinLabel,
    pushPermission,
    requestPushPermission,
  } = useTaskAlerts();

  return (
    <header className="min-h-16 md:h-16 bg-white border-b border-slate-200 sticky top-0 z-20 flex items-center justify-between px-3 sm:px-6 pt-[env(safe-area-inset-top,0px)] md:pt-0 shadow-sm">
      <div className="flex items-center gap-2 sm:gap-4 min-w-0 py-1.5 md:py-0">
        {/* Mobile Hamburger Menu Toggle (44x44px touch target) */}
        <button
          type="button"
          onClick={toggleMobileMenu}
          className="md:hidden min-w-[44px] min-h-[44px] -ml-1.5 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 active:bg-slate-200/70 transition-colors cursor-pointer shrink-0 flex items-center justify-center"
          aria-label="Открыть меню"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="shrink-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-800 leading-tight">{title}</h1>
          {subtitle && <p className="text-[11px] sm:text-xs text-slate-500">{subtitle}</p>}
        </div>

        {/* 2a: Small Banner for tasks within 30 minutes */}
        {upcoming30MinTask && upcoming30MinLabel && (
          <Link
            href="/tasks"
            className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 min-h-[36px] py-1.5 rounded-full bg-amber-50 hover:bg-amber-100/90 border border-amber-300 text-amber-900 shadow-xs transition-all cursor-pointer animate-in fade-in group shrink-0"
            title="Нажмите, чтобы открыть запланированную задачу"
          >
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
            </span>
            <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span className="text-xs font-bold truncate max-w-[115px] sm:max-w-xs md:max-w-md">
              {upcoming30MinLabel}
            </span>
            <span className="text-[10px] text-amber-600 font-bold group-hover:translate-x-0.5 transition-transform">
              →
            </span>
          </Link>
        )}
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0 py-1.5 md:py-0">
        {/* Enable Browser Push prompt if not yet granted */}
        {pushPermission === "default" && (
          <button
            type="button"
            onClick={requestPushPermission}
            className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200 transition-colors cursor-pointer"
            title="Включить пуш-уведомления за 10 мин до задачи"
          >
            <Bell className="w-3 h-3 text-blue-600" />
            <span>Включить пуши</span>
          </button>
        )}
        {/* Currencies Pill */}
        {currencyRates && (
          <div className="hidden md:flex items-center gap-2.5 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs">
            <span className="flex items-center gap-1 font-semibold text-slate-600">
              <DollarSign className="w-3.5 h-3.5 text-blue-600" />
              Базовая:{" "}
              <strong className="text-blue-700 font-bold">
                {currencyRates.baseCurrency === "USD"
                  ? "$ USD"
                  : currencyRates.baseCurrency === "RUB"
                  ? "₽ RUB"
                  : "₸ KZT"}
              </strong>
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-700 font-medium">
              1 $ = <strong className="text-slate-900">{currencyRates.rateUsd} ₸</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-700 font-medium">
              1 ₽ = <strong className="text-slate-900">{currencyRates.rateRub} ₸</strong>
            </span>
          </div>
        )}

        {/* User Role Pill */}
        <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50">
          {isAdmin ? (
            <Shield className="w-4 h-4 text-amber-500 shrink-0" />
          ) : (
            <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <div className="text-xs truncate max-w-[90px] sm:max-w-none">
            <span className="font-semibold text-slate-800">{session?.user?.name || "Пользователь"}</span>
            <span className="hidden sm:inline text-slate-400 mx-1">•</span>
            <span className="hidden sm:inline text-slate-500 font-medium">
              {isAdmin ? "Администратор" : "Менеджер"}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
