import * as XLSX from "xlsx";
import { ContactDetail, CustomFieldDef } from "@/modules/contacts/types";
import { StageType } from "@prisma/client";

export type ExportFormat = "xlsx" | "csv";
export type CsvDelimiter = ";" | ",";

export interface ContactsExportFilters {
  assignedToId?: string; // "" | "UNASSIGNED" | userId
  status?: string; // "" | client status
  tags?: string[]; // selected tags
  tagMatchMode?: "any" | "all";
  city?: string;
  pipelineId?: string; // "" | "NO_DEALS" | "HAS_OPEN_DEAL" | pipelineId
  stageId?: string;
  dateFrom?: string; // YYYY-MM-DD
  dateTo?: string; // YYYY-MM-DD
  onlyWithPayments?: boolean;
  onlyWithEmail?: boolean;
  searchQuery?: string;
}

export interface ExportColumnDef {
  id: string;
  label: string;
  isCustom?: boolean;
  defaultSelected?: boolean;
}

export const STANDARD_EXPORT_COLUMNS: ExportColumnDef[] = [
  { id: "name", label: "Имя клиента", defaultSelected: true },
  { id: "company", label: "Компания", defaultSelected: true },
  { id: "phone", label: "Номер телефона", defaultSelected: true },
  { id: "email", label: "Email", defaultSelected: true },
  { id: "position", label: "Должность", defaultSelected: true },
  { id: "city", label: "Город", defaultSelected: true },
  { id: "status", label: "Статус клиента", defaultSelected: true },
  { id: "source", label: "Источник", defaultSelected: true },
  { id: "tags", label: "Теги", defaultSelected: true },
  { id: "assignedTo", label: "Ответственный", defaultSelected: true },
  { id: "activePipeline", label: "Воронка (активная)", defaultSelected: true },
  { id: "activeStage", label: "Этап сделки (активный)", defaultSelected: true },
  { id: "dealsCount", label: "Кол-во сделок", defaultSelected: true },
  { id: "totalPaid", label: "Сумма оплат (₸)", defaultSelected: true },
  { id: "createdAt", label: "Дата создания", defaultSelected: true },
];

const RESERVED_CUSTOM_KEYS = new Set([
  "tags",
  "должность",
  "город",
  "статус",
  "тип клиента",
  "источник",
  "источник лида",
  "имя контакта",
  "телефон",
  "email",
]);

