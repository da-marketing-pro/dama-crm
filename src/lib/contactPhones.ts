export interface ContactPhoneOption {
  label: string;
  phone: string;
  cleanPhone: string;
  digits: string;
  last10: string;
  isPrimary: boolean;
  isWhatsappField: boolean;
}

const PHONE_FIELD_NAME_RE = /ватсап|whatsapp|\bwa\b|телефон|тел\.?|номер|моб|phone/i;
const WHATSAPP_FIELD_NAME_RE = /ватсап|whatsapp|\bwa\b/i;

/**
 * Normalizes a raw phone string into canonical digits and +7... display format.
 */
export function normalizePhoneValue(raw: unknown): {
  cleanPhone: string;
  digits: string;
  last10: string;
} | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const str = String(raw).trim();
  if (!str) return null;

  // Strip @s.whatsapp.net / @c.us if passed
  const beforeAt = str.includes("@") ? str.split("@")[0] : str;
  const rawDigits = beforeAt.replace(/\D/g, "");
  if (rawDigits.length < 7 || rawDigits.length > 15) return null;

  let digits = rawDigits;
  if (digits.length === 11 && digits.startsWith("8")) {
    digits = "7" + digits.slice(1);
  } else if (digits.length === 10 && digits.startsWith("7")) {
    digits = "7" + digits;
  }

  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const cleanPhone = `+${digits}`;

  return { cleanPhone, digits, last10 };
}

export function isPhoneFieldName(fieldName: string): boolean {
  return PHONE_FIELD_NAME_RE.test(fieldName);
}

export function isWhatsappFieldName(fieldName: string): boolean {
  return WHATSAPP_FIELD_NAME_RE.test(fieldName);
}

/**
 * Checks if a custom field value looks like a standalone phone number.
 */
function looksLikePhoneString(val: unknown): boolean {
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (!/^\+?[\d\s\-().]{7,24}$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

/**
 * Extracts all unique phone numbers associated with a contact (primary phone + custom fields).
 */
export function extractContactPhones(
  primaryPhone?: string | null,
  customFields?: Record<string, unknown> | null,
  extraCustomFields?: Record<string, unknown> | null
): ContactPhoneOption[] {
  const results: ContactPhoneOption[] = [];
  const seenKeys = new Map<string, number>();

  const addPhone = (
    raw: unknown,
    label: string,
    opts: { isPrimary: boolean; isWhatsappField: boolean }
  ) => {
    const norm = normalizePhoneValue(raw);
    if (!norm) return;
    const dedupKey = norm.last10.length >= 10 ? norm.last10 : norm.digits;
    const existingIdx = seenKeys.get(dedupKey);
    if (existingIdx !== undefined) {
      // If same number is also in a dedicated WhatsApp field, upgrade its flag
      if (opts.isWhatsappField && !results[existingIdx].isWhatsappField) {
        results[existingIdx] = {
          ...results[existingIdx],
          isWhatsappField: true,
        };
      }
      return;
    }

    seenKeys.set(dedupKey, results.length);
    results.push({
      label,
      phone: String(raw).trim(),
      cleanPhone: norm.cleanPhone,
      digits: norm.digits,
      last10: norm.last10,
      isPrimary: opts.isPrimary,
      isWhatsappField: opts.isWhatsappField,
    });
  };

  if (primaryPhone) {
    addPhone(primaryPhone, "Раб. тел.", { isPrimary: true, isWhatsappField: false });
  }

  const scanFields = (fields?: Record<string, unknown> | null) => {
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) return;
    for (const [key, val] of Object.entries(fields)) {
      if (key === "tags" || val === null || val === undefined) continue;
      if (typeof val !== "string" && typeof val !== "number") continue;
      const strVal = String(val).trim();
      if (!strVal) continue;

      const byName = isPhoneFieldName(key);
      const byValue = looksLikePhoneString(strVal);
      if (byName || byValue) {
        addPhone(strVal, key, {
          isPrimary: false,
          isWhatsappField: isWhatsappFieldName(key),
        });
      }
    }
  };

  scanFields(customFields);
  scanFields(extraCustomFields);

  return results;
}

/**
 * Picks the best default WhatsApp phone for a contact:
 * 1) Explicit preferredPhone if provided and valid
 * 2) Dedicated WhatsApp field (e.g. "Номер Ватсапп")
 * 3) Primary contact phone
 */
export function pickDefaultWhatsappPhone(
  phones: ContactPhoneOption[],
  preferredPhone?: string | null
): string {
  if (preferredPhone) {
    const prefNorm = normalizePhoneValue(preferredPhone);
    if (prefNorm) {
      const matched = phones.find(
        (p) => p.last10 === prefNorm.last10 || p.digits === prefNorm.digits
      );
      if (matched) return matched.cleanPhone;
      return prefNorm.cleanPhone;
    }
  }

  const waField = phones.find((p) => p.isWhatsappField);
  if (waField) return waField.cleanPhone;

  return phones[0]?.cleanPhone || "";
}
