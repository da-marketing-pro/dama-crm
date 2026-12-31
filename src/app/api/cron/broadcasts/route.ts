import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import {
  ensureBroadcastSchedulerStarted,
  tickScheduledBroadcasts,
} from "@/lib/broadcastRunner";

export const dynamic = "force-dynamic";

async function isAuthorized(req: NextRequest): Promise<boolean> {
  const validSecrets = new Set(
    ["dama_crm_cron_secret_token_secure_9921", process.env.CRON_SECRET].filter(Boolean)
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
    if (session?.user?.id) return true;
  } catch {
    // ignore
  }

  return false;
}

export async function GET(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  ensureBroadcastSchedulerStarted();
  const startedIds = await tickScheduledBroadcasts();
  return NextResponse.json({ success: true, startedIds });
}

export async function POST(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  ensureBroadcastSchedulerStarted();
  const startedIds = await tickScheduledBroadcasts();
  return NextResponse.json({ success: true, startedIds });
}
