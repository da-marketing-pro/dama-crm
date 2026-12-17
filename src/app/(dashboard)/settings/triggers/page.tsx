import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Role } from "@prisma/client";
import { getOrSeedPipelineTriggers } from "@/modules/settings/pipelineTriggerActions";
import { PipelineTriggersManager } from "@/modules/settings/components/PipelineTriggersManager";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function PipelineTriggersPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    redirect("/login");
  }

  const isAdmin = session.user.role === Role.ADMIN;

  const [triggersData, pipelines] = await Promise.all([
    getOrSeedPipelineTriggers(),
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
    <PipelineTriggersManager
      initialTriggers={triggersData.triggers}
      pipelines={pipelines}
      isAdmin={isAdmin}
    />
  );
}
