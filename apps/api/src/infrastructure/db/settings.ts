import type { Prisma } from "@prisma/client";
import type { Transaction } from "./environment.ts";
import type { GraphConfig, SmtpConfig, ProviderConfig } from "../../domain/mail.ts";

const activeSlot = "default";

export function createSettingsRepository(db: Transaction) {
  const environmentId = db.$environmentId;
  const byId = (id: string) => ({ environmentId_id: { environmentId, id } });
  const singleton = byId("default");
  return {
    getGraphMail: () => db.graphMailSettings.findUnique({ where: singleton }),
    getSmtp: () => db.smtpSettings.findUnique({ where: singleton }),
    getPublicSmtp: () => db.smtpSettings.findUnique({
      where: singleton, select: { host: true, port: true, username: true, from: true },
    }),
    getPublicGraphMail: () => db.graphMailSettings.findUnique({
      where: singleton, select: { enabled: true, tenantId: true, clientId: true, from: true },
    }),
    getActiveEmailProvider: () => db.emailProviderSettings.findUnique({ where: { environmentId_activeSlot: { environmentId, activeSlot } } }),
    getEmailProvider: (id: string) => db.emailProviderSettings.findUnique({ where: byId(id) }),
    listEmailProviders: () => db.emailProviderSettings.findMany({
      select: { id: true, region: true, username: true, accountId: true, from: true, activeSlot: true },
    }),
    saveEmailProvider: (id: string, data: Omit<ProviderConfig, "id">) =>
      db.emailProviderSettings.upsert({ where: byId(id), create: { id, ...data }, update: data }),
    async selectEmailProvider(id: string | null) {
      await db.emailProviderSettings.updateMany({ where: { activeSlot }, data: { activeSlot: null } });
      if (id) await db.emailProviderSettings.update({ where: byId(id), data: { activeSlot } });
    },
    saveGraphMail: (data: GraphConfig & { enabled: boolean; version: string }) => db.graphMailSettings.upsert({ where: singleton, create: { id: "default", ...data }, update: data }),
    saveSmtp: (data: SmtpConfig) => db.smtpSettings.upsert({ where: singleton, create: { id: "default", ...data }, update: data }),
    seedClient: (client: Prisma.OidcClientUncheckedCreateInput) => db.oidcClient.upsert({ where: { id: client.id }, update: {}, create: client }),
    seedMethod: (method: Prisma.LoginMethodUncheckedCreateInput) => db.loginMethod.createMany({ data: [method], skipDuplicates: true }),
    getMethod: (id: string) => db.loginMethod.findUnique({ where: byId(id) }),
    getMethodStatus: (id: string) => db.loginMethod.findUnique({ where: byId(id), select: { enabled: true } }),
    saveMethod: (id: string, data: Omit<Prisma.LoginMethodUncheckedCreateInput, "id" | "environmentId">) =>
      db.loginMethod.upsert({ where: byId(id), create: { id, ...data }, update: data }),
    getClient: (id: string) => db.oidcClient.findUnique({ where: { id } }),
    listClientCredentials: () => db.oidcClient.findMany({
      select: { id: true, name: true, secret: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    createClient: (data: Prisma.OidcClientUncheckedCreateInput) => db.oidcClient.create({ data }),
    async updateSecret(id: string, secret: string, overlap: boolean) {
      const current = await db.oidcClient.findUnique({ where: { id } });
      if (!current) return 0;
      if (overlap && current.previousUntil && current.previousUntil > new Date()) return -1;
      const { count } = await db.oidcClient.updateMany({ where: { id, secret: current.secret }, data: {
        secret, previousSecret: overlap ? current.secret : null,
        previousUntil: overlap ? new Date(Date.now() + 86400000) : null,
      } });
      return count;
    },
  };
}