export function getContactCity(contact: ContactDetail): string {
  const cf = (contact.customFields as Record<string, any>) || {};
  if (typeof cf["Город"] === "string" && cf["Город"].trim()) return cf["Город"].trim();
  for (const [k, v] of Object.entries(cf)) {
    if (/город/i.test(k) && typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

export function getContactStatus(contact: ContactDetail): string {
  const cf = (contact.customFields as Record<string, any>) || {};
  if (typeof cf["Статус"] === "string" && cf["Статус"].trim()) return cf["Статус"].trim();
  if (typeof cf["Тип клиента"] === "string" && cf["Тип клиента"].trim()) {
    return cf["Тип клиента"].trim();
  }
  for (const [k, v] of Object.entries(cf)) {
    if (/статус|тип.*клиент/i.test(k) && typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

export function getContactSource(contact: ContactDetail): string {
  const cf = (contact.customFields as Record<string, any>) || {};
  if (typeof cf["Источник"] === "string" && cf["Источник"].trim()) return cf["Источник"].trim();
  if (typeof cf["Источник лида"] === "string" && cf["Источник лида"].trim()) {
    return cf["Источник лида"].trim();
  }
  for (const [k, v] of Object.entries(cf)) {
    if (/источник/i.test(k) && typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

export function getContactPosition(contact: ContactDetail): string {
  const cf = (contact.customFields as Record<string, any>) || {};
  if (typeof cf["Должность"] === "string" && cf["Должность"].trim()) {
    return cf["Должность"].trim();
  }
  return "";
}

export function getContactTagsList(contact: ContactDetail): string[] {
  if (Array.isArray(contact.tags) && contact.tags.length > 0) {
    return contact.tags;
  }
  const cf = (contact.customFields as Record<string, any>) || {};
  if (Array.isArray(cf.tags)) {
    return cf.tags.filter((t: unknown): t is string => typeof t === "string" && t.trim().length > 0);
  }
  return [];
}

/**
 * Builds full list of exportable columns: standard + all extra custom fields (e.g. Номер Ватсапп).
 */
export function buildExportColumns(
  customFieldDefs: CustomFieldDef[] = [],
  contacts: ContactDetail[] = []
): ExportColumnDef[] {
  const cols: ExportColumnDef[] = [...STANDARD_EXPORT_COLUMNS];
  const addedLower = new Set<string>(RESERVED_CUSTOM_KEYS);

  const pushCustom = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();
    if (addedLower.has(lower)) return;
    addedLower.add(lower);
    cols.push({
      id: `cf:${trimmed}`,
      label: trimmed,
      isCustom: true,
      defaultSelected: true,
    });
  };

  for (const def of customFieldDefs) {
    pushCustom(def.name);
  }

  for (const c of contacts) {
    const cf = (c.customFields as Record<string, any>) || {};
    for (const [k, v] of Object.entries(cf)) {
      if (v !== null && v !== undefined && String(v).trim() !== "") {
        pushCustom(k);
      }
    }
  }

  return cols;
}

/**
 * Applies amoCRM-style export filters to a contacts array.
 */
export function filterContactsForExport(
  contacts: ContactDetail[],
  filters: ContactsExportFilters
): ContactDetail[] {
  return contacts.filter((c) => {
    // 1. Assigned manager
    if (filters.assignedToId) {
      if (filters.assignedToId === "UNASSIGNED") {
        if (c.assignedToId) return false;
      } else if (c.assignedToId !== filters.assignedToId) {
        return false;
      }
    }

    // 2. Client status
    if (filters.status) {
      if (getContactStatus(c).toLowerCase() !== filters.status.toLowerCase()) {
        return false;
      }
    }

    // 3. City
    if (filters.city) {
      if (getContactCity(c).toLowerCase() !== filters.city.toLowerCase()) {
        return false;
      }
    }

    // 4. Tags (any / all)
    if (filters.tags && filters.tags.length > 0) {
      const cTags = getContactTagsList(c).map((t) => t.toLowerCase());
      const wanted = filters.tags.map((t) => t.toLowerCase());
      if (filters.tagMatchMode === "all") {
        if (!wanted.every((w) => cTags.includes(w))) return false;
      } else {
        if (!wanted.some((w) => cTags.includes(w))) return false;
      }
    }

    // 5. Pipeline & Stage
    if (filters.pipelineId) {
      if (filters.pipelineId === "NO_DEALS") {
        if (c.deals.length > 0) return false;
      } else if (filters.pipelineId === "HAS_OPEN_DEAL") {
        if (!c.deals.some((d) => d.stage.type === StageType.OPEN)) return false;
      } else {
        const inPipeline = c.deals.filter((d) => d.pipeline.id === filters.pipelineId);
        if (inPipeline.length === 0) return false;
        if (filters.stageId && !inPipeline.some((d) => d.stage.id === filters.stageId)) {
          return false;
        }
      }
    }

    // 6. Created date range
    if (filters.dateFrom) {
      const fromTs = new Date(`${filters.dateFrom}T00:00:00`).getTime();
      if (!isNaN(fromTs) && new Date(c.createdAt).getTime() < fromTs) return false;
    }
    if (filters.dateTo) {
      const toTs = new Date(`${filters.dateTo}T23:59:59.999`).getTime();
      if (!isNaN(toTs) && new Date(c.createdAt).getTime() > toTs) return false;
    }

    // 7. Only with payments
    if (filters.onlyWithPayments && !(c.totalPaidBaseCurrency > 0)) {
      return false;
    }

    // 8. Only with email
    if (filters.onlyWithEmail && !c.email?.trim()) {
      return false;
    }

    // 9. Search query
    if (filters.searchQuery?.trim()) {
      const q = filters.searchQuery.toLowerCase().trim();
      const haystack = [
        c.name,
        c.phone,
        c.company || "",
        c.email || "",
        getContactCity(c),
        getContactStatus(c),
        getContactSource(c),
        getContactTagsList(c).join(" "),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

function formatDateRu(d: Date | string): string {
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(dt.getDate())}.${pad(dt.getMonth() + 1)}.${dt.getFullYear()} ${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

export function extractRowForExport(
  contact: ContactDetail,
  columns: ExportColumnDef[]
): Record<string, string | number> {
  const activeDeal =
    contact.deals.find((d) => d.stage.type === StageType.OPEN) || contact.deals[0] || null;
  const cf = (contact.customFields as Record<string, any>) || {};
  const row: Record<string, string | number> = {};

  for (const col of columns) {
    if (col.id.startsWith("cf:")) {
      const key = col.id.slice(3);
      const raw = cf[key];
      row[col.label] =
        raw === null || raw === undefined
          ? ""
          : Array.isArray(raw)
          ? raw.join(", ")
          : String(raw);
      continue;
    }

    switch (col.id) {
      case "name":
        row[col.label] = contact.name || "";
        break;
      case "company":
        row[col.label] = contact.company || "";
        break;
      case "phone":
        row[col.label] = contact.phone || "";
        break;
      case "email":
        row[col.label] = contact.email || "";
        break;
      case "position":
        row[col.label] = getContactPosition(contact);
        break;
      case "city":
        row[col.label] = getContactCity(contact);
        break;
      case "status":
        row[col.label] = getContactStatus(contact);
        break;
      case "source":
        row[col.label] = getContactSource(contact);
        break;
      case "tags":
        row[col.label] = getContactTagsList(contact).join(", ");
        break;
      case "assignedTo":
        row[col.label] = contact.assignedTo?.name || "Не назначен";
        break;
      case "activePipeline":
        row[col.label] = activeDeal?.pipeline?.name || "";
        break;
      case "activeStage":
        row[col.label] = activeDeal?.stage?.name || "";
        break;
      case "dealsCount":
        row[col.label] = contact.deals.length;
        break;
      case "totalPaid":
        row[col.label] = Math.round(contact.totalPaidBaseCurrency || 0);
        break;
      case "createdAt":
        row[col.label] = formatDateRu(contact.createdAt);
        break;
      default:
        row[col.label] = "";
    }
  }

  return row;
}

export function generateContactsXlsxBuffer(
  contacts: ContactDetail[],
  columns: ExportColumnDef[]
): Uint8Array {
  const rows = contacts.map((c) => extractRowForExport(c, columns));
  const headers = columns.map((c) => c.label);

  const worksheet = XLSX.utils.json_to_sheet(rows, { header: headers });

  // Auto-calculate clean column widths
  worksheet["!cols"] = headers.map((header) => {
    let maxLen = header.length;
    for (const row of rows) {
      const val = row[header];
      const len = val !== undefined && val !== null ? String(val).length : 0;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 48) };
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Контакты");

  const out = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new Uint8Array(out);
}

export function generateContactsCsvString(
  contacts: ContactDetail[],
  columns: ExportColumnDef[],
  delimiter: CsvDelimiter = ";"
): string {
  const rows = contacts.map((c) => extractRowForExport(c, columns));
  const headers = columns.map((c) => c.label);

  const escapeCell = (val: string | number | undefined | null): string => {
    const str = val === null || val === undefined ? "" : String(val);
    if (
      str.includes(delimiter) ||
      str.includes('"') ||
      str.includes("\n") ||
      str.includes("\r")
    ) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(delimiter),
    ...rows.map((r) => headers.map((h) => escapeCell(r[h])).join(delimiter)),
  ];

  // UTF-8 BOM so Microsoft Excel on Windows/macOS opens Cyrillic cleanly
  return "\uFEFF" + lines.join("\r\n");
}
