"use client";

import { useState, useMemo } from "react";
import { ContactDetail, CustomFieldDef } from "../types";
import { formatCurrency, formatDate } from "@/lib/utils";
import { deleteContact } from "../actions";
import { StageType } from "@prisma/client";
import {
  Phone,
  Building,
  User,
  ArrowUpDown,
  Trash2,
  CreditCard,
  Search,
  Calendar,
  ChevronRight,
  MapPin,
  Tag,
  Filter,
  X,
} from "lucide-react";

interface ContactsTableProps {
  contacts: ContactDetail[];
  customFieldDefs?: CustomFieldDef[];
  isAdmin: boolean;
  onSelectContact: (contact: ContactDetail) => void;
  onContactDeleted?: () => void;
}

type SortField = "name" | "totalPaid" | "createdAt" | "dealsCount";
type SortOrder = "asc" | "desc";

function parseFieldOptions(raw: any): string[] {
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

function getContactCity(contact: ContactDetail): string {
  const cf = (contact.customFields as Record<string, any>) || {};
  if (typeof cf["Город"] === "string" && cf["Город"].trim()) return cf["Город"].trim();
  for (const [k, v] of Object.entries(cf)) {
    if (/город/i.test(k) && typeof v === "string" && v.trim()) {
      return v.trim();
    }
  }
  return "";
}

function getContactClientStatus(contact: ContactDetail): string {
  const cf = (contact.customFields as Record<string, any>) || {};
  if (typeof cf["Статус"] === "string" && cf["Статус"].trim()) return cf["Статус"].trim();
  if (typeof cf["Тип клиента"] === "string" && cf["Тип клиента"].trim()) {
    return cf["Тип клиента"].trim();
  }
  for (const [k, v] of Object.entries(cf)) {
    if (/статус|тип.*клиент/i.test(k) && typeof v === "string" && v.trim()) {
      return v.trim();
    }
  }
  return "";
}

function getContactTags(contact: ContactDetail): string[] {
  if (Array.isArray(contact.tags) && contact.tags.length > 0) {
    return contact.tags;
  }
  const cf = (contact.customFields as Record<string, any>) || {};
  if (Array.isArray(cf.tags)) {
    return cf.tags.filter((t: unknown): t is string => typeof t === "string" && t.trim().length > 0);
  }
  return [];
}

function getStatusBadgeClasses(status: string): string {
  const lower = status.toLowerCase();
  if (lower.includes("клиент") || lower.includes("постоян") || lower.includes("актив")) {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (lower.includes("лид") || lower.includes("нов")) {
    return "bg-blue-50 text-blue-700 border-blue-200";
  }
  if (lower.includes("отказ") || lower.includes("не целевой") || lower.includes("спам")) {
    return "bg-rose-50 text-rose-700 border-rose-200";
  }
  if (lower.includes("партн") || lower.includes("vip")) {
    return "bg-purple-50 text-purple-700 border-purple-200";
  }
  return "bg-slate-100 text-slate-700 border-slate-200";
}

export function ContactsTable({
  contacts,
  customFieldDefs = [],
  isAdmin,
  onSelectContact,
  onContactDeleted,
}: ContactsTableProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState("");
  const [selectedStatus, setSelectedStatus] = useState("");
  const [selectedCity, setSelectedCity] = useState("");
  const [sortField, setSortField] = useState<SortField>("createdAt");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Collect all available options for Tag, Status, and City filters
  const { allTags, allStatuses, allCities } = useMemo(() => {
    const tagSet = new Set<string>();
    const statusSet = new Set<string>();
    const citySet = new Set<string>();

    // Include configured field options from CustomFieldDefinition
    for (const def of customFieldDefs) {
      if (/статус|тип.*клиент/i.test(def.name)) {
        parseFieldOptions(def.options).forEach((opt) => statusSet.add(opt));
      }
      if (/город/i.test(def.name)) {
        parseFieldOptions(def.options).forEach((opt) => citySet.add(opt));
      }
    }

    for (const c of contacts) {
      getContactTags(c).forEach((t) => tagSet.add(t));
      const st = getContactClientStatus(c);
      if (st) statusSet.add(st);
      const city = getContactCity(c);
      if (city) citySet.add(city);
    }

    return {
      allTags: Array.from(tagSet).sort((a, b) => a.localeCompare(b, "ru")),
      allStatuses: Array.from(statusSet).sort((a, b) => a.localeCompare(b, "ru")),
      allCities: Array.from(citySet).sort((a, b) => a.localeCompare(b, "ru")),
    };
  }, [contacts, customFieldDefs]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || selectedTag || selectedStatus || selectedCity
  );

  const resetFilters = () => {
    setSearchQuery("");
    setSelectedTag("");
    setSelectedStatus("");
    setSelectedCity("");
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortOrder("desc");
    }
  };

  const filteredAndSortedContacts = useMemo(() => {
    let result = [...contacts];

    // Filter by tag
    if (selectedTag) {
      result = result.filter((c) => getContactTags(c).includes(selectedTag));
    }

    // Filter by client status
    if (selectedStatus) {
      result = result.filter(
        (c) => getContactClientStatus(c).toLowerCase() === selectedStatus.toLowerCase()
      );
    }

    // Filter by city
    if (selectedCity) {
      result = result.filter(
        (c) => getContactCity(c).toLowerCase() === selectedCity.toLowerCase()
      );
    }

    // Search across name, phone, company, email, tags, client status, city, active deal stage
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((c) => {
        const city = getContactCity(c).toLowerCase();
        const status = getContactClientStatus(c).toLowerCase();
        const tags = getContactTags(c);
        const activeStage = c.deals
          .find((d) => d.stage.type === StageType.OPEN)
          ?.stage.name.toLowerCase();

        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.company && c.company.toLowerCase().includes(q)) ||
          (c.email && c.email.toLowerCase().includes(q)) ||
          city.includes(q) ||
          status.includes(q) ||
          (activeStage && activeStage.includes(q)) ||
          tags.some((t) => t.toLowerCase().includes(q))
        );
      });
    }

    // Sort
    result.sort((a, b) => {
      let comparison = 0;
      if (sortField === "name") {
        comparison = a.name.localeCompare(b.name, "ru");
      } else if (sortField === "totalPaid") {
        comparison = a.totalPaidBaseCurrency - b.totalPaidBaseCurrency;
      } else if (sortField === "dealsCount") {
        comparison = a.deals.length - b.deals.length;
      } else if (sortField === "createdAt") {
        comparison =
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }
      return sortOrder === "asc" ? comparison : -comparison;
    });

    return result;
  }, [
    contacts,
    searchQuery,
    selectedTag,
    selectedStatus,
    selectedCity,
    sortField,
    sortOrder,
  ]);

  const handleDelete = async (e: React.MouseEvent, contact: ContactDetail) => {
    e.stopPropagation();
    if (!isAdmin) return;

    if (!confirm(`Вы действительно хотите удалить контакт «${contact.name}»?`)) {
      return;
    }

    setDeletingId(contact.id);
    const res = await deleteContact(contact.id);
    setDeletingId(null);

    if (!res.success) {
      alert(res.error || "Ошибка удаления");
    } else if (onContactDeleted) {
      onContactDeleted();
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Search and Filters Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3 shadow-xs space-y-2.5">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по имени, телефону, компании, тегам, статусу или городу..."
              className="w-full min-h-[44px] md:min-h-[38px] pl-9 pr-8 py-2 text-base md:text-xs bg-slate-50/70 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Очистить поиск"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Sort Select */}
          <div className="flex items-center gap-2 text-xs text-slate-500 shrink-0">
            <span className="shrink-0 hidden sm:inline">Сортировка:</span>
            <select
              value={`${sortField}-${sortOrder}`}
              onChange={(e) => {
                const [field, order] = e.target.value.split("-") as [SortField, SortOrder];
                setSortField(field);
                setSortOrder(order);
              }}
              className="flex-1 lg:flex-none min-h-[44px] md:min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-base md:text-xs text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="createdAt-desc">Сначала новые контакты</option>
              <option value="createdAt-asc">Сначала старые контакты</option>
              <option value="name-asc">По имени (А-Я)</option>
              <option value="name-desc">По имени (Я-А)</option>
              <option value="totalPaid-desc">По сумме оплат (убывание)</option>
              <option value="totalPaid-asc">По сумме оплат (возрастание)</option>
              <option value="dealsCount-desc">По количеству сделок</option>
            </select>
          </div>
        </div>

        {/* Filter Controls Row: Tags, Status, City */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 mr-0.5">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <span>Фильтры:</span>
          </div>

          {/* Tag Filter */}
          <select
            value={selectedTag}
            onChange={(e) => setSelectedTag(e.target.value)}
            aria-label="Фильтр по тегу"
            className={`min-h-[40px] md:min-h-[34px] px-2.5 py-1 rounded-xl border text-base md:text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer transition-colors ${
              selectedTag
                ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                : "bg-slate-50/70 border-slate-200 text-slate-700"
            }`}
          >
            <option value="">Все теги ({allTags.length})</option>
            {allTags.map((tag) => (
              <option key={tag} value={tag}>
                #{tag}
              </option>
            ))}
          </select>

          {/* Status Filter */}
          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            aria-label="Фильтр по статусу клиента"
            className={`min-h-[40px] md:min-h-[34px] px-2.5 py-1 rounded-xl border text-base md:text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer transition-colors ${
              selectedStatus
                ? "bg-blue-50 border-blue-300 text-blue-800"
                : "bg-slate-50/70 border-slate-200 text-slate-700"
            }`}
          >
            <option value="">Все статусы ({allStatuses.length})</option>
            {allStatuses.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>

          {/* City Filter */}
          <select
            value={selectedCity}
            onChange={(e) => setSelectedCity(e.target.value)}
            aria-label="Фильтр по городу"
            className={`min-h-[40px] md:min-h-[34px] px-2.5 py-1 rounded-xl border text-base md:text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer transition-colors ${
              selectedCity
                ? "bg-indigo-50 border-indigo-300 text-indigo-800"
                : "bg-slate-50/70 border-slate-200 text-slate-700"
            }`}
          >
            <option value="">Все города ({allCities.length})</option>
            {allCities.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <>
              <button
                type="button"
                onClick={resetFilters}
                className="min-h-[40px] md:min-h-[34px] px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Сбросить</span>
              </button>
              <span className="text-[11px] text-slate-500 ml-auto">
                Найдено: <strong className="text-slate-800">{filteredAndSortedContacts.length}</strong> из {contacts.length}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Mobile Compact Vertical Cards (< 768px) */}
      <div className="md:hidden space-y-2.5">
        {filteredAndSortedContacts.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 py-10 px-4 text-center text-slate-400 text-xs shadow-xs">
            {hasActiveFilters
              ? "По выбранным фильтрам контакты не найдены."
              : "Контакты не найдены. Создайте первый контакт с помощью кнопки выше."}
          </div>
        ) : (
          filteredAndSortedContacts.map((contact) => {
            const city = getContactCity(contact);
            const clientStatus = getContactClientStatus(contact);
            const tags = getContactTags(contact);
            const activeDeal = contact.deals.find((d) => d.stage.type === StageType.OPEN);

            return (
              <div
                key={contact.id}
                onClick={() => onSelectContact(contact)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectContact(contact);
                  }
                }}
                className="bg-white rounded-2xl border border-slate-200/80 p-3.5 shadow-xs active:bg-blue-50/50 transition-colors cursor-pointer space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-sm shrink-0">
                      {contact.name.charAt(0)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-sm text-slate-900 truncate">
                        {contact.name}
                      </div>
                      {contact.company && (
                        <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5 truncate">
                          <Building className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{contact.company}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0 -mr-1.5 -mt-1">
                    {isAdmin && (
                      <button
                        type="button"
                        title="Удалить контакт"
                        aria-label={`Удалить контакт ${contact.name}`}
                        onClick={(e) => handleDelete(e, contact)}
                        disabled={deletingId === contact.id}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 active:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                    <div className="min-w-[32px] min-h-[44px] flex items-center justify-center text-slate-300">
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </div>
                </div>

                {/* Phone & City */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 text-slate-800 font-semibold font-mono">
                    <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>{contact.phone}</span>
                  </div>
                  {city && (
                    <span className="inline-flex items-center gap-1 text-slate-600 text-[11px] font-medium">
                      <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                      <span>{city}</span>
                    </span>
                  )}
                </div>

                {/* Status + Active Stage + Tags */}
                {(clientStatus || activeDeal || tags.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {clientStatus && (
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getStatusBadgeClasses(
                          clientStatus
                        )}`}
                      >
                        {clientStatus}
                      </span>
                    )}
                    {activeDeal && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-medium">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: activeDeal.stage.color || "#3b82f6" }}
                        />
                        <span className="truncate max-w-[160px]">{activeDeal.stage.name}</span>
                      </span>
                    )}
                    {tags.map((tag, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}

                {/* Bottom row: Manager, Paid, Created */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-medium border border-slate-200/80 truncate">
                      <User className="w-3 h-3 text-slate-400 shrink-0" />
                      <span className="truncate">{contact.assignedTo?.name || "Не назначен"}</span>
                    </span>
                    <span className="font-black text-emerald-600 flex items-center gap-1 shrink-0">
                      <CreditCard className="w-3.5 h-3.5 text-emerald-500" />
                      <span>{formatCurrency(contact.totalPaidBaseCurrency, "KZT")}</span>
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400 flex items-center gap-1 shrink-0">
                    <Calendar className="w-3 h-3" />
                    <span>{formatDate(contact.createdAt)}</span>
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table Container (>= 768px) */}
      <div className="hidden md:block bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 text-slate-600 font-semibold border-b border-slate-200 uppercase tracking-wider text-[11px] select-none">
              <tr>
                <th
                  onClick={() => handleSort("name")}
                  className="py-3 px-4 cursor-pointer hover:bg-slate-100 transition-colors"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Имя клиента</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </div>
                </th>
                <th className="py-3 px-4">Номер телефона</th>
                <th className="py-3 px-4">Город</th>
                <th className="py-3 px-4">Статус</th>
                <th className="py-3 px-4">Теги</th>
                <th className="py-3 px-4">Ответственный</th>
                <th
                  onClick={() => handleSort("totalPaid")}
                  className="py-3 px-4 cursor-pointer hover:bg-slate-100 transition-colors"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Сумма оплат</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort("createdAt")}
                  className="py-3 px-4 cursor-pointer hover:bg-slate-100 transition-colors"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Дата создания</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </div>
                </th>
                <th className="py-3 px-3 text-right">
                  <span className="sr-only">Действия</span>
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {filteredAndSortedContacts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400 text-xs">
                    {hasActiveFilters
                      ? "По выбранным фильтрам контакты не найдены."
                      : "Контакты не найдены. Создайте первый контакт с помощью кнопки выше."}
                  </td>
                </tr>
              ) : (
                filteredAndSortedContacts.map((contact) => {
                  const city = getContactCity(contact);
                  const clientStatus = getContactClientStatus(contact);
                  const tags = getContactTags(contact);
                  const activeDeal = contact.deals.find(
                    (d) => d.stage.type === StageType.OPEN
                  );

                  return (
                    <tr
                      key={contact.id}
                      onClick={() => onSelectContact(contact)}
                      className="hover:bg-blue-50/40 transition-colors cursor-pointer group"
                    >
                      {/* 1. Имя клиента */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-xl bg-slate-100 group-hover:bg-blue-100 text-slate-700 group-hover:text-blue-700 flex items-center justify-center font-bold text-xs shrink-0 transition-colors">
                            {contact.name.charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 group-hover:text-blue-700 transition-colors truncate max-w-[200px]">
                              {contact.name}
                            </div>
                            {contact.company && (
                              <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5 truncate max-w-[200px]">
                                <Building className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="truncate">{contact.company}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 2. Номер телефона */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-mono font-semibold text-slate-800">
                          <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>{contact.phone}</span>
                        </div>
                        {contact.email && (
                          <div className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[180px]">
                            {contact.email}
                          </div>
                        )}
                      </td>

                      {/* 3. Город */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {city ? (
                          <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>{city}</span>
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>

                      {/* 4. Статус (статус клиента + активный этап воронки, если есть сделка в работе) */}
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col items-start gap-1">
                          {clientStatus ? (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${getStatusBadgeClasses(
                                clientStatus
                              )}`}
                            >
                              {clientStatus}
                            </span>
                          ) : !activeDeal ? (
                            <span className="text-slate-300">—</span>
                          ) : null}

                          {activeDeal && (
                            <span
                              title={`Воронка: ${activeDeal.pipeline.name}`}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200/80 text-[11px] font-medium whitespace-nowrap max-w-[190px]"
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: activeDeal.stage.color || "#3b82f6" }}
                              />
                              <span className="truncate">{activeDeal.stage.name}</span>
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 5. Теги */}
                      <td className="py-3.5 px-4">
                        {tags.length > 0 ? (
                          <div className="flex flex-wrap gap-1 max-w-[220px]">
                            {tags.map((tag, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold whitespace-nowrap"
                              >
                                <Tag className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
                                <span>{tag}</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>

                      {/* 6. Ответственный */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-medium border border-slate-200/80">
                          <User className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{contact.assignedTo?.name || "Не назначен"}</span>
                        </span>
                      </td>

                      {/* 7. Сумма оплат */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            contact.totalPaidBaseCurrency > 0
                              ? "text-emerald-600"
                              : "text-slate-400"
                          }`}
                        >
                          {formatCurrency(contact.totalPaidBaseCurrency, "KZT")}
                        </span>
                      </td>

                      {/* 8. Дата создания */}
                      <td className="py-3.5 px-4 whitespace-nowrap text-slate-500">
                        <div className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{formatDate(contact.createdAt)}</span>
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-3 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          {isAdmin && (
                            <button
                              type="button"
                              title="Удалить контакт"
                              onClick={(e) => handleDelete(e, contact)}
                              disabled={deletingId === contact.id}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                          <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-blue-500 transition-colors" />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
