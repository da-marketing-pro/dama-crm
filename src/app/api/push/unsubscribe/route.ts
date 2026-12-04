import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Требуется авторизация" },
        { status: 401 }
      );
    }

    const body = (await req.json()) as { endpoint?: string };
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : "";

    if (!endpoint) {
      return NextResponse.json(
        { success: false, error: "Не указан endpoint подписки" },
        { status: 400 }
      );
    }

    const deleted = await prisma.pushSubscription.deleteMany({
      where: {
        endpoint,
        userId: session.user.id,
      },
    });

    return NextResponse.json({
      success: true,
      removed: deleted.count,
    });
  } catch (err: unknown) {
    console.error("[POST /api/push/unsubscribe Error]:", err);
    return NextResponse.json(
      { success: false, error: "Не удалось отключить подписку" },
      { status: 500 }
    );
  }
}
