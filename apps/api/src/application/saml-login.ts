import { connection } from "./directory.ts";
import { normalizeEmail, type SamlIdentity } from "../domain/identity.ts";
import { isRecord } from "../domain/input.ts";
import type { createSamlProtocol } from "../infrastructure/auth/saml.ts";
import type { createSamlRepository } from "../infrastructure/db/saml.ts";
import { randomBytes } from "node:crypto";

export const samlLifetimeMs = 300_000;

function isIdentity(value: unknown): value is SamlIdentity {
  return isRecord(value) && value.provider === "saml" && typeof value.id === "string"
    && (value.legacyId === undefined || typeof value.legacyId === "string")
    && (value.email === null || typeof value.email === "string") && (value.name === null || typeof value.name === "string");
}

export function createSamlLogin({ originOrg, issuer, repository, adminProtocol }: {
  originOrg?: string; issuer: URL;
  adminProtocol: (config: Parameters<typeof createSamlProtocol>[0]["config"]) => ReturnType<typeof createSamlProtocol>;
  repository: ReturnType<typeof createSamlRepository>;
}) {
  async function scoped(id: string) {
    const row = await repository.organization(id);
    return row?.signingCertificate && row.entraTenant
      ? adminProtocol(connection(issuer, id, row.entraTenant, row.signingCertificate, id === originOrg)) : null;
  }
  return {
    metadata: async () => (originOrg ? await scoped(originOrg) : null)?.metadata(),
    async beginAdmin(version: string, config: Parameters<typeof adminProtocol>[0]) {
      const relay = "admin." + randomBytes(32).toString("base64url");
      await repository.saveFlow(relay, version);
      return { relay, location: await adminProtocol(config).authorizationUrl(relay) };
    },
    async verifyAdmin(relay: string, response: string, config: Parameters<typeof adminProtocol>[0]) {
      if (!relay.startsWith("admin.")) return null;
      const attempt = await repository.findFlow(relay);
      if (!attempt) return null;
      const verified = await adminProtocol(config).verify(relay, response);
      if (!verified?.microsoftIdentity || !await repository.consumeAdminFlow(attempt)) return null;
      return { microsoftIdentity: verified.microsoftIdentity, version: attempt.value };
    },
    async begin(interactionId: string, input: unknown) {
      const email = normalizeEmail(input);
      if (!email) return null;
      const organization = await repository.resolveOrganization(email);
      const selected = organization ? await scoped(organization) : null;
      if (!selected) return null;
      const relay = randomBytes(32).toString("base64url");
      await repository.saveFlow(relay, JSON.stringify({ organization, interactionId }));
      return { relay, location: await selected.authorizationUrl(relay) };
    },
    async verify(relay: string, response: string) {
      const attempt = await repository.findFlow(relay);
      if (!attempt) return false;
      if (attempt.value.startsWith("{")) {
        const flow: unknown = JSON.parse(attempt.value);
        if (!isRecord(flow) || typeof flow.organization !== "string" || typeof flow.interactionId !== "string") return false;
        const verified = await (await scoped(flow.organization))?.verify(relay, response);
        if (!verified?.microsoftIdentity) return false;
        const oid = verified.microsoftIdentity.split(":")[1];
        const row = await repository.identity(flow.organization, oid, verified.identity);
        if (!row) return false;
        return repository.prepareFlow(relay, attempt, { ...verified.identity, id: row.subject, legacyId: undefined }, flow.interactionId);
      }
      return false;
    },
    async finish(relay: string, interactionId: string) {
      const attempt = await repository.findFlow(relay);
      if (!attempt?.value.startsWith("{")) return null;
      const saved: unknown = JSON.parse(attempt.value);
      if (!isRecord(saved) || saved.interactionId !== interactionId || !isIdentity(saved.identity)) return null;
      return repository.completeFlow(attempt, saved.identity);
    },
  };
}
