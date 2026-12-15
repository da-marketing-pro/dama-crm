import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Role } from "@prisma/client";
import { getOrSeedLeadRoutingRules } from "@/modules/settings/leadRoutingActions";
import { LeadTrackingManager } from "@/modules/settings/components/LeadTrackingManager";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function LeadTrackingSettingsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    redirect("/login");
  }

  const isAdmin = session.user.role === Role.ADMIN;

  const [routingData, pipelines] = await Promise.all([
    getOrSeedLeadRoutingRules(),
    prisma.pipeline.findMany({
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      include: {
        stages: {
          orderBy: { order: "asc" },
          select: {
            id: true,
            name: true,
            color: true,
            type: true,
          },
        },
      },
    }),
  ]);

  return (
    <LeadTrackingManager
      initialRules={routingData.rules}
      pipelines={pipelines}
      whatsappPhone={routingData.whatsappPhone}
      isAdmin={isAdmin}
    />
  );
}
