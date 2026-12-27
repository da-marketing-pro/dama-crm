import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Prisma, Role } from "@prisma/client";
import { ProjectsWorkspace } from "@/modules/projects/components/ProjectsWorkspace";
import {
  parseStickers,
  ProjectCrmContactRef,
  ProjectCrmDealRef,
  ProjectItem,
} from "@/modules/projects/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function extractCity(cf: Record<string, unknown>): string {
  if (typeof cf["Город"] === "string" && cf["Город"].trim()) return cf["Город"].trim();
  for (const [k, v] of Object.entries(cf)) {
    if (/город/i.test(k) && typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function extractStatus(cf: Record<string, unknown>): string {
  if (typeof cf["Статус"] === "string" && cf["Статус"].trim()) return cf["Статус"].trim();
  if (typeof cf["Тип клиента"] === "string" && cf["Тип клиента"].trim()) {
    return cf["Тип клиента"].trim();
  }
  for (const [k, v] of Object.entries(cf)) {
    if (/статус|тип.*клиент/i.test(k) && typeof v === "string" && v.trim()) {
      return v.trim();
    }
  }
  return "";
}

function serializeContact(
  c: {
    id: string;
    name: string;
    phone: string;
    company: string | null;
    email: string | null;
    tags: string[];
    customFields: Prisma.JsonValue | null;
  } | null
): ProjectCrmContactRef | null {
  if (!c) return null;
  const cf =
    c.customFields && typeof c.customFields === "object" && !Array.isArray(c.customFields)
      ? (c.customFields as Record<string, unknown>)
      : {};
  const tags =
    Array.isArray(c.tags) && c.tags.length > 0
      ? c.tags
      : Array.isArray(cf.tags)
      ? cf.tags.filter((t): t is string => typeof t === "string")
      : [];
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    company: c.company,
    email: c.email,
    tags,
    city: extractCity(cf),
    status: extractStatus(cf),
  };
}

function serializeDeal(
  d: {
    id: string;
    title: string;
    totalBudget: number;
    currency: string;
    contactId: string;
    pipeline: { name: string };
    stage: { name: string; color: string };
    contact: { name: string; phone: string };
  } | null
): ProjectCrmDealRef | null {
  if (!d) return null;
  return {
    id: d.id,
    title: d.title,
    totalBudget: d.totalBudget,
    currency: d.currency,
    pipelineName: d.pipeline.name,
    stageName: d.stage.name,
    stageColor: d.stage.color,
    contactId: d.contactId,
    contactName: d.contact.name,
    contactPhone: d.contact.phone,
  };
}

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams?: { tab?: string; taskId?: string; projectId?: string };
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    redirect("/login");
  }

  const user = session.user;
  const isAdmin = user.role === Role.ADMIN;

  const [rawProjects, users, rawContacts, rawDeals] = await Promise.all([
    prisma.project.findMany({
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
      include: {
        createdBy: { select: { id: true, name: true, email: true, role: true } },
        contact: {
          select: {
            id: true,
            name: true,
            phone: true,
            company: true,
            email: true,
            tags: true,
            customFields: true,
          },
        },
        deal: {
          select: {
            id: true,
            title: true,
            totalBudget: true,
            currency: true,
            contactId: true,
            pipeline: { select: { name: true } },
            stage: { select: { name: true, color: true } },
            contact: { select: { name: true, phone: true } },
          },
        },
        boards: {
          orderBy: [{ order: "asc" }, { createdAt: "asc" }],
          include: {
            columns: {
              orderBy: [{ order: "asc" }, { createdAt: "asc" }],
              include: {
                tasks: {
                  where: { isArchived: false },
                  orderBy: [{ order: "asc" }, { createdAt: "asc" }],
                  include: {
                    createdBy: { select: { id: true, name: true, email: true, role: true } },
                    contact: {
                      select: {
                        id: true,
                        name: true,
                        phone: true,
                        company: true,
                        email: true,
                        tags: true,
                        customFields: true,
                      },
                    },
                    deal: {
                      select: {
                        id: true,
                        title: true,
                        totalBudget: true,
                        currency: true,
                        contactId: true,
                        pipeline: { select: { name: true } },
                        stage: { select: { name: true, color: true } },
                        contact: { select: { name: true, phone: true } },
                      },
                    },
                    assignees: {
                      include: {
                        user: { select: { id: true, name: true, email: true, role: true } },
                      },
                      orderBy: { createdAt: "asc" },
                    },
                    subtasks: {
                      include: {
                        assignedTo: { select: { id: true, name: true, email: true, role: true } },
                      },
                      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
                    },
                    comments: {
                      include: {
                        author: { select: { id: true, name: true, email: true, role: true } },
                      },
                      orderBy: { createdAt: "asc" },
                    },
                  },
                },
              },
            },
          },
        },
      },
    }),
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, email: true, role: true },
      orderBy: { name: "asc" },
    }),
    prisma.contact.findMany({
      where: isAdmin ? {} : { assignedToId: user.id },
      select: {
        id: true,
        name: true,
        phone: true,
        company: true,
        email: true,
        tags: true,
        customFields: true,
      },
      orderBy: { updatedAt: "desc" },
      take: 300,
    }),
    prisma.deal.findMany({
      where: isAdmin ? {} : { assignedToId: user.id },
      select: {
        id: true,
        title: true,
        totalBudget: true,
        currency: true,
        contactId: true,
        pipeline: { select: { name: true } },
        stage: { select: { name: true, color: true } },
        contact: { select: { name: true, phone: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 300,
    }),
  ]);

  const projects: ProjectItem[] = rawProjects.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    color: p.color,
    status: p.status,
    order: p.order,
    contactId: p.contactId,
    contact: serializeContact(p.contact),
    dealId: p.dealId,
    deal: serializeDeal(p.deal),
    createdById: p.createdById,
    createdBy: p.createdBy,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    boards: p.boards.map((b) => ({
      id: b.id,
      projectId: b.projectId,
      name: b.name,
      order: b.order,
      columns: b.columns.map((c) => ({
        id: c.id,
        boardId: c.boardId,
        name: c.name,
        color: c.color,
        order: c.order,
        isDoneColumn: c.isDoneColumn,
        tasks: c.tasks.map((t) => ({
          id: t.id,
          taskNumber: t.taskNumber,
          projectId: t.projectId,
          boardId: t.boardId,
          columnId: t.columnId,
          title: t.title,
          description: t.description,
          priority: t.priority,
          stickers: parseStickers(t.stickers),
          dueDate: t.dueDate ? t.dueDate.toISOString() : null,
          estimateMinutes: t.estimateMinutes,
          spentMinutes: t.spentMinutes,
          isCompleted: t.isCompleted,
          completedAt: t.completedAt ? t.completedAt.toISOString() : null,
          isArchived: t.isArchived,
          order: t.order,
          contactId: t.contactId,
          contact: serializeContact(t.contact),
          dealId: t.dealId,
          deal: serializeDeal(t.deal),
          createdById: t.createdById,
          createdBy: t.createdBy,
          assignees: t.assignees.map((a) => a.user),
          subtasks: t.subtasks.map((s) => ({
            id: s.id,
            taskId: s.taskId,
            title: s.title,
            isCompleted: s.isCompleted,
            completedAt: s.completedAt ? s.completedAt.toISOString() : null,
            dueDate: s.dueDate ? s.dueDate.toISOString() : null,
            assignedToId: s.assignedToId,
            assignedTo: s.assignedTo,
            order: s.order,
            createdAt: s.createdAt.toISOString(),
            updatedAt: s.updatedAt.toISOString(),
          })),
          comments: t.comments.map((cm) => ({
            id: cm.id,
            taskId: cm.taskId,
            authorId: cm.authorId,
            author: cm.author,
            content: cm.content,
            isSystem: cm.isSystem,
            createdAt: cm.createdAt.toISOString(),
          })),
          createdAt: t.createdAt.toISOString(),
          updatedAt: t.updatedAt.toISOString(),
        })),
      })),
    })),
  }));

  const crmContacts = rawContacts
    .map((c) => serializeContact(c))
    .filter((c): c is ProjectCrmContactRef => Boolean(c));

  const crmDeals = rawDeals
    .map((d) => serializeDeal(d))
    .filter((d): d is ProjectCrmDealRef => Boolean(d));

  return (
    <ProjectsWorkspace
      projects={projects}
      users={users}
      currentUserId={user.id}
      isAdmin={isAdmin}
      crmContacts={crmContacts}
      crmDeals={crmDeals}
      initialTab={searchParams?.tab}
      initialTaskId={searchParams?.taskId}
      initialProjectId={searchParams?.projectId}
    />
  );
}
