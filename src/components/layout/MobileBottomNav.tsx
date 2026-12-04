"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  KanbanSquare,
  CheckSquare,
  MessageCircle,
  Users,
  Settings,
  LayoutDashboard,
  Bell,
} from "lucide-react";
import { useTaskAlerts } from "@/contexts/TaskAlertsContext";
import { cn } from "@/lib/utils";

export function MobileBottomNav() {
  const pathname = usePathname();
  const { overdueCount, hasUpcoming15MinTask } = useTaskAlerts();

  const navItems = [
    {
      title: "Сделки",
      href: "/deals",
      icon: KanbanSquare,
      active: pathname.startsWith("/deals"),
    },
    {
      title: "Контакты",
      href: "/contacts",
      icon: Users,
      active: pathname.startsWith("/contacts"),
    },
    {
      title: "Чаты",
      href: "/whatsapp",
      icon: MessageCircle,
      active: pathname.startsWith("/whatsapp"),
    },
    {
      title: "Задачи",
      href: "/tasks",
      icon: CheckSquare,
      active: pathname.startsWith("/tasks"),
      badgeCount: overdueCount > 0 ? overdueCount : undefined,
      hasPing: hasUpcoming15MinTask,
    },
    {
      title: "Настройки",
      href: "/settings",
      icon: Settings,
      active: pathname.startsWith("/settings"),
    },
  ];

  return (
    <nav
      aria-label="Мобильная навигация"
      className="mobile-bottom-nav md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-1.5 pt-1 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]"
    >
      <div className="flex items-center justify-around gap-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex-1 min-w-[44px] min-h-[48px] flex flex-col items-center justify-center py-1 px-1 rounded-xl text-[10px] font-semibold transition-all relative active:scale-95",
                item.active
                  ? "text-blue-600 font-bold bg-blue-50/70"
                  : "text-slate-500 hover:text-slate-800 active:bg-slate-100"
              )}
            >
              <div className="relative flex items-center justify-center">
                <Icon
                  className={cn(
                    "w-5 h-5 transition-transform",
                    item.active ? "scale-105 text-blue-600" : "text-slate-500"
                  )}
                />
                {item.badgeCount ? (
                  <span className="absolute -top-1.5 -right-2.5 bg-rose-500 text-white text-[9px] font-black min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center animate-pulse">
                    {item.badgeCount}
                  </span>
                ) : item.hasPing ? (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-500 rounded-full animate-ping" />
                ) : null}
              </div>
              <span className="mt-1 truncate max-w-[68px] leading-none">{item.title}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
