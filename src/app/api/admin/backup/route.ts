import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { Readable } from "node:stream";
import { once } from "node:events";
import zlib from "node:zlib";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MODEL_ORDER = [
  "user",
  "currencySetting",
  "customFieldDefinition",
  "pipeline",
  "stage",
  "contact",
  "deal",
  "payment",
  "task",
  "contactNote",
  "whatsappInstance",
  "whatsappIgnoredNumber",
  "whatsappMessage",
  "dashboardWidget",
  "passwordResetToken",
  "smtpSetting",
  "telegramSetting",
  "pushSubscription",
  "project",
  "projectBoard",
  "projectColumn",
  "projectTask",
  "projectTaskAssignee",
  "projectSubtask",
  "projectTaskComment",
  "emailSignature",
  "broadcastCampaign",
  "broadcastRecipient",
] as const;

type ModelKey = (typeof MODEL_ORDER)[number];

interface PrismaDelegate {
  count: () => Promise<number>;
  findMany: (args: Record<string, unknown>) => Promise<Record<string, unknown>[]>;
}

function getDelegate(model: ModelKey): PrismaDelegate {
  return (prisma as unknown as Record<string, PrismaDelegate>)[model];
}

async function isAuthorized(req: NextRequest): Promise<boolean> {
  const validSecrets = new Set(
    [
      "dama_crm_cron_secret_token_secure_9921",
      process.env.CRON_SECRET,
    ].filter(Boolean)
  );

  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
  if (authHeader) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (validSecrets.has(token)) return true;
  }

  const customHeader = req.headers.get("x-cron-secret");
  if (customHeader && validSecrets.has(customHeader.trim())) return true;

  const { searchParams } = new URL(req.url);
  const secretParam = searchParams.get("secret");
  if (secretParam && validSecrets.has(secretParam.trim())) return true;

  try {
    const session = await getServerSession(authOptions);
    if (session?.user?.role === "ADMIN") return true;
  } catch {
    // ignore
  }

  return false;
}

async function writeChunk(stream: zlib.Gzip, chunk: string): Promise<void> {
  if (!stream.write(chunk, "utf8")) {
    await once(stream, "drain");
  }
}

function stripLargeDataUri(row: Record<string, unknown>, field: string): Record<string, unknown> {
  const val = row[field];
  if (typeof val === "string" && val.startsWith("data:") && val.length > 200) {
    return { ...row, [field]: null };
  }
  return row;
}

const SMALL_BATCH_MODELS = new Set<ModelKey>(["whatsappMessage", "broadcastCampaign"]);

function getModelSelect(model: ModelKey, excludeMedia: boolean): Record<string, boolean> | undefined {
  if (!excludeMedia) return undefined;
  if (model === "whatsappMessage") {
    return {
      id: true,
      instanceId: true,
      contactId: true,
      dealId: true,
      remoteJid: true,
      fromMe: true,
      senderName: true,
      messageType: true,
      textContent: true,
      fileName: true,
      timestamp: true,
      createdAt: true,
    };
  }
  if (model === "broadcastCampaign") {
    return {
      id: true,
      name: true,
      channel: true,
      status: true,
      subject: true,
      bodyText: true,
      bodyHtml: true,
      isHtmlMode: true,
      imageFileName: true,
      signatureId: true,
      scheduledAt: true,
      startedAt: true,
      completedAt: true,
      audienceFilter: true,
      humanMode: true,
      minDelaySec: true,
      maxDelaySec: true,
      batchSize: true,
      batchPauseMin: true,
      dailyLimit: true,
      respectWorkHours: true,
      workHoursStart: true,
      workHoursEnd: true,
      checkWhatsappBeforeSend: true,
      sentTodayCount: true,
      sentTodayDate: true,
      totalRecipients: true,
      sentCount: true,
      failedCount: true,
      skippedCount: true,
      lastError: true,
      createdById: true,
      createdAt: true,
      updatedAt: true,
    };
  }
  return undefined;
}

