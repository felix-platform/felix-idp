import { AsyncLocalStorage } from "node:async_hooks";
import type { Transaction } from "./environment.ts";
import type { AdapterConstructor, AdapterPayload } from "oidc-provider";
import { rememberSession } from "./session-history.ts";
import { errors } from "oidc-provider";

// oidc-provider supplies its own adapter instance when Session.save() runs.
// Let the invitation transaction own that write without sharing it across requests.
export const sessionWriter = new AsyncLocalStorage<Transaction>();

export function oidcAdapter(db: Transaction, findClient: (id: string) => Promise<AdapterPayload | undefined>): AdapterConstructor {
  return class Adapter {
    readonly kind: string;

    constructor(kind: string) {
      this.kind = kind;
    }

    async upsert(id: string, payload: AdapterPayload, ttl?: number) {
      if (ttl === undefined || !Number.isFinite(ttl)) throw new Error("OIDC records require an expiry");
      const data = {
        payload: JSON.parse(JSON.stringify(payload)),
        expiresAt: new Date(Date.now() + ttl * 1000),
        grantId: payload.grantId ?? null,
        uid: payload.uid ?? null,
        userCode: payload.userCode ?? null,
      };
      const writer = this.kind === "Session" ? sessionWriter.getStore() ?? db : db;
      if (writer.$environmentId !== db.$environmentId) throw new Error("OIDC environment mismatch");
      await writer.oidcRecord.upsert({
        where: { environmentId_kind_id: { environmentId: db.$environmentId, kind: this.kind, id } },
        create: { kind: this.kind, id, ...data },
        update: data,
      });
      if (this.kind === "Session") {
        // A display-only history failure must never break an otherwise valid login.
        await rememberSession(writer, payload, data.expiresAt).catch(() => console.warn("Unable to record session history"));
      }
    }

    async read(filter: { id: string } | { uid: string } | { userCode: string }): Promise<AdapterPayload | undefined> {
      const record = await db.oidcRecord.findFirst({
        where: { kind: this.kind, expiresAt: { gt: new Date() }, ...filter },
      });
      if (!record?.payload || typeof record.payload !== "object" || Array.isArray(record.payload)) return undefined;
      const payload = record.payload as AdapterPayload;
      return record.consumedAt
        ? { ...payload, consumed: Math.floor(record.consumedAt.getTime() / 1000) }
        : payload;
    }

    find(id: string) { return this.kind === "Client" ? findClient(id) : this.read({ id }); }
    findByUid(uid: string) { return this.read({ uid }); }
    findByUserCode(userCode: string) { return this.read({ userCode }); }

    async consume(id: string) {
      const now = new Date();
      const { count } = await db.oidcRecord.updateMany({
        where: { kind: this.kind, id, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (count !== 1) throw new errors.InvalidGrant("authorization artifact is no longer valid");
    }

    async destroy(id: string) {
      await db.oidcRecord.deleteMany({ where: { kind: this.kind, id } });
    }

    async revokeByGrantId(grantId: string) {
      await db.oidcRecord.deleteMany({ where: { kind: this.kind, grantId } });
    }
  };
}
