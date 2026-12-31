import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  MailAttachment,
  plainTextToHtml,
  sendMail,
  stripHtmlToText,
} from "@/lib/mailer";
import { isValidEmailAddress } from "@/lib/broadcastUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TOTAL_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 20 МБ

function parseEmailList(raw: string): string[] {
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => isValidEmailAddress(s));
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Требуется авторизация" },
        { status: 401 }
      );
    }

    const formData = await req.formData();

    const toRaw = String(formData.get("to") || "").trim();
    const ccRaw = String(formData.get("cc") || "").trim();
    const bccRaw = String(formData.get("bcc") || "").trim();
    const subject = String(formData.get("subject") || "").trim();
    const bodyHtmlInput = String(formData.get("bodyHtml") || "");
    const bodyTextInput = String(formData.get("bodyText") || "");
    const contactId = String(formData.get("contactId") || "").trim() || null;
    const dealId = String(formData.get("dealId") || "").trim() || null;

    const toList = parseEmailList(toRaw);
    if (toList.length === 0) {
      return NextResponse.json(
        { success: false, error: "Укажите корректный email получателя в поле «Кому»" },
        { status: 400 }
      );
    }

    const ccList = ccRaw ? parseEmailList(ccRaw) : [];
    const bccList = bccRaw ? parseEmailList(bccRaw) : [];

    // Сборка вложений из FormData
    const fileEntries = formData.getAll("attachments");
    const attachments: MailAttachment[] = [];
    const attachmentNames: string[] = [];
    let totalBytes = 0;

    for (const entry of fileEntries) {
      if (typeof entry === "object" && entry !== null && "arrayBuffer" in entry) {
        const file = entry as File;
        if (file.size === 0) continue;
        totalBytes += file.size;
        if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
          return NextResponse.json(
            {
              success: false,
              error: "Общий размер вложений превышает 20 МБ",
            },
            { status: 400 }
          );
        }
        const arrayBuf = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuf);
        const filename = file.name || "attachment";
        attachments.push({
          filename,
          content: buffer,
          contentType: file.type || undefined,
        });
        attachmentNames.push(filename);
      }
    }

    const finalHtml =
      bodyHtmlInput && bodyHtmlInput.trim()
        ? bodyHtmlInput
        : plainTextToHtml(bodyTextInput || "");
    const finalText =
      bodyTextInput && bodyTextInput.trim()
        ? bodyTextInput
        : stripHtmlToText(finalHtml);

    const sendRes = await sendMail({
      to: toList,
      cc: ccList.length > 0 ? ccList : undefined,
      bcc: bccList.length > 0 ? bccList : undefined,
      subject: subject || "(Без темы)",
      html: finalHtml,
      text: finalText,
      attachments: attachments.length > 0 ? attachments : undefined,
      headers: {
        "X-Mailer": "DAMA CRM",
      },
    });

    if (!sendRes.sent) {
      return NextResponse.json(
        { success: false, error: sendRes.error || "Не удалось отправить письмо" },
        { status: 500 }
      );
    }

    // Сохраняем запись в таймлайне контакта / сделки
    let noteId: string | null = null;
    let resolvedContactId = contactId;
    if (!resolvedContactId && dealId) {
      const deal = await prisma.deal.findUnique({
        where: { id: dealId },
        select: { contactId: true },
      });
      resolvedContactId = deal?.contactId || null;
    }

    if (resolvedContactId) {
      try {
        const previewSource = finalText.replace(/\s+/g, " ").trim();
        const preview =
          previewSource.length > 260
            ? `${previewSource.slice(0, 260)}...`
            : previewSource;

        const parts = [
          `Email (Исходящее): ${toList.join(", ")}`,
          ccList.length > 0 ? `Копия: ${ccList.join(", ")}` : null,
          `Тема: «${subject || "(Без темы)"}»`,
          attachmentNames.length > 0 ? `Вложения: ${attachmentNames.join(", ")}` : null,
        ].filter(Boolean);

        const note = await prisma.contactNote.create({
          data: {
            contactId: resolvedContactId,
            authorId: session.user.id,
            content: preview ? `${parts.join(" | ")}\n${preview}` : parts.join(" | "),
          },
        });
        noteId = note.id;
      } catch (noteErr) {
        console.error("[Email Send API] Failed to log contact note:", noteErr);
      }
    }

    revalidatePath("/deals");
    revalidatePath("/contacts");

    return NextResponse.json({
      success: true,
      noteId,
      messageId: sendRes.messageId || null,
    });
  } catch (err) {
    console.error("[Email Send API] Unexpected error:", err);
    const message = err instanceof Error ? err.message : "Ошибка отправки письма";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
