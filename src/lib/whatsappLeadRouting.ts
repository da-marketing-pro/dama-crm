export type LeadRoutingMatchMode = "EXACT_CODE" | "PREFIX_WILDCARD";

export interface WhatsappLeadRoutingRule {
  id: string;
  name: string;
  code: string;
  matchMode: LeadRoutingMatchMode;
  pipelineId: string;
  stageId?: string | null;
  tag?: string | null;
  source?: string | null;
  isActive: boolean;
  hitsCount: number;
  lastHitAt?: string | null;
  createdAt: string;
}

export interface MatchedLeadRoutingResult {
  rule: WhatsappLeadRoutingRule;
  matchedCode: string;
  resolvedTag: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Checks whether leadRoutingRules has already been initialized (either non-empty array or { initialized: true, rules: [...] }).
 */
export function isLeadRoutingInitialized(raw: unknown): boolean {
  if (Array.isArray(raw)) {
    return raw.length > 0;
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (obj.initialized === true) return true;
    if (Array.isArray(obj.rules) && obj.rules.length > 0) return true;
  }
  return false;
}

export function wrapLeadRoutingRules(rules: WhatsappLeadRoutingRule[]): {
  initialized: true;
  rules: WhatsappLeadRoutingRule[];
} {
  return { initialized: true, rules };
}

/**
 * Safely normalizes raw JSON from WhatsappInstance.leadRoutingRules.
 * Supports both legacy array `[...]` and wrapped `{ initialized: true, rules: [...] }`.
 */
export function normalizeLeadRoutingRules(raw: unknown): WhatsappLeadRoutingRule[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as Record<string, unknown>).rules)
    ? ((raw as Record<string, unknown>).rules as unknown[])
    : [];

  if (list.length === 0) return [];
  const rules: WhatsappLeadRoutingRule[] = [];

  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : "";
    const code = typeof obj.code === "string" && obj.code.trim() ? obj.code.trim() : "";
    const pipelineId =
      typeof obj.pipelineId === "string" && obj.pipelineId.trim() ? obj.pipelineId.trim() : "";
    if (!id || !code || !pipelineId) continue;

    const matchMode: LeadRoutingMatchMode =
      obj.matchMode === "PREFIX_WILDCARD" || code.endsWith("*")
        ? "PREFIX_WILDCARD"
        : "EXACT_CODE";

    rules.push({
      id,
      name:
        typeof obj.name === "string" && obj.name.trim()
          ? obj.name.trim()
          : `Код ${code}`,
      code,
      matchMode,
      pipelineId,
      stageId: typeof obj.stageId === "string" && obj.stageId.trim() ? obj.stageId.trim() : null,
      tag: typeof obj.tag === "string" && obj.tag.trim() ? obj.tag.trim() : null,
      source: typeof obj.source === "string" && obj.source.trim() ? obj.source.trim() : null,
      isActive: obj.isActive !== false,
      hitsCount: typeof obj.hitsCount === "number" && obj.hitsCount >= 0 ? obj.hitsCount : 0,
      lastHitAt: typeof obj.lastHitAt === "string" ? obj.lastHitAt : null,
      createdAt:
        typeof obj.createdAt === "string" ? obj.createdAt : new Date().toISOString(),
    });
  }

  return rules;
}

function normalizeDashesAndSpaces(str: string): string {
  return str
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, "-")
    .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, " ");
}

/**
 * Matches an incoming WhatsApp message text (and optional Meta Ads metadata) against active lead routing rules.
 * Priority: EXACT_CODE rules first (so DENKAZ-1 wins over DENKAZ-*), then PREFIX_WILDCARD.
 * Boundary-safe so DENKAZ-1 never falsely matches DENKAZ-10.
 */
export function matchWhatsappRoutingRule(
  textContent: string | null | undefined,
  rules: WhatsappLeadRoutingRule[]
): MatchedLeadRoutingResult | null {
  const text = normalizeDashesAndSpaces((textContent || "").trim());
  if (!text || rules.length === 0) return null;

  const activeRules = rules.filter((r) => r.isActive && r.code.trim().length > 0);
  if (activeRules.length === 0) return null;

  // Sort: EXACT_CODE before PREFIX_WILDCARD, and longer codes first
  const sorted = [...activeRules].sort((a, b) => {
    if (a.matchMode !== b.matchMode) {
      return a.matchMode === "EXACT_CODE" ? -1 : 1;
    }
    return b.code.length - a.code.length;
  });

  for (const rule of sorted) {
    const rawCode = normalizeDashesAndSpaces(rule.code.trim());

    if (rule.matchMode === "PREFIX_WILDCARD" || rawCode.endsWith("*")) {
      const prefix = rawCode.replace(/\*+$/, "").trim();
      if (!prefix) continue;
      // Match prefix + alphanumeric/dash/underscore suffix, e.g. DENKAZ-1, DENKAZ-25
      const pattern = new RegExp(
        `(?<![A-Za-zА-Яа-яЁё0-9_-])(${escapeRegExp(prefix)}[A-Za-zА-Яа-яЁё0-9_-]+)(?![A-Za-zА-Яа-яЁё0-9_-])`,
        "i"
      );
      const match = text.match(pattern);
      if (match && match[1]) {
        const matchedCode = match[1].toUpperCase();
        const resolvedTag = rule.tag?.trim() ? rule.tag.trim() : matchedCode;
        return { rule, matchedCode, resolvedTag };
      }
    } else {
      const pattern = new RegExp(
        `(?<![A-Za-zА-Яа-яЁё0-9_-])(${escapeRegExp(rawCode)})(?![A-Za-zА-Яа-яЁё0-9_-])`,
        "i"
      );
      const match = text.match(pattern);
      if (match && match[1]) {
        const matchedCode = rawCode;
        const resolvedTag = rule.tag?.trim() ? rule.tag.trim() : rawCode;
        return { rule, matchedCode, resolvedTag };
      }
    }
  }

  return null;
}

/**
 * Builds a ready-to-use wa.me link with prefilled welcome text containing the tracking code.
 */
export function buildWhatsappTrackingLink(params: {
  whatsappPhone?: string | null;
  code: string;
  greetingText?: string;
}): string {
  const digits = (params.whatsappPhone || "").replace(/\D/g, "");
  const cleanCode = params.code.replace(/\*+$/, "1").trim();
  const text = params.greetingText
    ? params.greetingText
    : `Здравствуйте! Хочу узнать подробнее (${cleanCode})`;
  const encoded = encodeURIComponent(text);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
