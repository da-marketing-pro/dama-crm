import { BroadcastChannel } from "@prisma/client";
import { extractContactPhones, pickDefaultWhatsappPhone } from "@/lib/contactPhones";

export interface BroadcastAudienceFilter {
  mode?: "FILTER" | "MANUAL";
  tags?: string[];
  excludeTags?: string[];
  statuses?: string[];
  cities?: string[];
  pipelineId?: string;
  stageId?: string;
  assignedToId?: string;
  search?: string;
  selectedContactIds?: string[];
}

export interface AudienceContactInput {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  company: string | null;
  tags: string[];
  customFields: Record<string, unknown> | null;
  assignedToId: string | null;
  deals: { pipelineId: string; stageId: string }[];
}

export interface ResolvedRecipient {
  contactId: string;
  contactName: string;
  companyName: string | null;
  destination: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

export function isValidEmailAddress(raw?: string | null): boolean {
  if (!raw) return false;
  return EMAIL_RE.test(raw.trim());
}

export function getContactCustomFieldString(
  cf: Record<string, unknown> | null | undefined,
  keys: string[]
): string {
  if (!cf || typeof cf !== "object") return "";
  for (const k of keys) {
    const val = cf[k];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

export function getContactStatus(cf: Record<string, unknown> | null | undefined): string {
  return getContactCustomFieldString(cf, ["Статус", "статус", "Тип клиента", "status"]);
}

export function getContactCity(cf: Record<string, unknown> | null | undefined): string {
  return getContactCustomFieldString(cf, ["Город", "город", "city"]);
}

/**
 * Вычисляет список уникальных получателей для заданного канала и фильтра аудитории.
 */
export function resolveBroadcastRecipients(
  contacts: AudienceContactInput[],
  channel: BroadcastChannel,
  filter?: BroadcastAudienceFilter | null
): ResolvedRecipient[] {
  const f = filter || {};
  const mode = f.mode || "FILTER";
  const selectedSet = new Set(f.selectedContactIds || []);
  const includeTags = (f.tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean);
  const excludeTags = (f.excludeTags || []).map((t) => t.trim().toLowerCase()).filter(Boolean);
  const statuses = (f.statuses || []).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const cities = (f.cities || []).map((c) => c.trim().toLowerCase()).filter(Boolean);
  const search = (f.search || "").trim().toLowerCase();

  const seenDestinations = new Set<string>();
  const recipients: ResolvedRecipient[] = [];

  for (const contact of contacts) {
    if (mode === "MANUAL") {
      if (!selectedSet.has(contact.id)) continue;
    } else {
      const contactTagsLower = (contact.tags || []).map((t) => t.trim().toLowerCase());

      if (includeTags.length > 0) {
        const hasAny = includeTags.some((t) => contactTagsLower.includes(t));
        if (!hasAny) continue;
      }

      if (excludeTags.length > 0) {
        const hasExcluded = excludeTags.some((t) => contactTagsLower.includes(t));
        if (hasExcluded) continue;
      }

      if (statuses.length > 0) {
        const st = getContactStatus(contact.customFields).toLowerCase();
        if (!st || !statuses.includes(st)) continue;
      }

      if (cities.length > 0) {
        const ct = getContactCity(contact.customFields).toLowerCase();
        if (!ct || !cities.includes(ct)) continue;
      }

      if (f.pipelineId) {
        const inPipeline = contact.deals.some((d) =>
          f.stageId
            ? d.pipelineId === f.pipelineId && d.stageId === f.stageId
            : d.pipelineId === f.pipelineId
        );
        if (!inPipeline) continue;
      } else if (f.stageId) {
        const inStage = contact.deals.some((d) => d.stageId === f.stageId);
        if (!inStage) continue;
      }

      if (f.assignedToId && contact.assignedToId !== f.assignedToId) {
        continue;
      }

      if (search) {
        const haystack = [
          contact.name,
          contact.company || "",
          contact.phone || "",
          contact.email || "",
          ...(contact.tags || []),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(search)) continue;
      }
    }

    let destination = "";
    if (channel === BroadcastChannel.EMAIL) {
      const email = (contact.email || "").trim().toLowerCase();
      if (!isValidEmailAddress(email)) continue;
      destination = email;
    } else {
      const phones = extractContactPhones(contact.phone, contact.customFields);
      const picked = pickDefaultWhatsappPhone(phones);
      if (!picked || picked.replace(/\D/g, "").length < 10) continue;
      destination = picked;
    }

    const dedupKey =
      channel === BroadcastChannel.EMAIL
        ? destination.toLowerCase()
        : destination.replace(/\D/g, "").slice(-10);

    if (!dedupKey || seenDestinations.has(dedupKey)) continue;
    seenDestinations.add(dedupKey);

    recipients.push({
      contactId: contact.id,
      contactName: contact.name || destination,
      companyName: contact.company || null,
      destination,
    });
  }

  return recipients;
}

/**
 * Безопасные значения по умолчанию для имитации ручной рассылки человеком (анти-бан).
 */
export function getDefaultAntiBanSettings(channel: BroadcastChannel) {
  if (channel === BroadcastChannel.EMAIL) {
    return {
      humanMode: true,
      minDelaySec: 12,
      maxDelaySec: 28,
      batchSize: 20,
      batchPauseMin: 4,
      dailyLimit: 100,
      respectWorkHours: true,
      workHoursStart: 9,
      workHoursEnd: 20,
      checkWhatsappBeforeSend: false,
    };
  }
  return {
    humanMode: true,
    minDelaySec: 30,
    maxDelaySec: 75,
    batchSize: 15,
    batchPauseMin: 6,
    dailyLimit: 80,
    respectWorkHours: true,
    workHoursStart: 9,
    workHoursEnd: 20,
    checkWhatsappBeforeSend: true,
  };
}

/**
 * Подстановка переменных {{имя}}, {{компания}} и раскрытие спинтакса {Привет|Добрый день}.
 */
export function renderBroadcastText(
  template: string,
  vars: { name?: string | null; company?: string | null }
): string {
  if (!template) return "";
  const safeName = (vars.name || "").trim();
  const safeCompany = (vars.company || "").trim();

  let out = template
    .replace(/\{\{\s*(имя|name)\s*\}\}/gi, safeName)
    .replace(/\{\{\s*(компания|company)\s*\}\}/gi, safeCompany);

  // Спинтакс {вариант1|вариант2|вариант3} — не трогаем CSS-блоки без '|'
  out = out.replace(/\{([^{}|]+\|[^{}]+)\}/g, (_match, group: string) => {
    const options = group.split("|").map((s) => s.trim()).filter(Boolean);
    if (options.length === 0) return "";
    return options[Math.floor(Math.random() * options.length)];
  });

  return out;
}

export const DEFAULT_SIGNATURE_NAME = "Основная подпись";
export const DEFAULT_SIGNATURE_TEXT = "С уважением,\nДенис Бедарев";
export const DEFAULT_SIGNATURE_HTML =
  '<div style="font-family:Arial,sans-serif;font-size:13px;color:#334155;line-height:1.5;">С уважением,<br/><strong>Денис Бедарев</strong></div>';
