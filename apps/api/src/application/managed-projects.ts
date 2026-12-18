import type { DashboardSession, Input } from "./admin.ts";
import type { managedProjectRepository } from "../infrastructure/db/projects.ts";
import type { environmentKeys } from "../infrastructure/auth/environment-keys.ts";
import { AdminError, fail } from "./admin-error.ts";
import { clientIdFromIssuer, environmentIssuer } from "../domain/issuer.ts";

type Repository = ReturnType<typeof managedProjectRepository>;
type Organization = Awaited<ReturnType<Repository["organization"]>>;
type ProjectTx = Parameters<Parameters<Repository["change"]>[1]>[1];
type Environment = Organization["projects"][number]["managedEnvironments"][number];
type Options = { repository: Repository; keys: ReturnType<typeof environmentKeys>; origin: string; defaultIssuer: string };

function label(value: unknown, code: string) {
  const name = typeof value === "string" && value.normalize("NFKC").trim();
  if (!name || name.length > 100 || /[\p{Cc}\p{Cf}]/u.test(name)) fail(code);
  return name;
}

function ensureUnique(entries: { id: string; name: string }[], name: string, error: string, id?: string) {
  if (entries.some(item => item.id !== id && item.name.normalize("NFKC").toLowerCase() === name.toLowerCase())) fail(error);
}

export function createManagedProjects({ repository, keys, origin, defaultIssuer }: Options) {
  const describe = ({ clientId, name, kind }: Environment) => ({ clientId, name, kind, issuer: environmentIssuer(origin, clientId) });
  const selected = (value: unknown) => clientIdFromIssuer(origin, value) ?? fail("environment_not_found");
  const fresh = async (name: string, kind: Environment["kind"]) => ({ name, kind, ...await keys.generate() });

  function change<T>(session: DashboardSession, conflict: string, work: (tx: ProjectTx, org: Organization) => Promise<T>) {
    return repository.change(session.tokenHash, async (actor, tx) => {
      if (!actor) fail("unauthorized");
      if (actor.role !== "admin") fail("environment_access_denied");
      return work(tx, await tx.organization());
    }, new AdminError(conflict));
  }

  async function workspace(requested = defaultIssuer, canManage = false) {
    const [org, activeAdminCount] = await Promise.all([repository.organization(), repository.countAdmins()]);
    const projects = org.projects.map(({ id, name, managedEnvironments }) => ({
      id, name, environments: managedEnvironments.map(describe),
    }));
    function context(issuer: string) {
      for (const project of projects) {
        const env = project.environments.find(e => e.issuer === issuer);
        if (env) return { organizationName: org.name, projectName: project.name, name: env.name, kind: env.kind };
      }
      fail("environment_not_found");
    }
    return {
      managedProjects: true, canManage, activeAdminCount,
      currentIssuer: requested, currentEnvironment: context(requested),
      defaultIssuer, consoleIssuer: defaultIssuer, consoleEnvironment: context(defaultIssuer), includeLocal: true,
      managedEnvironments: projects.flatMap(project => project.environments).filter(env => env.issuer !== defaultIssuer),
      organizations: [{ id: org.id, name: org.name, projects }],
    };
  }

  async function createProject(session: DashboardSession, input: Input) {
    const name = label(input?.projectName, "invalid_project");
    const transfer = input.transfer;
    let clientIds: string[] = [];
    if (transfer !== undefined) {
      if (!transfer || typeof transfer !== "object" || !("confirmed" in transfer) || transfer.confirmed !== true
          || !("sourceProjectId" in transfer) || !("issuers" in transfer) || !Array.isArray(transfer.issuers)
          || !transfer.issuers.length || input.production !== undefined) fail("invalid_transfer");
      clientIds = transfer.issuers.map(selected);
    }
    if (input.production !== undefined && typeof input.production !== "boolean") fail("invalid_project");
    const planned = transfer ? [] : await Promise.all([
      fresh("Staging", "nonproduction"), ...(input.production === false ? [] : [fresh("Production", "production")]),
    ]);
    return change(session, "project_exists", async (tx, org) => {
      ensureUnique(org.projects, name, "project_exists");
      const project = await tx.createProject(name);
      const environments: Environment[] = [];
      if (transfer) {
        const source = org.projects.find(p => p.id === transfer.sourceProjectId);
        if (!source || clientIds.length >= source.managedEnvironments.length) fail("invalid_transfer");
        const moved = source.managedEnvironments.filter(e => clientIds.includes(e.clientId));
        if (moved.length !== clientIds.length) fail("invalid_transfer");
        const ids = moved.map(e => e.id);
        const result = await tx.transfer(source.id, project.id, ids);
        if (result.count !== ids.length) fail("invalid_transfer");
        for (const env of moved) {
          environments.push(env);
          await tx.audit("environment_transferred", JSON.stringify([source.id, project.id, env.id]));
        }
      } else {
        for (const env of planned) environments.push(await tx.createEnvironment(project.id, env));
      }
      await tx.audit("project_created", project.id);
      return { ...project, environments: environments.map(describe) };
    });
  }

  async function saveEnvironment(session: DashboardSession, input: Input) {
    const name = label(input?.environmentName, "invalid_environment");
    if (input.issuer !== undefined || (input.kind !== "production" && input.kind !== "nonproduction")) fail("invalid_environment");
    const env = await fresh(name, input.kind);
    return change(session, "environment_exists", async (tx, org) => {
      const project = org.projects.find(p => p.id === input.projectId);
      if (!project) fail("not_found");
      ensureUnique(project.managedEnvironments, name, "environment_exists");
      const created = await tx.createEnvironment(project.id, env);
      await tx.audit("environment_saved", env.id);
      return describe(created);
    });
  }

  return {
    workspace, createProject, saveEnvironment,
    async renameOrganization(session: DashboardSession, id: string, input: Input) {
      const name = label(input?.name, "invalid_organization");
      await change(session, "organization_exists", async (tx, org) => {
        if (org.id !== id) fail("not_found");
        await tx.renameOrganization(name);
        await tx.audit("organization_updated", id);
      });
    },
    async renameProject(session: DashboardSession, id: string, input: Input) {
      const name = label(input?.name, "invalid_project");
      await change(session, "project_exists", async (tx, org) => {
        if (!org.projects.some(p => p.id === id)) fail("not_found");
        ensureUnique(org.projects, name, "project_exists", id);
        await tx.renameProject(id, name);
        await tx.audit("project_updated", id);
      });
    },
    async updateEnvironment(session: DashboardSession, input: Input) {
      const clientId = selected(input?.originalIssuer);
      const name = label(input?.name, "invalid_environment");
      if (input.issuer !== undefined || input.kind !== undefined) fail("current_issuer_readonly");
      await change(session, "environment_exists", async (tx, org) => {
        const project = org.projects.find(p => p.managedEnvironments.some(e => e.clientId === clientId));
        if (!project) fail("environment_not_found");
        const { id } = project.managedEnvironments.find(e => e.clientId === clientId) ?? fail("environment_not_found");
        ensureUnique(project.managedEnvironments, name, "environment_exists", id);
        await tx.renameEnvironment(id, name);
        await tx.audit("environment_updated", id);
      });
    },
  };
}
