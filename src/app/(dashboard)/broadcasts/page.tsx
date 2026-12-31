import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ensureBroadcastSchedulerStarted } from "@/lib/broadcastRunner";
import { getActiveSmtpConfig } from "@/lib/mailer";
import {
  BroadcastAudienceFilter,
  DEFAULT_SIGNATURE_HTML,
  DEFAULT_SIGNATURE_NAME,
  DEFAULT_SIGNATURE_TEXT,
} from "@/lib/broadcastUtils";
import { BroadcastsWorkspace } from "@/modules/broadcasts/components/BroadcastsWorkspace";

export const dynamic = "force-dynamic";

export default async function BroadcastsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    redirect("/login");
  }

  ensureBroadcastSchedulerStarted();

  const isAdmin = session.user.role === "ADMIN";

  const [
    campaignsRaw,
    signaturesRaw,
    contactsRaw,
    pipelinesRaw,
    usersRaw,
    activeSmtp,
    dbSmtp,
    waInstances,
  ] = await Promise.all([
    prisma.broadcastCampaign.findMany({
      include: {
        signature: { select: { id: true, name: true } },
        createdBy: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.emailSignature.findMany({
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    }),
    prisma.contact.findMany({
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        company: true,
        tags: true,
        customFields: true,
        assignedToId: true,
        deals: {
          select: { pipelineId: true, stageId: true },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.pipeline.findMany({
      include: {
        stages: {
          orderBy: { order: "asc" },
          select: { id: true, name: true, color: true },
        },
      },
      orderBy: { order: "asc" },
    }),
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    getActiveSmtpConfig(),
    prisma.smtpSetting.findFirst(),
    prisma.whatsappInstance.findMany({
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
    }),
  ]);

  let finalSignatures = signaturesRaw;
  if (finalSignatures.length === 0) {
    const created = await prisma.emailSignature.create({
      data: {
        name: DEFAULT_SIGNATURE_NAME,
        htmlContent: DEFAULT_SIGNATURE_HTML,
        textContent: DEFAULT_SIGNATURE_TEXT,
        isDefault: true,
        createdById: session.user.id,
      },
    });
    finalSignatures = [created];
  }

  const preferredWa =
    waInstances.find((i) => i.isDefault && i.status === "CONNECTED") ||
    waInstances.find((i) => i.status === "CONNECTED") ||
    waInstances[0] ||
    null;

  const envSmtpConfigured = Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
  );

  return (
    <BroadcastsWorkspace
      campaigns={campaignsRaw.map((c) => ({
        id: c.id,
        name: c.name,
        channel: c.channel,
        status: c.status,
        subject: c.subject,
        bodyText: c.bodyText,
        bodyHtml: c.bodyHtml,
        isHtmlMode: c.isHtmlMode,
        imageUrl: c.imageUrl,
        imageFileName: c.imageFileName,
        signatureId: c.signatureId,
        signature: c.signature,
        scheduledAt: c.scheduledAt?.toISOString() || null,
        startedAt: c.startedAt?.toISOString() || null,
        completedAt: c.completedAt?.toISOString() || null,
        audienceFilter:
          c.audienceFilter && typeof c.audienceFilter === "object" && !Array.isArray(c.audienceFilter)
            ? (c.audienceFilter as BroadcastAudienceFilter)
            : {},
        humanMode: c.humanMode,
        minDelaySec: c.minDelaySec,
        maxDelaySec: c.maxDelaySec,
        batchSize: c.batchSize,
        batchPauseMin: c.batchPauseMin,
        dailyLimit: c.dailyLimit,
        respectWorkHours: c.respectWorkHours,
        workHoursStart: c.workHoursStart,
        workHoursEnd: c.workHoursEnd,
        checkWhatsappBeforeSend: c.checkWhatsappBeforeSend,
        sentTodayCount: c.sentTodayCount,
        sentTodayDate: c.sentTodayDate,
        totalRecipients: c.totalRecipients,
        sentCount: c.sentCount,
        failedCount: c.failedCount,
        skippedCount: c.skippedCount,
        lastError: c.lastError,
        createdByName: c.createdBy?.name || "Система",
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      }))}
      signatures={finalSignatures.map((s) => ({
        id: s.id,
        name: s.name,
        htmlContent: s.htmlContent,
        textContent: s.textContent,
        isDefault: s.isDefault,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      }))}
      contacts={contactsRaw.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        email: c.email,
        company: c.company,
        tags: c.tags || [],
        customFields:
          c.customFields && typeof c.customFields === "object" && !Array.isArray(c.customFields)
            ? (c.customFields as Record<string, unknown>)
            : null,
        assignedToId: c.assignedToId,
        deals: c.deals,
      }))}
      pipelines={pipelinesRaw}
      users={usersRaw}
      smtpStatus={{
        configured: Boolean(activeSmtp),
        host: dbSmtp?.host || "",
        port: dbSmtp?.port || 465,
        secure: dbSmtp?.secure ?? true,
        user: dbSmtp?.user || "",
        fromEmail: dbSmtp?.fromEmail || activeSmtp?.fromEmail || "",
        fromName: dbSmtp?.fromName || activeSmtp?.fromName || "DA Marketing",
        enabled: dbSmtp?.enabled ?? false,
        hasPassword: Boolean(dbSmtp?.password),
        envConfigured: envSmtpConfigured,
      }}
      whatsappStatus={{
        connected: preferredWa?.status === "CONNECTED",
        instanceName: preferredWa?.name || null,
        phoneNumber: preferredWa?.phoneNumber || null,
        status: preferredWa?.status || "DISCONNECTED",
      }}
      isAdmin={isAdmin}
    />
  );
}
