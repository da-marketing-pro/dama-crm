import fs from "node:fs";
import zlib from "node:zlib";
import readline from "node:readline";
import { PrismaClient } from "@prisma/client";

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

const DATE_FIELDS = new Set([
  "createdAt",
  "updatedAt",
  "closedAt",
  "paymentDate",
  "dueDate",
  "completedAt",
  "timestamp",
  "lastQrUpdatedAt",
  "expiresAt",
  "usedAt",
  "scheduledAt",
  "startedAt",
  "sentAt",
]);

function reviveDates(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (DATE_FIELDS.has(k) && typeof v === "string") {
      const d = new Date(v);
      out[k] = Number.isNaN(d.getTime()) ? v : d;
    } else {
      out[k] = v;
    }
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const wipe = args.includes("--wipe");
  const filePath = args.find((a) => !a.startsWith("--"));

  if (!filePath || !fs.existsSync(filePath)) {
    console.error("Использование: npx tsx prisma/restore-backup.ts <путь-к-бэкапу.ndjson.gz> [--wipe]");
    process.exit(1);
  }

  const prisma = new PrismaClient();

  try {
    if (wipe) {
      console.log("⚠️ Очистка существующих таблиц в обратном порядке...");
      for (const model of [...MODEL_ORDER].reverse()) {
        const delegate = (prisma as unknown as Record<string, { deleteMany: () => Promise<unknown> }>)[model];
        if (delegate) {
          await delegate.deleteMany();
        }
      }
    }

    const fileStream = fs.createReadStream(filePath);
    const input = filePath.endsWith(".gz")
      ? fileStream.pipe(zlib.createGunzip())
      : fileStream;

    const rl = readline.createInterface({ input, crlfDelay: Infinity });

    let currentTable: string | null = null;
    let buffer: Record<string, unknown>[] = [];
    let totalInserted = 0;

    const flush = async () => {
      if (!currentTable || buffer.length === 0) return;
      const delegate = (prisma as unknown as Record<string, { createMany: (args: { data: Record<string, unknown>[]; skipDuplicates: boolean }) => Promise<{ count: number }> }>)[currentTable];
      if (!delegate) {
        console.warn(`Пропуск неизвестной таблицы: ${currentTable}`);
        buffer = [];
        return;
      }
      const res = await delegate.createMany({
        data: buffer,
        skipDuplicates: true,
      });
      totalInserted += res.count;
      buffer = [];
    };

    for await (const line of rl) {
      if (!line.trim()) continue;
      const parsed = JSON.parse(line) as {
        _meta?: boolean;
        _done?: boolean;
        table?: string;
        row?: Record<string, unknown>;
        totalRows?: number;
      };

      if (parsed._meta) {
        console.log(`Восстановление бэкапа от ${String((parsed as Record<string, unknown>).createdAt || "")}...`);
        continue;
      }
      if (parsed._done) {
        await flush();
        console.log(`✅ Готово! Всего в архиве: ${parsed.totalRows ?? "?"}, вставлено новых записей: ${totalInserted}.`);
        break;
      }

      if (parsed.table && parsed.row) {
        if (currentTable && currentTable !== parsed.table) {
          await flush();
        }
        currentTable = parsed.table;
        buffer.push(reviveDates(parsed.row));
        if (buffer.length >= 200) {
          await flush();
        }
      }
    }

    await flush();
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("❌ Ошибка восстановления:", err);
  process.exit(1);
});