export async function GET(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("mode");

  if (mode === "summary") {
    try {
      const counts = await Promise.all(
        MODEL_ORDER.map(async (model) => {
          const count = await getDelegate(model).count();
          return [model, count] as const;
        })
      );

      let dbSizeBytes: number | null = null;
      try {
        const sizeRows = await prisma.$queryRaw<Array<{ size_bytes: bigint | number | string }>>`
          SELECT pg_database_size(current_database())::bigint AS size_bytes
        `;
        const raw = sizeRows?.[0]?.size_bytes;
        dbSizeBytes = raw !== undefined && raw !== null ? Number(raw) : null;
      } catch {
        dbSizeBytes = null;
      }

      const tables: Record<string, number> = {};
      let totalRows = 0;
      for (const [model, count] of counts) {
        tables[model] = count;
        totalRows += count;
      }

      return NextResponse.json({
        success: true,
        createdAt: new Date().toISOString(),
        dbSizeBytes,
        totalRows,
        tables,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Ошибка получения статистики БД";
      return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
  }

  const excludeMedia =
    searchParams.get("excludeMedia") === "1" ||
    searchParams.get("excludeMedia") === "true";

  // Режим постраничной выгрузки одной таблицы (устойчив к таймаутам и большим медиа)
  if (mode === "chunk") {
    const tableParam = (searchParams.get("table") || "") as ModelKey;
    if (!MODEL_ORDER.includes(tableParam)) {
      return NextResponse.json({ success: false, error: "Invalid table" }, { status: 400 });
    }
    const limitRaw = parseInt(searchParams.get("limit") || "100", 10);
    const limit = Math.max(1, Math.min(SMALL_BATCH_MODELS.has(tableParam) && !excludeMedia ? 20 : 500, limitRaw || 100));
    const cursorId = searchParams.get("cursor") || null;

    try {
      const delegate = getDelegate(tableParam);
      const select = getModelSelect(tableParam, excludeMedia);
      const rows = await delegate.findMany({
        take: limit,
        orderBy: { id: "asc" },
        ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
        ...(select ? { select } : {}),
      });

      const nextCursor =
        rows.length === limit && typeof rows[rows.length - 1]?.id === "string"
          ? (rows[rows.length - 1].id as string)
          : null;

      return NextResponse.json(
        {
          success: true,
          table: tableParam,
          rows,
          nextCursor,
        },
        {
          headers: { "Cache-Control": "no-store" },
        }
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Chunk read failed";
      return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
  }

  const createdAt = new Date().toISOString();
  const stamp = createdAt.replace(/[:.]/g, "-").slice(0, 19);
  const filename = `dama-crm-backup-${stamp}${excludeMedia ? "-no-media" : "-full"}.ndjson.gz`;

  const gzip = zlib.createGzip({ level: 6 });

  (async () => {
    try {
      await writeChunk(
        gzip,
        JSON.stringify({
          _meta: true,
          version: 1,
          createdAt,
          excludeMedia,
          models: MODEL_ORDER,
        }) + "\n"
      );

      const counts: Record<string, number> = {};
      let totalRows = 0;

      for (const model of MODEL_ORDER) {
        const delegate = getDelegate(model);
        const select = getModelSelect(model, excludeMedia);
        const batchSize = !excludeMedia && SMALL_BATCH_MODELS.has(model) ? 10 : 250;
        let cursorId: string | null = null;
        let modelCount = 0;

        while (true) {
          const rows = await delegate.findMany({
            take: batchSize,
            orderBy: { id: "asc" },
            ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
            ...(select ? { select } : {}),
          });

          if (rows.length === 0) break;

          for (const rawRow of rows) {
            let row = rawRow;
            if (excludeMedia && model === "whatsappMessage") {
              row = stripLargeDataUri(row, "mediaUrl");
            } else if (excludeMedia && model === "broadcastCampaign") {
              row = stripLargeDataUri(row, "imageUrl");
            }
            await writeChunk(gzip, JSON.stringify({ table: model, row }) + "\n");
            modelCount += 1;
            totalRows += 1;
          }

          const lastId = rows[rows.length - 1]?.id;
          if (typeof lastId !== "string" || rows.length < batchSize) break;
          cursorId = lastId;
        }

        counts[model] = modelCount;
      }

      await writeChunk(
        gzip,
        JSON.stringify({
          _done: true,
          completedAt: new Date().toISOString(),
          counts,
          totalRows,
        }) + "\n"
      );
      gzip.end();
    } catch (err) {
      console.error("[Admin Backup] Stream error:", err);
      gzip.destroy(err instanceof Error ? err : new Error("Backup stream failed"));
    }
  })();

  const webStream = Readable.toWeb(gzip) as ReadableStream;

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      "Content-Type": "application/gzip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Accel-Buffering": "no",
    },
  });
}
