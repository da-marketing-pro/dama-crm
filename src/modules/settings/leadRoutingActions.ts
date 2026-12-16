"use server";

import crypto from "node:crypto";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Prisma, Role, StageType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import {
  isLeadRoutingInitialized,
  LeadRoutingMatchMode,
  normalizeLeadRoutingRules,
  WhatsappLeadRoutingRule,
  wrapLeadRoutingRules,
} from "@/lib/whatsappLeadRouting";

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    throw new Error("Требуется авторизация");
  }
  if (session.user.role !== Role.ADMIN) {
    throw new Error("Доступно только администратору");
  }
  return session.user;
}

async function getOrCreateInstance() {
  const existing =
    (await prisma.whatsappInstance.findFirst({ where: { isDefault: true } })) ||
    (await prisma.whatsappInstance.findFirst());
  if (existing) return existing;

  return prisma.whatsappInstance.create({
    data: {
      name: "Основной WhatsApp",
      isDefault: true,
    },
  });
}

/**
 * Loads routing rules; if rules have never been configured (raw is null/empty)
 * and a "Таргет Instagram" pipeline exists, seeds the initial DENKAZ-1 rule automatically.
 */
export async function getOrSeedLeadRoutingRules(): Promise<{
  instanceId: string;
  whatsappPhone: string | null;
  rules: WhatsappLeadRoutingRule[];
}> {
  const [instance, pipelines] = await Promise.all([
    getOrCreateInstance(),
    prisma.pipeline.findMany({
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      include: { stages: { orderBy: { order: "asc" } } },
    }),
  ]);

  let rules = normalizeLeadRoutingRules(instance.leadRoutingRules);

  // Seed initial DENKAZ-1 rule for "Таргет Instagram" if never initialized yet
  // (Note: Prisma @default("[]") makes existing rows `[]`, not `null`, so we check isLeadRoutingInitialized)
  if (!isLeadRoutingInitialized(instance.leadRoutingRules)) {
    const targetInstagramPipeline = pipelines.find((p) => {
      const lower = p.name.trim().toLowerCase();
      return lower.includes("таргет") && lower.includes("instagram");
    }) || pipelines.find((p) => p.name.trim().toLowerCase().includes("таргет"));

    if (targetInstagramPipeline) {
      const firstOpenStage =
        targetInstagramPipeline.stages.find((s) => s.type === StageType.OPEN) ||
        targetInstagramPipeline.stages[0];

      const initialRule: WhatsappLeadRoutingRule = {
        id: `rule_${crypto.randomBytes(6).toString("hex")}`,
        name: "Таргет Instagram — Креатив 1",
        code: "DENKAZ-1",
        matchMode: "EXACT_CODE",
        pipelineId: targetInstagramPipeline.id,
        stageId: firstOpenStage?.id || null,
        tag: "DENKAZ-1",
        source: "Таргет Instagram",
        isActive: true,
        hitsCount: 0,
        lastHitAt: null,
        createdAt: new Date().toISOString(),
      };

      rules = [initialRule];
      await prisma.whatsappInstance.update({
        where: { id: instance.id },
        data: {
          leadRoutingRules: wrapLeadRoutingRules(rules) as unknown as Prisma.InputJsonValue,
        },
      });
    }
  }

  return {
    instanceId: instance.id,
    whatsappPhone: instance.phoneNumber || null,
    rules,
  };
}

