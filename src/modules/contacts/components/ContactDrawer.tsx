"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { ContactDetail, CustomFieldDef } from "../types";
import { updateContact, deleteContact } from "../actions";
import { ContactTimeline } from "./ContactTimeline";
import { ContactDealsList } from "./ContactDealsList";
import { EmbeddedWhatsappChat } from "@/modules/whatsapp/components/EmbeddedWhatsappChat";
import { EmailComposeWidget } from "@/modules/email/components/EmailComposeWidget";
import {
  getDealFieldDefinitionsAction,
  getDistinctTagsAction,
} from "@/modules/deals/actions";
import { DealCustomFieldDef } from "@/modules/deals/types";
import { DealFieldSettingsModal } from "@/modules/deals/components/DealFieldSettingsModal";
import {
  extractContactPhones,
  isPhoneFieldName,
  normalizePhoneValue,
} from "@/lib/contactPhones";
import { formatCurrency } from "@/lib/utils";
import { StageType } from "@prisma/client";
import {
  X,
  Phone,
  Mail,
  MessageCircle,
  Trash2,
  Check,
  AlertCircle,
  ChevronLeft,
  MoreHorizontal,
  ExternalLink,
  Settings,
  Tag,
  Plus,
  Search,
  Briefcase,
  User as UserIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";

interface PipelineInfo {
  id: string;
  name: string;
  stages: {
    id: string;
    name: string;
    color: string;
    type: StageType;
  }[];
}

interface ContactDrawerProps {
  contact: ContactDetail | null;
  isOpen: boolean;
  onClose: () => void;
  isAdmin: boolean;
  currentUserId: string;
  users: { id: string; name: string }[];
  customFieldDefs: CustomFieldDef[];
  pipelines: PipelineInfo[];
  onContactDeleted?: () => void;
}

const DEFAULT_CONTACT_TAGS = ["Не квалифицированный", "нет Ватсапп", "не актуально"];

function parseOptions(raw: any): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === "string");
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === "string")
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function ContactDrawer({
  contact,
  isOpen,
  onClose,
  isAdmin,
  currentUserId,
  users,
  customFieldDefs,
  pipelines,
  onContactDeleted,
}: ContactDrawerProps) {
  const router = useRouter();

  // Layout tabs (identical to DealDrawer)
  const [mobileActiveTab, setMobileActiveTab] = useState<"left" | "right">("left");
  const [leftTab, setLeftTab] = useState<"general" | "deals">("general");
  const [rightView, setRightView] = useState<"feed" | "whatsapp">("feed");
  const [preferredWhatsappPhone, setPreferredWhatsappPhone] = useState<string | null>(null);
  const [feedSearch, setFeedSearch] = useState("");
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  // Contact form state
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [contactCustomFields, setContactCustomFields] = useState<Record<string, any>>({});
  const [contactTags, setContactTags] = useState<string[]>([]);
  const [contactTagInput, setContactTagInput] = useState("");
  const [showContactTagSuggestions, setShowContactTagSuggestions] = useState(false);

  // Known tags & quick tags (from DealDrawer's getDistinctTagsAction)
  const [knownContactTags, setKnownContactTags] = useState<string[]>(DEFAULT_CONTACT_TAGS);
  const [quickContactTags, setQuickContactTags] = useState<string[]>(DEFAULT_CONTACT_TAGS);

  // Dynamic field definitions (shared with DealDrawer & DealFieldSettingsModal)
  const [customDealDefs, setCustomDealDefs] = useState<DealCustomFieldDef[]>([]);
  const [customContactDefs, setCustomContactDefs] = useState<DealCustomFieldDef[]>(() =>
    customFieldDefs.map((fd, idx) => ({
      id: fd.id,
      name: fd.name,
      fieldType: fd.fieldType,
      options: parseOptions(fd.options),
      isRequired: fd.isRequired,
      order: fd.order ?? idx,
      entityType: "CONTACT" as const,
    }))
  );
  const [isFieldSettingsOpen, setIsFieldSettingsOpen] = useState(false);
  const [isEmailComposeOpen, setIsEmailComposeOpen] = useState(false);
  const [emailSentToast, setEmailSentToast] = useState(false);

  // Save / UI feedback state
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen || !contact) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, contact]);

  const initialSnapshotRef = useRef<string>("");

  // Sync state when contact changes
  useEffect(() => {
    if (!contact) return;
    const cf = (contact.customFields as Record<string, any>) || {};
    const normalizedTags =
      Array.isArray(contact.tags) && contact.tags.length > 0
        ? contact.tags
        : Array.isArray(cf.tags)
          ? cf.tags.filter((t: unknown): t is string => typeof t === "string")
          : [];

    setName(contact.name || "");
    setPhone(contact.phone || "");
    setEmail(contact.email || "");
    setCompany(contact.company || "");
    setAssignedToId(contact.assignedToId || "");
    setContactCustomFields(cf);
    setContactTags(normalizedTags);
    setErrorMessage(null);
    setSaveSuccess(false);
    setIsMenuOpen(false);
    setFeedSearch("");

    initialSnapshotRef.current = JSON.stringify({
      name: contact.name || "",
      phone: contact.phone || "",
      email: contact.email || "",
      company: contact.company || "",
      assignedToId: contact.assignedToId || "",
      customFields: cf,
      tags: normalizedTags,
    });
  }, [contact]);

  // Load latest field definitions & distinct tags when drawer opens
  const loadFieldDefs = async () => {
    try {
      const res = await getDealFieldDefinitionsAction();
      if (res) {
        setCustomDealDefs(res.dealFields || []);
        setCustomContactDefs(res.contactFields || []);
      }
    } catch (e) {
      console.error("Failed to load field definitions:", e);
    }
  };

  useEffect(() => {
    if (!isOpen || !contact) return;

    loadFieldDefs();

    getDistinctTagsAction()
      .then((res) => {
        if (res) {
          const allKnown = Array.from(
            new Set([...DEFAULT_CONTACT_TAGS, ...(res.contactTags || [])])
          );
          setKnownContactTags(allKnown);
          if (res.recentContactTags && res.recentContactTags.length > 0) {
            const merged = Array.from(
              new Set([...res.recentContactTags, ...DEFAULT_CONTACT_TAGS])
            );
            setQuickContactTags(merged.slice(0, 3));
          }
        }
      })
      .catch(() => {});
  }, [isOpen, contact?.id]);

  // Keep fallback defs synced if server props refresh
  useEffect(() => {
    if (customContactDefs.length === 0 && customFieldDefs.length > 0) {
      setCustomContactDefs(
        customFieldDefs.map((fd, idx) => ({
          id: fd.id,
          name: fd.name,
          fieldType: fd.fieldType,
          options: parseOptions(fd.options),
          isRequired: fd.isRequired,
          order: fd.order ?? idx,
          entityType: "CONTACT" as const,
        }))
      );
    }
  }, [customFieldDefs]);

  const availablePhones = useMemo(
    () => extractContactPhones(phone, contactCustomFields),
    [phone, contactCustomFields]
  );

  const hasUnsavedChanges = useMemo(() => {
    if (!contact) return false;
    const currentSnapshot = JSON.stringify({
      name,
      phone,
      email,
      company,
      assignedToId,
      customFields: contactCustomFields,
      tags: contactTags,
    });
    return currentSnapshot !== initialSnapshotRef.current;
  }, [contact, name, phone, email, company, assignedToId, contactCustomFields, contactTags]);

  if (!isOpen || !contact || !mounted) return null;

  // Save full contact edits
  const handleSave = async () => {
    if (!name.trim() || !phone.trim()) {
      setErrorMessage("Имя и номер телефона обязательны");
      return;
    }

    setSaving(true);
    setErrorMessage(null);

    const res = await updateContact(contact.id, {
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim() || null,
      company: company.trim() || null,
      assignedToId: isAdmin ? assignedToId || null : undefined,
      tags: contactTags,
      customFields: {
        ...contactCustomFields,
        tags: contactTags,
      },
    });

    setSaving(false);

    if (!res.success) {
      setErrorMessage(res.error || "Ошибка сохранения");
    } else {
      initialSnapshotRef.current = JSON.stringify({
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        company: company.trim(),
        assignedToId,
        customFields: { ...contactCustomFields, tags: contactTags },
        tags: contactTags,
      });
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
      router.refresh();
    }
  };

  const handleResetChanges = () => {
    const cf = (contact.customFields as Record<string, any>) || {};
    const normalizedTags =
      Array.isArray(contact.tags) && contact.tags.length > 0
        ? contact.tags
        : Array.isArray(cf.tags)
          ? cf.tags.filter((t: unknown): t is string => typeof t === "string")
          : [];

    setName(contact.name || "");
    setPhone(contact.phone || "");
    setEmail(contact.email || "");
    setCompany(contact.company || "");
    setAssignedToId(contact.assignedToId || "");
    setContactCustomFields(cf);
    setContactTags(normalizedTags);
    setErrorMessage(null);
  };

  // Instant Contact Tag Add / Remove (matches DealDrawer)
  const handleAddContactTag = async (tagVal: string) => {
    const cleaned = tagVal.trim();
    if (!cleaned) return;
    if (contactTags.includes(cleaned)) {
      setContactTagInput("");
      return;
    }

    const updated = [...contactTags, cleaned];
    setContactTags(updated);
    setContactTagInput("");
    setShowContactTagSuggestions(false);
    setKnownContactTags((prev) => Array.from(new Set([cleaned, ...prev])));
    setQuickContactTags((prev) => Array.from(new Set([cleaned, ...prev])).slice(0, 3));

    const res = await updateContact(contact.id, {
      tags: updated,
    });
    if (!res.success) {
      setErrorMessage(res.error || "Ошибка сохранения тега");
    } else {
      initialSnapshotRef.current = JSON.stringify({
        name,
        phone,
        email,
        company,
        assignedToId,
        customFields: { ...contactCustomFields, tags: updated },
        tags: updated,
      });
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2000);
      router.refresh();
    }
  };

  const handleRemoveContactTag = async (idx: number) => {
    const updated = contactTags.filter((_, i) => i !== idx);
    setContactTags(updated);

    const res = await updateContact(contact.id, {
      tags: updated,
    });
    if (!res.success) {
      setErrorMessage(res.error || "Ошибка удаления тега");
    } else {
      initialSnapshotRef.current = JSON.stringify({
        name,
        phone,
        email,
        company,
        assignedToId,
        customFields: { ...contactCustomFields, tags: updated },
        tags: updated,
      });
      router.refresh();
    }
  };

  const handleDelete = async () => {
    if (!isAdmin) return;
    if (
      !confirm(
        `Безвозвратно удалить контакт «${contact.name}»? Все связанные сделки, заметки и платежи также будут удалены.`
      )
    ) {
      return;
    }

    setIsDeleting(true);
    const res = await deleteContact(contact.id);
    setIsDeleting(false);

    if (!res.success) {
      setErrorMessage(res.error || "Ошибка удаления контакта");
    } else {
      onClose();
      if (onContactDeleted) onContactDeleted();
    }
  };

  const formatDate = (d: Date | string) => {
    return new Date(d).toLocaleString("ru-RU", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const activeDeal = contact.deals.find((d) => d.stage.type === StageType.OPEN);
  const totalFeedEvents = contact.notes.length + contact.tasks.length + contact.payments.length;

  return createPortal(
    <div
      style={{
        height: "var(--app-height, 100dvh)",
        maxHeight: "var(--app-height, 100dvh)",
      }}
      className="fixed inset-0 !m-0 z-50 w-full max-w-[100vw] overflow-hidden flex items-stretch justify-end"
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-[#070e17]/80 backdrop-blur-xs transition-opacity duration-300"
      />

      {/* amoCRM Dark Main Drawer — identical max-w-[min(1280px,100vw)] scale as DealDrawer */}
      <div
        className="relative w-full max-w-[min(1280px,100vw)] h-full max-h-full bg-[#0f1d2b] text-slate-200 shadow-2xl flex flex-col border-l border-[#1b324d] animate-in slide-in-from-right duration-300 z-10 font-sans overflow-hidden"
      >
        {/* ================= TOP HEADER (amoCRM Header) ================= */}
        <div className="min-h-[52px] sm:h-14 px-2 sm:px-5 py-1.5 sm:py-0 pt-[max(0.375rem,env(safe-area-inset-top,0px))] md:pt-0 bg-[#0f1d2b] border-b border-[#1b324d] flex items-center justify-between gap-1 shrink-0">
          <div className="flex items-center gap-1 sm:gap-3 min-w-0 flex-1">
            {/* Back Arrow */}
            <button
              type="button"
              onClick={onClose}
              title="Назад к контактам"
              aria-label="Назад к контактам"
              className="min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:p-1.5 flex items-center justify-center rounded-xl md:rounded-lg text-slate-400 hover:text-white hover:bg-[#1b324d] transition-colors cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            {/* Editable Contact Name */}
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Имя контакта"
              className="bg-transparent text-sm sm:text-base md:text-lg font-bold text-white hover:bg-[#162838] focus:bg-[#162838] px-1.5 sm:px-2 py-1 rounded-md border border-transparent focus:border-[#2e70e9] focus:outline-none transition-colors truncate flex-1 min-w-0 md:max-w-md"
            />

            {/* #ID Badge */}
            <span className="hidden sm:inline-flex text-xs font-mono text-slate-400 bg-[#162838] px-2 py-0.5 rounded border border-[#223c56] shrink-0">
              #{contact.id.slice(-8)}
            </span>

            {/* Quick Tag pills in header (desktop) */}
            {contactTags.length > 0 && (
              <div className="hidden lg:flex items-center gap-1.5 max-w-md overflow-hidden">
                {contactTags.slice(0, 3).map((tag, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 text-[11px] font-medium shrink-0"
                  >
                    <span>#{tag}</span>
                  </span>
                ))}
                {contactTags.length > 3 && (
                  <span className="text-[11px] text-slate-400 font-mono">
                    +{contactTags.length - 3}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-2">
            {saveSuccess && (
              <span className="text-xs font-semibold text-emerald-400 bg-emerald-950/60 border border-emerald-800/80 px-2.5 py-1 rounded flex items-center gap-1 animate-pulse">
                <Check className="w-3.5 h-3.5" /> Сохранено
              </span>
            )}

            {/* 3-dots Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                aria-label="Меню контакта"
                className="min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:p-1.5 flex items-center justify-center rounded-xl md:rounded-lg text-slate-400 hover:text-white hover:bg-[#1b324d] transition-colors cursor-pointer"
              >
                <MoreHorizontal className="w-5 h-5" />
              </button>

              {isMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-[#162838] border border-[#223c56] rounded-xl shadow-2xl py-1.5 z-50 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/contacts?contactId=${contact.id}`;
                      navigator.clipboard.writeText(url);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#203a54] text-slate-300 flex items-center gap-2 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Скопировать ссылку</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFieldSettingsOpen(true);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-[#203a54] text-slate-300 flex items-center gap-2 cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Настройка полей (amoCRM)</span>
                  </button>

                  {isAdmin && (
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => {
                        setIsMenuOpen(false);
                        handleDelete();
                      }}
                      className="w-full text-left px-3.5 py-2 hover:bg-rose-950/50 text-rose-400 flex items-center gap-2 cursor-pointer border-t border-[#223c56]/60 mt-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isDeleting ? "Удаление..." : "Удалить контакт (Админ)"}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Close Cross */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть карточку"
              className="min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:p-1.5 flex items-center justify-center rounded-xl md:rounded-lg text-slate-400 hover:text-white hover:bg-[#1b324d] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* ================= SUB-HEADER SUMMARY BAR ================= */}
        <div className="px-3 sm:px-5 py-2 sm:py-2.5 bg-[#122232] border-b border-[#1b324d] flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0 [.is-keyboard-open_&]:hidden md:[.is-keyboard-open_&]:flex">
          <div className="flex items-center flex-wrap gap-2 min-w-0 text-xs">
            {/* Active deal stage pill */}
            {activeDeal ? (
              <span className="inline-flex items-center gap-1.5 bg-[#162838] border border-[#223c56] text-slate-200 px-2.5 py-1 rounded-lg font-medium">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: activeDeal.stage.color || "#3b82f6" }}
                />
                <span className="text-slate-400">{activeDeal.pipeline.name}:</span>
                <span className="text-white font-semibold truncate max-w-[180px]">
                  {activeDeal.stage.name}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 bg-[#162838] border border-[#223c56] text-slate-400 px-2.5 py-1 rounded-lg">
                Нет активной сделки
              </span>
            )}

            {/* Total Paid */}
            <span className="inline-flex items-center gap-1.5 bg-[#162838] border border-[#223c56] text-slate-300 px-2.5 py-1 rounded-lg">
              <span className="text-slate-400">Оплаты:</span>
              <strong className="text-emerald-400 font-bold">
                {formatCurrency(contact.totalPaidBaseCurrency, "KZT")}
              </strong>
            </span>
          </div>

          <div className="text-[11px] text-slate-400 hidden sm:flex items-center gap-1 font-mono">
            <span>Создан:</span>
            <span className="text-slate-300">{formatDate(contact.createdAt)}</span>
          </div>
        </div>

        {/* Error Alert Bar */}
        {errorMessage && (
          <div className="px-5 py-2 bg-rose-950/80 border-b border-rose-800/80 text-rose-200 text-xs flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-rose-400 hover:text-rose-200 text-xs cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* Mobile View Switcher (md:hidden) */}
        <div className="md:hidden flex items-center bg-[#122232] border-b border-[#1b324d] px-3 py-1.5 shrink-0">
          <div className="grid grid-cols-2 w-full bg-[#162838] p-0.5 rounded-xl text-xs font-bold border border-[#223c56]">
            <button
              type="button"
              onClick={() => setMobileActiveTab("left")}
              className={`py-1.5 px-2 rounded-lg text-center transition-all cursor-pointer ${
                mobileActiveTab === "left"
                  ? "bg-[#2e70e9] text-white shadow-sm font-bold"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              👤 Данные контакта
            </button>
            <button
              type="button"
              onClick={() => setMobileActiveTab("right")}
              className={`py-1.5 px-2 rounded-lg text-center transition-all cursor-pointer ${
                mobileActiveTab === "right"
                  ? "bg-[#2e70e9] text-white shadow-sm font-bold"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              💬 История и чат
            </button>
          </div>
        </div>

        {/* ================= MAIN 2-COLUMN BODY (5/12 + 7/12, identical to DealDrawer) ================= */}
        <div className="flex-1 min-h-0 grid grid-cols-12 overflow-hidden">
          {/* LEFT COLUMN: Contact Card Fields & Deals */}
          <div
            className={`col-span-12 md:col-span-5 bg-[#0f1d2b] md:border-r border-[#1b324d] flex flex-col min-h-0 overflow-hidden ${
              mobileActiveTab === "left" ? "flex" : "hidden md:flex"
            }`}
          >
            {/* Left Sub-Tabs */}
            <div className="px-4 py-2 bg-[#122232] border-b border-[#1b324d] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-4 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setLeftTab("general")}
                  className={`pb-1 transition-colors cursor-pointer ${
                    leftTab === "general"
                      ? "text-white border-b-2 border-[#2e70e9]"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Основное
                </button>
                <button
                  type="button"
                  onClick={() => setLeftTab("deals")}
                  className={`pb-1 transition-colors cursor-pointer flex items-center gap-1.5 ${
                    leftTab === "deals"
                      ? "text-white border-b-2 border-[#2e70e9]"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Briefcase className="w-3.5 h-3.5" />
                  <span>Сделки ({contact.deals.length})</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setIsFieldSettingsOpen(true)}
                className="px-2.5 py-1 rounded-md bg-[#162838] hover:bg-[#1e3851] border border-[#223c56] text-slate-300 hover:text-white text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Settings className="w-3 h-3" />
                <span>Настроить</span>
              </button>
            </div>

            {/* Left Scrollable Content */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              {leftTab === "general" ? (
                <div className="space-y-3">
                  {/* Contact Header Row */}
                  <div className="flex items-center justify-between pb-1">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-full bg-[#203a54] text-[#60a5fa] font-bold text-sm flex items-center justify-center border border-[#2e70e9]/40 shrink-0">
                        {name ? name.charAt(0).toUpperCase() : "К"}
                      </div>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Имя контакта"
                        className="bg-transparent font-bold text-sm text-white hover:bg-[#162838] focus:bg-[#162838] px-1.5 py-1 rounded border border-transparent focus:border-[#2e70e9] focus:outline-none transition-colors flex-1 min-w-0"
                      />
                    </div>
                  </div>

                  {/* Ответственный */}
                  <div className="grid grid-cols-12 gap-2 items-center text-xs">
                    <span className="col-span-5 text-slate-400 font-medium flex items-center gap-1.5">
                      <UserIcon className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span>Отв-ный</span>
                    </span>
                    <div className="col-span-7">
                      <select
                        disabled={!isAdmin}
                        value={assignedToId}
                        onChange={(e) => setAssignedToId(e.target.value)}
                        className="w-full bg-[#162838] border border-[#223c56] text-slate-200 text-base md:text-xs rounded px-2.5 py-1.5 focus:border-[#2e70e9] focus:outline-none disabled:opacity-70 cursor-pointer"
                      >
                        <option value="">Не назначен</option>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Компания */}
                  <div className="grid grid-cols-12 gap-2 items-center text-xs">
                    <span className="col-span-5 text-slate-400 font-medium">Компания</span>
                    <div className="col-span-7">
                      <input
                        type="text"
                        placeholder="..."
                        value={company}
                        onChange={(e) => setCompany(e.target.value)}
                        className="w-full bg-[#162838] border border-[#223c56] text-slate-200 text-base md:text-xs rounded px-2.5 py-1.5 focus:border-[#2e70e9] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Раб. тел. */}
                  <div className="grid grid-cols-12 gap-2 items-center text-xs">
                    <span className="col-span-5 text-slate-400 font-medium">Раб. тел.</span>
                    <div className="col-span-7 flex items-center gap-1.5">
                      {phone && (
                        <>
                          <a
                            href={`tel:${phone.replace(/\s+/g, "")}`}
                            title="Позвонить контакту"
                            className="p-1.5 rounded bg-blue-950/80 border border-blue-800/60 text-blue-400 hover:bg-blue-900 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </a>

                          <button
                            type="button"
                            onClick={() => {
                              setPreferredWhatsappPhone(phone);
                              setRightView("whatsapp");
                              setMobileActiveTab("right");
                            }}
                            title="Открыть диалог в WhatsApp по этому номеру"
                            className="p-1.5 rounded bg-emerald-950/70 border border-emerald-800/60 text-emerald-400 hover:bg-emerald-900/80 transition-colors cursor-pointer flex items-center justify-center shrink-0"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <input
                        type="text"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+7..."
                        className="flex-1 min-w-0 bg-[#162838] border border-[#223c56] text-blue-400 font-medium text-base md:text-xs rounded px-2.5 py-1.5 focus:border-[#2e70e9] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Email раб. */}
                  <div className="grid grid-cols-12 gap-2 items-center text-xs">
                    <span className="col-span-5 text-slate-400 font-medium">Email раб.</span>
                    <div className="col-span-7 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsEmailComposeOpen(true)}
                        title={
                          email
                            ? `Написать письмо на ${email}`
                            : "Написать письмо на Email"
                        }
                        className="p-1.5 rounded bg-indigo-950/80 border border-indigo-800/60 text-indigo-300 hover:bg-indigo-900 transition-colors cursor-pointer flex items-center justify-center shrink-0"
                      >
                        <Mail className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="email"
                        placeholder="..."
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="flex-1 min-w-0 bg-[#162838] border border-[#223c56] text-slate-200 text-base md:text-xs rounded px-2.5 py-1.5 focus:border-[#2e70e9] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Должность */}
                  <div className="grid grid-cols-12 gap-2 items-center text-xs">
                    <span className="col-span-5 text-slate-400 font-medium">Должность</span>
                    <div className="col-span-7">
                      <input
                        type="text"
                        placeholder="..."
                        value={(contactCustomFields["Должность"] as string) || ""}
                        onChange={(e) =>
                          setContactCustomFields((prev) => ({
                            ...prev,
                            Должность: e.target.value,
                          }))
                        }
                        className="w-full bg-[#162838] border border-[#223c56] text-slate-200 text-base md:text-xs rounded px-2.5 py-1.5 focus:border-[#2e70e9] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Теги контакта (Contact Tags — 100% synced with DealDrawer) */}
                  <div className="grid grid-cols-12 gap-2 items-start text-xs pt-1">
                    <span className="col-span-5 text-slate-400 font-medium pt-1.5 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>Теги контакта</span>
                    </span>

                    <div className="col-span-7 space-y-2">
                      {/* Selected Contact Tags Pills */}
                      <div className="flex flex-wrap gap-1.5">
                        {contactTags.length === 0 ? (
                          <span className="text-[11px] text-slate-500 italic py-0.5">
                            Нет тегов у контакта
                          </span>
                        ) : (
                          contactTags.map((tag, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 text-xs font-semibold shadow-xs"
                            >
                              <span>#{tag}</span>
                              <button
                                type="button"
                                onClick={() => handleRemoveContactTag(idx)}
                                className="text-emerald-400 hover:text-rose-400 p-0.5 transition-colors cursor-pointer"
                                title="Удалить тег"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))
                        )}
                      </div>

                      {/* Input with Autocomplete Dropdown */}
                      <div className="relative">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={contactTagInput}
                            onChange={(e) => {
                              setContactTagInput(e.target.value);
                              setShowContactTagSuggestions(true);
                            }}
                            onFocus={() => setShowContactTagSuggestions(true)}
                            onBlur={() => setTimeout(() => setShowContactTagSuggestions(false), 180)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddContactTag(contactTagInput);
                              }
                            }}
                            placeholder="Введите тег (например: Не квалифицированный)..."
                            className="w-full bg-[#162838] border border-[#223c56] text-slate-200 text-base md:text-xs rounded px-2.5 py-1.5 focus:border-emerald-500 focus:outline-none"
                          />
                          {contactTagInput.trim() && (
                            <button
                              type="button"
                              onClick={() => handleAddContactTag(contactTagInput)}
                              className="px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {/* Autocomplete Dropdown */}
                        {showContactTagSuggestions &&
                          contactTagInput.trim().length > 0 &&
                          knownContactTags.filter(
                            (sug) =>
                              sug.toLowerCase().includes(contactTagInput.toLowerCase().trim()) &&
                              !contactTags.includes(sug)
                          ).length > 0 && (
                            <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-[#0f1d2b] border border-[#223c56] rounded-xl shadow-xl p-1.5 max-h-40 overflow-y-auto">
                              <div className="text-[10px] font-bold text-slate-400 px-2 py-1 uppercase">
                                Подходящие теги
                              </div>
                              {knownContactTags
                                .filter(
                                  (sug) =>
                                    sug
                                      .toLowerCase()
                                      .includes(contactTagInput.toLowerCase().trim()) &&
                                    !contactTags.includes(sug)
                                )
                                .map((sug, sIdx) => (
                                  <button
                                    key={sIdx}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      handleAddContactTag(sug);
                                      setShowContactTagSuggestions(false);
                                    }}
                                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-[#1a334d] hover:text-emerald-300 flex items-center justify-between transition-colors cursor-pointer"
                                  >
                                    <span>{sug}</span>
                                    <Plus className="w-3 h-3 text-emerald-400" />
                                  </button>
                                ))}
                            </div>
                          )}
                      </div>

                      {/* 3 Quick Tag Buttons */}
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        <span className="text-[10px] text-slate-500 font-medium">Быстрый тег:</span>
                        {quickContactTags.slice(0, 3).map((qTag, qIdx) => {
                          const isAssigned = contactTags.includes(qTag);
                          return (
                            <button
                              key={qIdx}
                              type="button"
                              disabled={isAssigned}
                              onClick={() => handleAddContactTag(qTag)}
                              className={`text-[11px] px-2 py-0.5 rounded border transition-colors cursor-pointer flex items-center gap-1 ${
                                isAssigned
                                  ? "bg-[#11202f] text-slate-600 border-[#1a2d3f] cursor-default"
                                  : "bg-[#14283c] hover:bg-[#1c3954] text-emerald-300 border-emerald-800/60"
                              }`}
                              title={isAssigned ? "Уже добавлен" : `Добавить тег «${qTag}»`}
                            >
                              <span>+{qTag}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Все кастомные поля контакта (Город, Статус, Источник и др.) */}
                  {customContactDefs
                    .filter((f) => !["Должность", "Имя контакта", "Телефон", "Email"].includes(f.name))
                    .map((def) => {
                      const val = (contactCustomFields[def.name] as string) || "";
                      const opts = def.options || [];
                      return (
                        <div key={def.id} className="grid grid-cols-12 gap-2 items-center text-xs">
                          <span
                            className="col-span-5 text-slate-400 font-medium truncate"
                            title={def.name}
                          >
                            {def.name}
                          </span>
                          <div className="col-span-7">
                            {def.fieldType === "SELECT" ? (
                              <select
                                value={val}
                                onChange={(e) =>
                                  setContactCustomFields((prev) => ({
                                    ...prev,
                                    [def.name]: e.target.value,
                                  }))
                                }
                                className="w-full bg-[#162838] border border-[#223c56] text-slate-200 text-base md:text-xs rounded px-2.5 py-1.5 focus:border-[#2e70e9] focus:outline-none cursor-pointer"
                              >
                                <option value="">...</option>
                                {opts.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                                {val && !opts.includes(val) && (
                                  <option value={val}>{val}</option>
                                )}
                              </select>
                            ) : def.fieldType === "DATE" ? (
                              <input
                                type="date"
                                value={val}
                                onChange={(e) =>
                                  setContactCustomFields((prev) => ({
                                    ...prev,
                                    [def.name]: e.target.value,
                                  }))
                                }
                                className="w-full bg-[#162838] border border-[#223c56] text-slate-200 text-base md:text-xs rounded px-2.5 py-1.5 focus:border-[#2e70e9] focus:outline-none cursor-pointer"
                              />
                            ) : def.fieldType === "NUMBER" ? (
                              <input
                                type="number"
                                placeholder="..."
                                value={val}
                                onChange={(e) =>
                                  setContactCustomFields((prev) => ({
                                    ...prev,
                                    [def.name]: e.target.value,
                                  }))
                                }
                                className="w-full bg-[#162838] border border-[#223c56] text-slate-200 text-base md:text-xs rounded px-2.5 py-1.5 focus:border-[#2e70e9] focus:outline-none"
                              />
                            ) : (
                              <div className="flex items-center gap-1.5">
                                {isPhoneFieldName(def.name) && normalizePhoneValue(val) && (
                                  <>
                                    <a
                                      href={`tel:${val.replace(/\s+/g, "")}`}
                                      title={`Позвонить (${def.name})`}
                                      className="p-1.5 rounded bg-blue-950/80 border border-blue-800/60 text-blue-400 hover:bg-blue-900 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
                                    >
                                      <Phone className="w-3.5 h-3.5" />
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPreferredWhatsappPhone(val);
                                        setRightView("whatsapp");
                                        setMobileActiveTab("right");
                                      }}
                                      title={`Написать в WhatsApp (${def.name})`}
                                      className="p-1.5 rounded bg-emerald-950/70 border border-emerald-800/60 text-emerald-400 hover:bg-emerald-900/80 transition-colors cursor-pointer flex items-center justify-center shrink-0"
                                    >
                                      <MessageCircle className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                                <input
                                  type="text"
                                  placeholder="..."
                                  value={val}
                                  onChange={(e) =>
                                    setContactCustomFields((prev) => ({
                                      ...prev,
                                      [def.name]: e.target.value,
                                    }))
                                  }
                                  className="flex-1 min-w-0 bg-[#162838] border border-[#223c56] text-slate-200 text-base md:text-xs rounded px-2.5 py-1.5 focus:border-[#2e70e9] focus:outline-none"
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}

                  {/* Quick link to field settings */}
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setIsFieldSettingsOpen(true)}
                      className="text-xs text-[#2e70e9] hover:underline flex items-center gap-1 font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Настроить / добавить поля контакта</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-white rounded-xl p-3 text-slate-900">
                  <ContactDealsList
                    contactId={contact.id}
                    deals={contact.deals}
                    totalPaidBaseCurrency={contact.totalPaidBaseCurrency}
                    pipelines={pipelines}
                    users={users}
                    currentUserId={currentUserId}
                    onDealCreated={() => router.refresh()}
                  />
                </div>
              )}
            </div>

            {/* Bottom Save Bar (matches DealDrawer) */}
            {leftTab === "general" && (
              <div className="px-4 py-3 bg-[#122232] border-t border-[#1b324d] flex items-center justify-between gap-2 shrink-0 tg-safe-bottom">
                <button
                  type="button"
                  disabled={saving || !hasUnsavedChanges}
                  onClick={handleSave}
                  className="flex-1 min-h-[44px] md:min-h-[38px] px-4 py-2 bg-[#2e70e9] hover:bg-[#255ec4] text-white text-xs font-bold rounded-lg transition-colors disabled:opacity-40 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{saving ? "Сохранение..." : "Сохранить"}</span>
                </button>
                {hasUnsavedChanges && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleResetChanges}
                    className="min-h-[44px] md:min-h-[38px] px-3.5 py-2 bg-[#162838] hover:bg-[#1e3851] border border-[#223c56] text-slate-300 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    Отмена
                  </button>
                )}
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: Synchronized Timeline & WhatsApp Chat */}
          <div
            className={`col-span-12 md:col-span-7 bg-[#0b1622] flex flex-col min-h-0 overflow-hidden ${
              mobileActiveTab === "right" ? "flex" : "hidden md:flex"
            }`}
          >
            {/* Right Header Bar (Search + Feed / WhatsApp Toggle — identical to DealDrawer) */}
            <div className="px-3 sm:px-5 py-2 bg-[#0f1d2b] border-b border-[#1b324d] flex items-center justify-between gap-2 sm:gap-3 shrink-0">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={feedSearch}
                  onChange={(e) => setFeedSearch(e.target.value)}
                  placeholder="Поиск и фильтр"
                  className="w-full bg-[#162838] border border-[#223c56] text-slate-200 placeholder-slate-500 text-base md:text-xs rounded-lg pl-8 pr-3 py-1.5 focus:border-[#2e70e9] focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1 bg-[#162838] p-0.5 rounded-lg border border-[#223c56] shrink-0">
                <button
                  type="button"
                  onClick={() => setRightView("feed")}
                  className={`px-2.5 sm:px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                    rightView === "feed"
                      ? "bg-[#2e70e9] text-white shadow-xs"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Лента ({totalFeedEvents})
                </button>
                <button
                  type="button"
                  onClick={() => setRightView("whatsapp")}
                  className={`px-2.5 sm:px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                    rightView === "whatsapp"
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "text-slate-400 hover:text-emerald-300"
                  }`}
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </button>
              </div>
            </div>

            {/* Right Body */}
            {rightView === "feed" ? (
              <ContactTimeline
                contactId={contact.id}
                notes={contact.notes}
                payments={contact.payments}
                tasks={contact.tasks}
                feedSearch={feedSearch}
                onNoteAdded={() => router.refresh()}
                onOpenWhatsApp={() => setRightView("whatsapp")}
              />
            ) : (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <EmbeddedWhatsappChat
                  contactId={contact.id}
                  contactName={name || contact.name}
                  contactPhone={phone || contact.phone}
                  contactPhones={availablePhones}
                  initialPhone={preferredWhatsappPhone}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Field Settings Modal (same as DealDrawer) */}
      <DealFieldSettingsModal
        isOpen={isFieldSettingsOpen}
        onClose={() => setIsFieldSettingsOpen(false)}
        dealFields={customDealDefs}
        contactFields={customContactDefs}
        isAdmin={isAdmin}
        onFieldsChanged={() => {
          loadFieldDefs();
          router.refresh();
        }}
      />

      {/* Gmail-style Email Compose Widget */}
      <EmailComposeWidget
        isOpen={isEmailComposeOpen}
        initialTo={email}
        contactId={contact.id}
        contactName={name || contact.name}
        onClose={() => setIsEmailComposeOpen(false)}
        onSent={() => {
          setEmailSentToast(true);
          setTimeout(() => setEmailSentToast(false), 3000);
          router.refresh();
        }}
      />

      {emailSentToast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] bg-emerald-600 text-white text-xs font-semibold px-4 py-2.5 rounded-full shadow-xl flex items-center gap-2 pointer-events-none">
          <Check className="w-4 h-4" />
          Письмо отправлено и сохранено в ленте
        </div>
      )}
    </div>,
    document.body
  );
}
