import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveSmtpConfig } from "@/lib/mailer";
import {
  DEFAULT_SIGNATURE_HTML,
  DEFAULT_SIGNATURE_NAME,
  DEFAULT_SIGNATURE_TEXT,
} from "@/lib/broadcastUtils";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    let signatures = await prisma.emailSignature.findMany({
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });

    if (signatures.length === 0) {
      const created = await prisma.emailSignature.create({
        data: {
          name: DEFAULT_SIGNATURE_NAME,
          htmlContent: DEFAULT_SIGNATURE_HTML,
          textContent: DEFAULT_SIGNATURE_TEXT,
          isDefault: true,
          createdById: session.user.id,
        },
      });
      signatures = [created];
    }

    const smtp = await getActiveSmtpConfig();

    return NextResponse.json({
      success: true,
      signatures,
      smtpConfigured: Boolean(smtp),
      fromEmail: smtp?.fromEmail || null,
      fromName: smtp?.fromName || null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Ошибка загрузки подписей";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