export async function saveLeadRoutingRuleAction(data: {
  id?: string;
  name: string;
  code: string;
  matchMode: LeadRoutingMatchMode;
  pipelineId: string;
  stageId?: string | null;
  tag?: string | null;
  source?: string | null;
  isActive?: boolean;
}) {
  try {
    await requireAdmin();

    const cleanCode = data.code.trim();
    if (!cleanCode) {
      return { success: false, error: "Укажите код отслеживания (например: DENKAZ-1)" };
    }
    if (!data.pipelineId) {
      return { success: false, error: "Выберите целевую воронку" };
    }

    const instance = await getOrCreateInstance();
    const rules = normalizeLeadRoutingRules(instance.leadRoutingRules);

    // Check duplicate code (excluding self when editing)
    const duplicate = rules.find(
      (r) =>
        r.id !== data.id &&
        r.code.trim().toLowerCase() === cleanCode.toLowerCase()
    );
    if (duplicate) {
      return {
        success: false,
        error: `Правило с кодом «${cleanCode}» уже существует («${duplicate.name}»)`,
      };
    }

    const normalizedMode: LeadRoutingMatchMode =
      data.matchMode === "PREFIX_WILDCARD" || cleanCode.endsWith("*")
        ? "PREFIX_WILDCARD"
        : "EXACT_CODE";

    const cleanTag = data.tag?.trim() || (normalizedMode === "EXACT_CODE" ? cleanCode : null);

    let updatedRules: WhatsappLeadRoutingRule[];
    if (data.id) {
      updatedRules = rules.map((r) =>
        r.id === data.id
          ? {
              ...r,
              name: data.name.trim() || `Код ${cleanCode}`,
              code: cleanCode,
              matchMode: normalizedMode,
              pipelineId: data.pipelineId,
              stageId: data.stageId || null,
              tag: cleanTag,
              source: data.source?.trim() || null,
              isActive: data.isActive !== undefined ? data.isActive : r.isActive,
            }
          : r
      );
    } else {
      const newRule: WhatsappLeadRoutingRule = {
        id: `rule_${crypto.randomBytes(6).toString("hex")}`,
        name: data.name.trim() || `Код ${cleanCode}`,
        code: cleanCode,
        matchMode: normalizedMode,
        pipelineId: data.pipelineId,
        stageId: data.stageId || null,
        tag: cleanTag,
        source: data.source?.trim() || null,
        isActive: data.isActive !== false,
        hitsCount: 0,
        lastHitAt: null,
        createdAt: new Date().toISOString(),
      };
      updatedRules = [newRule, ...rules];
    }

    await prisma.whatsappInstance.update({
      where: { id: instance.id },
      data: {
        leadRoutingRules: wrapLeadRoutingRules(updatedRules) as unknown as Prisma.InputJsonValue,
      },
    });

    revalidatePath("/settings/lead-tracking");
    revalidatePath("/settings");
    revalidatePath("/settings/whatsapp");
    return { success: true, rules: updatedRules };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка сохранения правила",
    };
  }
}

export async function toggleLeadRoutingRuleAction(ruleId: string, isActive: boolean) {
  try {
    await requireAdmin();
    const instance = await getOrCreateInstance();
    const rules = normalizeLeadRoutingRules(instance.leadRoutingRules);
    const updatedRules = rules.map((r) =>
      r.id === ruleId ? { ...r, isActive } : r
    );

    await prisma.whatsappInstance.update({
      where: { id: instance.id },
      data: {
        leadRoutingRules: wrapLeadRoutingRules(updatedRules) as unknown as Prisma.InputJsonValue,
      },
    });

    revalidatePath("/settings/lead-tracking");
    return { success: true, rules: updatedRules };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка переключения правила",
    };
  }
}

export async function deleteLeadRoutingRuleAction(ruleId: string) {
  try {
    await requireAdmin();
    const instance = await getOrCreateInstance();
    const rules = normalizeLeadRoutingRules(instance.leadRoutingRules);
    const updatedRules = rules.filter((r) => r.id !== ruleId);

    await prisma.whatsappInstance.update({
      where: { id: instance.id },
      data: {
        leadRoutingRules: wrapLeadRoutingRules(updatedRules) as unknown as Prisma.InputJsonValue,
      },
    });

    revalidatePath("/settings/lead-tracking");
    return { success: true, rules: updatedRules };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка удаления правила",
    };
  }
}
