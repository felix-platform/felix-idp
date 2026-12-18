import type { ExternalProvider } from "../domain/login-methods.ts";
import type { createOidcUpstream } from "../infrastructure/auth/oidc-upstream.ts";
import type { createSignInRepository } from "../infrastructure/db/sign-in.ts";
import type { Settings } from "./settings.ts";
import { interactionTtl } from "./sign-in.ts";

export type ExternalClaims = Pick<import("openid-client").IDToken, "iss" | "sub"> & {
  avatar: Buffer<ArrayBuffer> | null;
  name?: unknown;
  email?: unknown;
  email_verified?: unknown;
  preferred_username?: unknown;
  tid?: unknown;
  oid?: unknown;
};

export function createExternalLogin({ protocol, settings, repository, methodFor = name => name }: {
  protocol: ReturnType<typeof createOidcUpstream>;
  settings: Settings;
  repository: ReturnType<typeof createSignInRepository>;
  methodFor?: (name: ExternalProvider) => string;
}) {
  return {
    async start(name: ExternalProvider, interactionId: string, statePrefix = "") {
      const upstream = await settings.upstream(methodFor(name)).catch(() => null);
      if (!upstream) return null;
      const { location, state, nonce, verifier } = await protocol.authorize(name, upstream.client, statePrefix);
      await repository.saveExternalLogin({
        state, nonce, verifier, provider: name, interactionId, configVersion: upstream.version,
        expiresAt: new Date(Date.now() + interactionTtl * 1000),
      });
      return location;
    },

    async claims(name: ExternalProvider, interactionId: string, callback: URL, state: string): Promise<ExternalClaims | null> {
      try {
        const attempt = await repository.takeExternalLogin({ state, interactionId, provider: name });
        if (!attempt) return null;
        const upstream = await settings.upstream(methodFor(name), attempt.configVersion);
        if (!upstream) return null;
        const { claims, loadAvatar } = await protocol.verify(upstream.client, callback, state, attempt);
        if (!claims?.sub || (upstream.tenantId && claims.tid !== upstream.tenantId)) return null;
        // A missing or unavailable photo must not block sign-in or erase a previous one.
        return { ...claims, avatar: await loadAvatar().catch(() => null) };
      } catch {
        return null;
      }
    },
  };
}
