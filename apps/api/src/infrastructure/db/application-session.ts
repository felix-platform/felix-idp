import type { SessionPolicy } from "../../application/client-settings.ts";
import type { Transaction } from "./environment.ts";
import { signInSessionSeconds } from "../../domain/login-methods.ts";

interface SessionActivity {
  clientId: string;
  uid: string;
  policy: SessionPolicy;
  loginTs?: number;
  issuedAt?: number;
}

// The SSO cookie is shared. A request from another application must never
// refresh this application's idle timer, or extend an earlier grant.
export async function applicationActive(db: Transaction, activity: SessionActivity) {
  const { clientId, uid: sessionUid, loginTs, issuedAt, policy } = activity;
  const where = { environmentId_clientId_sessionUid: { environmentId: db.$environmentId, clientId, sessionUid } };
  const row = await db.applicationSession.findUnique({ where });
  const now = new Date();
  if (!loginTs && !row) {
    // Already-issued tokens predate the per-app clock. A stricter policy
    // requires those clients to authenticate before it can be used.
    return !!issuedAt && !policy.idleTimeoutSeconds && policy.maxSessionSeconds >= signInSessionSeconds
      && now.getTime() < (issuedAt + (policy.accessTokenSeconds ?? signInSessionSeconds)) * 1000;
  }
  const authenticatedAt = loginTs ? new Date(loginTs * 1000) : row?.authenticatedAt;
  if (!authenticatedAt || (row && authenticatedAt < row.authenticatedAt)) return false;
  const expiresAt = new Date(authenticatedAt.getTime() + policy.maxSessionSeconds * 1000);
  if (expiresAt <= now) return false;
  if (issuedAt && (issuedAt * 1000 < authenticatedAt.getTime()
    || (policy.accessTokenSeconds && (issuedAt + policy.accessTokenSeconds) * 1000 <= now.getTime()))) return false;
  if (row && row.authenticatedAt.getTime() === authenticatedAt.getTime()) {
    if (now >= row.expiresAt || (policy.idleTimeoutSeconds
      && now.getTime() - row.lastSeenAt.getTime() >= policy.idleTimeoutSeconds * 1000)) return false;
    if (policy.idleTimeoutSeconds || now.getTime() - row.lastSeenAt.getTime() >= 30000) {
      await db.applicationSession.updateMany({
        where: { clientId, sessionUid, authenticatedAt, lastSeenAt: { lt: now } }, data: { lastSeenAt: now },
      });
    }
  } else if (loginTs) {
    const data = { authenticatedAt, expiresAt, lastSeenAt: now };
    if (row) {
      await db.applicationSession.updateMany({ where: { clientId, sessionUid, authenticatedAt: { lt: authenticatedAt } }, data });
    } else {
      await db.applicationSession.createMany({ data: [{ clientId, sessionUid, ...data }], skipDuplicates: true });
    }
  }
  return true;
}
