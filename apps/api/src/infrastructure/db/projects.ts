import type { ConsoleEnvironmentKind, Prisma } from "@prisma/client";
import type { Database, Transaction } from "./environment.ts";
import type { SessionRow, WorkspaceNames } from "./admin.ts";
import type { environmentKeys } from "../auth/environment-keys.ts";
import { loginMethods } from "../../domain/login-methods.ts";
import { rootEnvironment } from "../../domain/issuer.ts";
import { lockAdminAccounts } from "./accounts.ts";
import { readSession } from "./admin.ts";

type NewEnvironment = { id: string; name: string; kind: ConsoleEnvironmentKind; keyMaterial: string };

const identity = { id: true, name: true };
const projectOwner = { project: { select: { organizationId: true } } };
const environmentIdentity = { ...identity, kind: true, clientId: true };
const selectEnvironments = {
  select: environmentIdentity, orderBy: [{ kind: "asc" }, { name: "asc" }, { id: "asc" }],
} satisfies Prisma.ManagedEnvironmentFindManyArgs;

function insertEnvironment(tx: Transaction, projectId: string, values: NewEnvironment) {
  return tx.managedEnvironment.create({
    data: {
      ...values, projectId,
      loginMethodRows: { create: loginMethods.map(id => ({ id, enabled: id === "email" })) },
    },
    select: environmentIdentity,
  });
}

export async function initializeProjects(db: Database, { organizationName, projectName }: WorkspaceNames, keys: ReturnType<typeof environmentKeys>) {
  const bound = await db.managedEnvironment.findUniqueOrThrow({
    where: { id: rootEnvironment }, select: projectOwner,
  });
  if (bound.project) return bound.project.organizationId;
  const staging = await keys.generate();
  return db.$transaction(async tx => {
    await lockAdminAccounts(tx);
    const root = await tx.managedEnvironment.findUniqueOrThrow({
      where: { id: rootEnvironment }, select: projectOwner,
    });
    if (root.project) return root.project.organizationId;
    const org = await tx.consoleOrganization.upsert({
      where: { name: organizationName }, create: { name: organizationName }, update: {},
    });
    const project = await tx.consoleProject.upsert({
      where: { organizationId_name: { organizationId: org.id, name: projectName } },
      create: { organizationId: org.id, name: projectName }, update: {},
    });
    await tx.managedEnvironment.update({ where: { id: rootEnvironment }, data: { projectId: project.id } });
    await insertEnvironment(tx, project.id, { ...staging, name: "Staging", kind: "nonproduction" });
    return org.id;
  });
}

export function managedProjectRepository(db: Database, organizationId: string) {
  const team = { project: { organizationId } };
  function organization(reader: Transaction) {
    return reader.consoleOrganization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { ...identity, projects: {
        where: { managedEnvironments: { some: {} } },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { ...identity, managedEnvironments: selectEnvironments },
      } },
    });
  }

  type Actor = SessionRow["member"] | null;
  function operations(tx: Transaction, actor: Actor) {
    return {
      organization: () => organization(tx),
      createProject: (name: string) => tx.consoleProject.create({ data: { name, organizationId }, select: identity }),
      createEnvironment: (projectId: string, values: NewEnvironment) => insertEnvironment(tx, projectId, values),
      renameOrganization: (name: string) => tx.consoleOrganization.update({ where: { id: organizationId }, data: { name } }),
      renameProject: (id: string, name: string) => tx.consoleProject.update({ where: { id, organizationId }, data: { name } }),
      renameEnvironment: (id: string, name: string) => tx.managedEnvironment.update({
        where: { id, ...team }, data: { name }, select: identity,
      }),
      transfer: (sourceId: string, projectId: string, ids: string[]) => tx.managedEnvironment.updateMany({
        where: { ...team, projectId: sourceId, id: { in: ids } }, data: { projectId },
      }),
      audit(action: string, target: string) {
        if (!actor) throw new Error("Missing audit actor");
        return tx.auditEvent.create({
          data: { action: "workspace." + action, actor: "member:" + actor.id, target },
        });
      },
    };
  }

  return {
    organization: () => organization(db),
    countAdmins: () => db.dashboardMember.count({ where: { disabledAt: null, role: "admin" } }),
    defaultEnvironment: () => db.managedEnvironment.findFirstOrThrow({
      where: { id: rootEnvironment, ...team }, select: { clientId: true },
    }),
    material: (clientId: string) => db.managedEnvironment.findFirst({
      where: { clientId, ...team }, select: { id: true, keyMaterial: true },
    }),
    async change<T>(tokenHash: string, work: (actor: Actor, tx: ReturnType<typeof operations>) => Promise<T>, conflict: Error) {
      try {
        return await db.$transaction(async tx => {
          await lockAdminAccounts(tx);
          const active = await readSession(tx, tokenHash);
          const actor = active && !active.pending && active.member.authVersion === active.authVersion ? active.member : null;
          return work(actor, operations(tx, actor));
        });
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "P2002") throw conflict;
        throw error;
      }
    },
  };
}
