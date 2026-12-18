import { AsyncLocalStorage } from "node:async_hooks";

// Scope browser metadata to the protocol request that first saves a session.
// Never add it to OIDC claims, cookies or access tokens.
export const sessionRequest = new AsyncLocalStorage<{ ipAddress: string | null; userAgent: string | null }>();
