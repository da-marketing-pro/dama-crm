import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { EmployeeManager } from "@/modules/settings/components/EmployeeManager";
import { SecurityRecoveryCard } from "@/modules/settings/components/SecurityRecoveryCard";
import { CurrencyManager } from "@/modules/settings/components/CurrencyManager";
import { PipelinePreview } from "@/modules/settings/components/PipelinePreview";
import { TelegramManager } from "@/modules/settings/components/TelegramManager";
import { PushNotificationsManager } from "@/modules/settings/components/PushNotificationsManager";
import { GoogleCalendarManager } from "@/modules/settings/components/GoogleCalendarManager";
import { BackupManager } from "@/modules/settings/components/BackupManager";
import { getOrSeedPipelineTriggers } from "@/modules/settings/pipelineTriggerActions";
import { getOrSeedLeadRoutingRules } from "@/modules/settings/leadRoutingActions";
import { getGoogleCalendarSettingsData } from "@/modules/settings/googleCalendarActions";
import {
  Users,
  DollarSign,
  GitBranch,
  Settings as SettingsIcon,
  MessageCircle,
  Target,
  Zap,
  Bell,
  ShieldCheck,
  Send,
  Calendar,
  Database,
  ChevronRight,
  ArrowLeft,
} from "lucide-react";
import Link from "next/link";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type SettingsSection =
  | "push"
  | "employees"
  | "security"
  | "currencies"
  | "pipelines"
  | "telegram"
  | "calendar"
  | "backup";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams?: { section?: string };
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    redirect("/login");
  }

  const user = session.user;
  const isAdmin = user.role === "ADMIN";
  const activeSection = (searchParams?.section || "") as SettingsSection | "";

  const [
    employees,
    currencySetting,
    pipelines,
    smtpSetting,
    userPushCount,
    triggersData,
    routingData,
    googleCalData,
  ] = await Promise.all([
    prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        recoveryEmail: true,
        role: true,
        isActive: true,
        createdAt: true,
        _count: {
          select: {
            assignedDeals: true,
            assignedContacts: true,
          },
        },
      },
    }),
    prisma.currencySetting.findFirst(),
    prisma.pipeline.findMany({
      orderBy: { order: "asc" },
      include: {
        stages: {
          orderBy: { order: "asc" },
        },
      },
    }),
    isAdmin ? prisma.smtpSetting.findFirst() : Promise.resolve(null),
    user?.id
      ? prisma.pushSubscription.count({ where: { userId: user.id } })
      : Promise.resolve(0),
    getOrSeedPipelineTriggers().catch(() => ({ instanceId: "", triggers: [] })),
    getOrSeedLeadRoutingRules().catch(() => ({ instanceId: "", whatsappPhone: null, rules: [] })),
    getGoogleCalendarSettingsData().catch(() => ({
      webhookUrl: "",
      webhookSecret: "dama-cal-2026",
      isConfigured: false,
      configuredViaEnv: false,
    })),
  ]);

  const currentAdmin = isAdmin ? employees.find((e) => e.id === user?.id) : undefined;
  const sanitizedSmtp = smtpSetting
    ? {
        host: smtpSetting.host,
        port: smtpSetting.port,
        secure: smtpSetting.secure,
        user: smtpSetting.user,
        fromEmail: smtpSetting.fromEmail,
        fromName: smtpSetting.fromName,
        enabled: smtpSetting.enabled,
        hasPassword: Boolean(smtpSetting.password),
      }
    : null;
  const envSmtpConfigured = Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
  );

  // ================= SUB-SECTION VIEW (when user clicked a menu item) =================
  if (
    activeSection &&
    ["push", "employees", "security", "currencies", "pipelines", "telegram", "calendar", "backup"].includes(
      activeSection
    )
  ) {
    const sectionTitles: Record<SettingsSection, string> = {
      push: "Push-уведомления на смартфоне",
      employees: "Сотрудники и права доступа",
      security: "Безопасность и восстановление пароля",
      currencies: "Валюты и обменные курсы",
      pipelines: "Воронки и этапы продаж",
      telegram: "Telegram-бот и уведомления",
      calendar: "Google Календарь (Автосинхронизация)",
      backup: "Резервное копирование системы",
    };

    return (
      <div className="space-y-5 max-w-5xl mx-auto">
        <div className="space-y-1.5 pb-3 border-b border-slate-200">
          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-blue-600 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Назад в Настройки</span>
          </Link>
          <h1 className="text-xl font-bold text-slate-900">
            {sectionTitles[activeSection as SettingsSection]}
          </h1>
        </div>

        {activeSection === "push" && (
          <PushNotificationsManager
            initialSubscriptionCount={userPushCount}
            vapidPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || ""}
          />
        )}

        {activeSection === "employees" && (
          <EmployeeManager
            employees={employees}
            currentUserId={user?.id || ""}
            isAdmin={isAdmin}
          />
        )}

        {activeSection === "security" && isAdmin && (
          <SecurityRecoveryCard
            adminLoginEmail={currentAdmin?.email ?? user?.email ?? ""}
            adminRecoveryEmail={currentAdmin?.recoveryEmail ?? null}
            smtpSettings={sanitizedSmtp}
            envSmtpConfigured={envSmtpConfigured}
          />
        )}

        {activeSection === "currencies" && (
          <CurrencyManager settings={currencySetting} isAdmin={isAdmin} />
        )}

        {activeSection === "pipelines" && (
          <PipelinePreview pipelines={pipelines} isAdmin={isAdmin} />
        )}

        {activeSection === "telegram" && isAdmin && <TelegramManager />}

        {activeSection === "calendar" && (
          <GoogleCalendarManager
            initialWebhookUrl={googleCalData.webhookUrl}
            initialWebhookSecret={googleCalData.webhookSecret}
            isConfigured={googleCalData.isConfigured}
            configuredViaEnv={googleCalData.configuredViaEnv}
            isAdmin={isAdmin}
          />
        )}

        {activeSection === "backup" && isAdmin && <BackupManager />}
      </div>
    );
  }

  // ================= MAIN SETTINGS MENU =================
  const activeTriggersCount = triggersData.triggers.filter((t) => t.isActive).length;
  const activeRulesCount = routingData.rules.filter((r) => r.isActive).length;

  const automationItems = [
    {
      href: "/settings/triggers",
      title: "Автотриггеры в воронках",
      description:
        "Цифровая воронка (модель amoCRM): автосообщения WhatsApp, перевод этапов, теги, задачи и Push",
      icon: Zap,
      iconBg: "bg-amber-100 text-amber-700",
      badge: `${activeTriggersCount} активн.`,
      badgeStyle: "bg-amber-50 text-amber-800 border-amber-200",
    },
    {
      href: "/settings/lead-tracking",
      title: "Отслеживание лидов по кодам",
      description:
        "Коды рекламных креативов в WhatsApp (DENKAZ-1 и др.), направление в нужную воронку и тегирование",
      icon: Target,
      iconBg: "bg-purple-100 text-purple-700",
      badge: `${activeRulesCount} правил`,
      badgeStyle: "bg-purple-50 text-purple-800 border-purple-200",
    },
    {
      href: "/settings/whatsapp",
      title: "Интеграция с WhatsApp и Callo",
      description:
        "Подключение QR-кода, Evolution API, стоп-лист номеров, быстрые шаблоны и вебхук автообзвона",
      icon: MessageCircle,
      iconBg: "bg-emerald-100 text-emerald-700",
      badge: "Шлюз",
      badgeStyle: "bg-emerald-50 text-emerald-800 border-emerald-200",
    },
    {
      href: "/settings?section=calendar",
      title: "Google Календарь (Автосинхронизация)",
      description:
        "Автоматическая передача задач из карточки сделки в Google Календарь без открытия новых окон",
      icon: Calendar,
      iconBg: "bg-blue-100 text-blue-700",
      badge: googleCalData.isConfigured ? "Подключено" : "Требует настройки",
      badgeStyle: googleCalData.isConfigured
        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
        : "bg-amber-50 text-amber-800 border-amber-200",
    },
    ...(isAdmin
      ? [
          {
            href: "/settings?section=telegram",
            title: "Telegram-бот и дайджесты",
            description:
              "Уведомления о задачах, ежедневная сводка и подключение Telegram Mini App",
            icon: Send,
            iconBg: "bg-sky-100 text-sky-700",
            badge: "Бот",
            badgeStyle: "bg-sky-50 text-sky-800 border-sky-200",
          },
        ]
      : []),
  ];

  const systemItems = [
    {
      href: "/settings?section=pipelines",
      title: "Воронки и этапы продаж",
      description: "Просмотр настроенных воронок продаж и порядка этапов",
      icon: GitBranch,
      iconBg: "bg-indigo-100 text-indigo-700",
      badge: `${pipelines.length} воронок`,
      badgeStyle: "bg-indigo-50 text-indigo-800 border-indigo-200",
    },
    {
      href: "/settings?section=employees",
      title: "Сотрудники и роли",
      description: "Управление командой (до 10 сотрудников), ролями и доступами",
      icon: Users,
      iconBg: "bg-blue-100 text-blue-700",
      badge: `${employees.length} чел.`,
      badgeStyle: "bg-blue-50 text-blue-800 border-blue-200",
    },
    {
      href: "/settings?section=push",
      title: "Push-уведомления на смартфоне",
      description: "Уведомления на экран блокировки iPhone и браузера о новых заявках и сообщениях",
      icon: Bell,
      iconBg: "bg-rose-100 text-rose-700",
      badge: userPushCount > 0 ? `Подключено (${userPushCount})` : "Выкл",
      badgeStyle:
        userPushCount > 0
          ? "bg-emerald-50 text-emerald-800 border-emerald-200"
          : "bg-slate-100 text-slate-600 border-slate-200",
    },
    {
      href: "/settings?section=currencies",
      title: "Валюты и курсы",
      description: "Базовая валюта системы и курсы пересчёта KZT / USD / RUB",
      icon: DollarSign,
      iconBg: "bg-teal-100 text-teal-700",
      badge: currencySetting?.baseCurrency || "KZT",
      badgeStyle: "bg-teal-50 text-teal-800 border-teal-200",
    },
    ...(isAdmin
      ? [
          {
            href: "/settings?section=security",
            title: "Безопасность и восстановление пароля",
            description: "Резервный email администратора и настройки SMTP-почты",
            icon: ShieldCheck,
            iconBg: "bg-slate-200 text-slate-700",
            badge: "Admin",
            badgeStyle: "bg-slate-100 text-slate-700 border-slate-200",
          },
          {
            href: "/settings?section=backup",
            title: "Резервное копирование системы",
            description: "Скачивание полной или компактной копии базы данных PostgreSQL в 1 клик",
            icon: Database,
            iconBg: "bg-emerald-100 text-emerald-700",
            badge: "Admin",
            badgeStyle: "bg-emerald-50 text-emerald-800 border-emerald-200",
          },
        ]
      : []),
  ];

  const renderMenuCard = (item: (typeof automationItems)[number]) => {
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        className="group bg-white rounded-2xl border border-slate-200/90 hover:border-blue-300 hover:shadow-md p-4 sm:p-5 flex items-center justify-between gap-4 transition-all"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${item.iconBg}`}
          >
            <Icon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                {item.title}
              </h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${item.badgeStyle}`}
              >
                {item.badge}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              {item.description}
            </p>
          </div>
        </div>

        <ChevronRight className="w-5 h-5 text-slate-300 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all shrink-0" />
      </Link>
    );
  };

  return (
    <div className="space-y-7 max-w-5xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
              <SettingsIcon className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">Настройки системы</h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Выберите нужный подраздел для управления CRM, автоматизацией и интеграциями
              </p>
            </div>
          </div>
        </div>

        <span
          className={`self-start sm:self-auto px-3 py-1 rounded-full text-xs font-semibold ${
            isAdmin
              ? "bg-amber-100 text-amber-800 border border-amber-300"
              : "bg-slate-100 text-slate-600 border border-slate-300"
          }`}
        >
          {isAdmin ? "Полный доступ (Администратор)" : "Ограниченный режим (Менеджер)"}
        </span>
      </div>

      {/* Group 1: Automation & Integrations */}
      <section className="space-y-3">
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-1">
          Автоматизация и интеграции
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {automationItems.map(renderMenuCard)}
        </div>
      </section>

      {/* Group 2: System & Team */}
      <section className="space-y-3">
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-1">
          Система и команда
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {systemItems.map(renderMenuCard)}
        </div>
      </section>
    </div>
  );
}
