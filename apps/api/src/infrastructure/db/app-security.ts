import type { Database, Transaction } from "./environment.ts";
import type { ConfigCipher } from "../auth/encryption.ts";
import type { Address } from "../../domain/ip-allowlist.ts";
import type { Prisma } from "@prisma/client";
import { applicationActive } from "./application-session.ts";
import { canAccessClient } from "./client-access.ts";
import { randomBytes, createHash } from "node:crypto";
import { permits } from "../../domain/ip-allowlist.ts";
import { factorOptions, verifyFactor, newRecoveryCodes, challengeValue, readChallenge, useRecoveryCode } from "../auth/factors.ts";

const kind = "AppFactor";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const fields = { networks: true, requireMfa: true };
const invalid = { error: "factor_invalid" };

type FactorState = {
  accountId: string; binding: string; tries: number; method: string; authVersion?: number;
  factor?: string; challenge?: string | null; version?: number; replaceVersion?: number;
};

function isFactorState(state: Prisma.JsonValue | undefined): state is FactorState {
  return !!state && typeof state === "object" && !Array.isArray(state) && typeof state.accountId === "string"
    && typeof state.binding === "string" && typeof state.tries === "number" && typeof state.method === "string"
    && (state.authVersion === undefined || typeof state.authVersion === "number")
    && (state.challenge == null || typeof state.challenge === "string");
}

export function appSecurity(db: Database, issuer: URL, cipher: ConfigCipher) {
  const reference = (id: string) => ({ environmentId_kind_id: { environmentId: db.$environmentId, kind, id } });
  async function policy(subject: string, address: Address | null, reader: Transaction = db) {
    const local = subject.startsWith("password:");
    const [global, groups] = await Promise.all([
      reader.ipAllowlist.findUnique({ where: { environmentId_scope: { environmentId: db.$environmentId, scope: "app" } }, select: fields }),
      reader.customerOrganization.findMany({ where: local
        ? { members: { some: { accountId: subject.slice(9), inactiveAt: null } } }
        : { externalMembers: { some: { accountId: subject, inactiveAt: null } } }, select: fields }),
    ]);
    return { allowed: groups.every(group => permits(group.networks, address)),
      required: !!global?.requireMfa || groups.some(group => group.requireMfa) };
  }
  return {
    policy,
    active: (activity: Parameters<typeof applicationActive>[1]) => applicationActive(db, activity),
    canAccess: (subject: string, clientId: string, reader: Transaction = db) => canAccessClient(reader, subject, clientId),
    async start(id: string, accountId: string, authVersion: number | undefined, method: string) {
      const binding = randomBytes(32).toString("base64url");
      const data = { payload: { accountId, authVersion, method, binding: digest(binding), tries: 0 },
        expiresAt: new Date(Date.now() + 300000) };
      await db.oidcRecord.upsert({ where: reference(id), create: { kind, id, ...data }, update: data });
      return binding;
    },
    async step(id: string, binding: string | undefined, action: string, input: Record<string, unknown> | null, address: Address | null) {
      return db.$transaction(async tx => {
        const where = reference(id);
        const row = await tx.oidcRecord.findUnique({ where });
        const state = row?.payload;
        if (!binding || !row || !isFactorState(state) || state.binding !== digest(binding) || row.expiresAt <= new Date() || state.tries >= 5) return invalid;
        if (!(await policy(state.accountId, address, tx)).allowed) return { error: "ip_denied" };
        const local = state.accountId.startsWith("password:");
        const filter = local ? { id: state.accountId.slice(9), isAdmin: false, disabledAt: null }
          : { id: state.accountId, disabledAt: null };
        const m = local ? await tx.passwordAccount.findFirst({ where: filter }) : await tx.externalAccount.findFirst({ where: filter });
        if (!m || (state.authVersion !== undefined && (!("authVersion" in m) || m.authVersion !== state.authVersion))) return invalid;
        const replacing = state.replaceVersion === m.factorVersion;
        const enroll = replacing || (!m.totp && !m.credentialId);
        if (action === "status") return { enroll, totp: !!m.totp, passkey: !!m.credentialId, recovery: !replacing && !!m.recoveryHashes.length };
        const factor = input?.kind;
        if (!input || (factor !== "totp" && factor !== "passkey" && factor !== "recovery")) return invalid;
        if (factor === "recovery" ? enroll || !m.recoveryHashes.length : !enroll && !(factor === "totp" ? m.totp : m.credentialId)) return invalid;
        const label = "app:" + state.accountId;
        const params = { kind: factor, enroll, rpID: issuer.hostname, origin: issuer.origin,
          m: { ...m, id: label }, input, cipher, label };
        const change = async (payload: FactorState) => {
          // Compare-and-swap prevents concurrent use of a single challenge.
          const result = await tx.oidcRecord.updateMany({ where: { kind, id, payload: { equals: state } }, data: { payload } });
          return result.count === 1;
        };
        if (action === "begin") {
          const options = await factorOptions(params);
          const challenge = cipher.encrypt(label, JSON.stringify({ value: challengeValue(options) }));
          return await change({ ...state, challenge, factor, version: m.factorVersion }) ? options : invalid;
        }
        if (state.factor !== factor || state.version !== m.factorVersion || !state.challenge) return invalid;
        const saved = readChallenge(cipher, label, state.challenge);
        if (!saved) return invalid;
        const data = factor === "recovery"
          ? useRecoveryCode(input.code, m.recoveryHashes)
          : await verifyFactor({ ...params, saved });
        if (!data) {
          await change({ ...state, tries: state.tries + 1, challenge: factor === "passkey" ? null : state.challenge });
          return invalid;
        }
        if (!await change({ ...state, challenge: null, ...(factor === "recovery" && { replaceVersion: m.factorVersion + 1 }) })) return invalid;
        const recovery = enroll ? newRecoveryCodes() : null;
        if (recovery) {
          data.recoveryHashes = recovery.hashes;
          if (factor === "passkey") Object.assign(data, { totp: null, lastStep: null });
          else Object.assign(data, { credentialId: null, passkey: {} });
        }
        const update = { where: { ...filter, factorVersion: m.factorVersion,
          ...(state.authVersion !== undefined && { authVersion: state.authVersion }) },
          data: { ...data, factorVersion: { increment: 1 } } };
        const updated = local ? await tx.passwordAccount.updateMany(update) : await tx.externalAccount.updateMany(update);
        if (!updated.count) {
          await tx.oidcRecord.delete({ where });
          return invalid;
        }
        await tx.auditEvent.create({ data: { actor: state.accountId, action: "app.mfa_" + (enroll ? "registered" : "verified"), target: factor } });
        if (factor === "recovery") return { reenroll: true };
        await tx.oidcRecord.delete({ where });
        return { accountId: state.accountId, method: state.method, authVersion: state.authVersion, codes: recovery?.codes };
      });
    },
  };
}
