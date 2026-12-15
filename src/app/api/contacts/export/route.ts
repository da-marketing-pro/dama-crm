import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Role } from "@prisma/client";
import { ContactDetail, CustomFieldDef } from "@/modules/contacts/types";
import {
  buildExportColumns,
  ContactsExportFilters,
  CsvDelimiter,
  ExportFormat,
  filterContactsForExport,
  generateContactsCsvString,
  generateContactsXlsxBuffer,
} from "@/lib/contactsExport";

export const dynamic = "force-dynamic";

async function authorizeExportRequest(req: NextRequest): Promise<{
  ok: boolean;
  isAdmin: boolean;
  userId?: string;
}> {
  // 1. Allow server/admin automation via CRON_SECRET Bearer token
  const authHeader = req.headers.get("authorization") || "";
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return { ok: true, isAdmin: true };
  }

  // 2. Standard NextAuth session
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { ok: false, isAdmin: false };
  }

  return {
    ok: true,
    isAdmin: session.user.role === Role.ADMIN,
    userId: session.user.id,
  };
}

async function handleExport(
  req: NextRequest,
  params: {
    format?: ExportFormat;
    delimiter?: CsvDelimiter;
    filters?: ContactsExportFilters;
    columnIds?: string[];
  }
) {
  const auth = await authorizeExportRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
  }

  const contactFilter = auth.isAdmin ? {} : { assignedToId: auth.userId };

  const [rawContacts, fieldDefs] = await Promise.all([
    prisma.contact.findMany({
      where: contactFilter,
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true, role: true },
        },
        deals: {
          include: {
            pipeline: { select: { id: true, name: true } },
            stage: { select: { id: true, name: true, color: true, type: true } },
            assignedTo: { select: { id: true, name: true } },
            payments: {
              select: { id: true, amount: true, currency: true, amountInBaseCurrency: true },
            },
          },
          orderBy: { createdAt: "desc" },
        },
        payments: {
          include: { deal: { select: { id: true, title: true } } },
          orderBy: { paymentDate: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.customFieldDefinition.findMany({
      where: { entityType: "CONTACT" },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  const contacts: ContactDetail[] = rawContacts.map((c) => {
    const totalPaid = c.payments.reduce((acc, p) => acc + (p.amountInBaseCurrency || 0), 0);
    const cf = (c.customFields as Record<string, any>) || {};
    const normalizedTags =
      Array.isArray(c.tags) && c.tags.length > 0
        ? c.tags
        : Array.isArray(cf.tags)
        ? cf.tags.filter((t: unknown): t is string => typeof t === "string")
        : [];

    return {
      ...c,
      tags: normalizedTags,
      customFields: cf,
      notes: [],
      tasks: [],
      totalPaidBaseCurrency: totalPaid,
    };
  });

  const parsedFieldDefs: CustomFieldDef[] = fieldDefs.map((fd) => ({
    id: fd.id,
    name: fd.name,
    fieldType: fd.fieldType,
    options: fd.options,
    isRequired: fd.isRequired,
    order: fd.order,
    createdAt: fd.createdAt,
  }));

  const filtered = params.filters
    ? filterContactsForExport(contacts, params.filters)
    : contacts;

  const allColumns = buildExportColumns(parsedFieldDefs, filtered);
  const selectedColumns =
    params.columnIds && params.columnIds.length > 0
      ? allColumns.filter((col) => params.columnIds!.includes(col.id))
      : allColumns;
  const finalColumns = selectedColumns.length > 0 ? selectedColumns : allColumns;

  const format: ExportFormat = params.format === "csv" ? "csv" : "xlsx";
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (format === "csv") {
    const delimiter: CsvDelimiter = params.delimiter === "," ? "," : ";";
    const csv = generateContactsCsvString(filtered, finalColumns, delimiter);
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="contacts_${dateStamp}.csv"`,
        "Cache-Control": "no-store",
        "X-Export-Count": String(filtered.length),
      },
    });
  }

  const buffer = generateContactsXlsxBuffer(filtered, finalColumns);
  return new Response(Buffer.from(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="contacts_${dateStamp}.xlsx"`,
      "Cache-Control": "no-store",
      "X-Export-Count": String(filtered.length),
    },
  });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const format = (sp.get("format") === "csv" ? "csv" : "xlsx") as ExportFormat;
  const delimiter = (sp.get("delimiter") === "," ? "," : ";") as CsvDelimiter;
  return handleExport(req, { format, delimiter });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      format?: ExportFormat;
      delimiter?: CsvDelimiter;
      filters?: ContactsExportFilters;
      columnIds?: string[];
    };
    return handleExport(req, body);
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка экспорта контактов" },
      { status: 500 }
    );
  }
}
