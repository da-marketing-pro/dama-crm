import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

interface SubscribeBody {
  endpoint?: string;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
  p256dh?: string;
  auth?: string;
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

    const body = (await req.json()) as SubscribeBody;
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : "";
    const p256dh =
      typeof body?.keys?.p256dh === "string"
        ? body.keys.p256dh.trim()
        : typeof body?.p256dh === "string"
        ? body.p256dh.trim()
        : "";
    const auth =
      typeof body?.keys?.auth === "string"
        ? body.keys.auth.trim()
        : typeof body?.auth === "string"
        ? body.auth.trim()
        : "";

    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json(
        { success: false, error: "Некорректные данные подписки (endpoint, p256dh, auth)" },
        { status: 400 }
      );
    }

    const userAgent = req.headers.get("user-agent")?.slice(0, 500) || null;

    const subscription = await prisma.pushSubscription.upsert({
      where: { endpoint },
      create: {
        userId: session.user.id,
        endpoint,
        p256dh,
        auth,
        userAgent,
      },
      update: {
        userId: session.user.id,
        p256dh,
        auth,
        userAgent,
      },
      select: {
        id: true,
        endpoint: true,
        createdAt: true,
      },
    });

    return NextResponse.json({
      success: true,
      subscription,
    });
  } catch (err: unknown) {
    console.error("[POST /api/push/subscribe Error]:", err);
    return NextResponse.json(
      { success: false, error: "Не удалось сохранить подписку на уведомления" },
      { status: 500 }
    );
  }
}
