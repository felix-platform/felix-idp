import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { AdapterPayload } from "oidc-provider";
import { sessionRequest } from "../../application/session-request.ts";
import type { Transaction } from "./environment.ts";

export async function rememberSession(db: Transaction, session: AdapterPayload, expiresAt: Date) {
  const { uid, accountId, loginTs, authorizations, amr } = session;
  if (!uid || !accountId || !loginTs) return;
  const hash = createHash("sha256").update(uid).digest("hex");
  const request = sessionRequest.getStore();
  const clients = Object.keys(authorizations ?? {});
  // Keep the original IP and user agent through identifier rotation and SSO.
  // Account and login time disambiguate different logins using the same cookie.
  await db.$executeRaw`
    INSERT INTO "aiquis_idp"."SessionHistory"
      ("environmentId", subject, "sessionHash", "startedAt", "expiresAt", methods, clients, "organizationId", "ipAddress", "userAgent")
    VALUES (${db.$environmentId}, ${accountId}, ${hash}, ${new Date(loginTs * 1000)}, ${expiresAt},
      ${amr ?? []}::text[], ${clients}::text[],
      (SELECT "organizationId" FROM "aiquis_idp"."OrganizationIdentity"
        WHERE "environmentId" = ${db.$environmentId} AND subject = ${accountId}),
      ${request?.ipAddress ?? null}, ${request?.userAgent ?? null})
    ON CONFLICT ("environmentId", subject, "startedAt", "sessionHash")
    DO UPDATE SET "expiresAt" = EXCLUDED."expiresAt", methods = EXCLUDED.methods, clients = EXCLUDED.clients
  `;
}

type SessionRow = {
  createdAt: Date | null; expiresAt: Date; active: boolean;
  methods: string[]; clients: string[]; organizationId: string | null; organizationName: string | null;
  ipAddress?: string | null; userAgent?: string | null;
};

export function accountSessions(db: Transaction, subject: string, offset: number, limit: number, showDevice: boolean) {
  // A missing OIDC record means the session has ended, even before its nominal
  // expiry. Also include sessions that predate history capture without guessing
  // where they were created. Never return the session ID, UID or their hashes.
  return db.$queryRaw<SessionRow[]>`
    WITH live AS (
      SELECT "expiresAt", payload, to_timestamp((payload->>'loginTs')::double precision) AS started,
        encode(sha256(convert_to(uid, 'UTF8')), 'hex') AS hash
      FROM "aiquis_idp"."OidcRecord"
      WHERE "environmentId" = ${db.$environmentId} AND kind = 'Session'
        AND "expiresAt" > now() - interval '30 days' AND payload->>'accountId' = ${subject}
    ), history AS (
      SELECT * FROM "aiquis_idp"."SessionHistory"
      WHERE "environmentId" = ${db.$environmentId} AND subject = ${subject} AND "expiresAt" > now() - interval '30 days'
    )
    SELECT COALESCE(l."expiresAt", h."expiresAt") AS "expiresAt", COALESCE(l.started, h."startedAt") AS "createdAt",
      COALESCE(l."expiresAt" > now(), false) AS active, h."organizationId", org.name AS "organizationName",
      COALESCE(h.methods, ARRAY(SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(l.payload->'amr') = 'array'
        THEN l.payload->'amr' ELSE '[]'::jsonb END))) AS methods,
      COALESCE(h.clients, ARRAY(SELECT jsonb_object_keys(CASE WHEN jsonb_typeof(l.payload->'authorizations') = 'object'
        THEN l.payload->'authorizations' ELSE '{}'::jsonb END))) AS clients
      ${showDevice ? Prisma.sql`, h."ipAddress", h."userAgent"` : Prisma.empty}
    FROM live l FULL JOIN history h ON l.hash = h."sessionHash" AND l.started = h."startedAt"
    LEFT JOIN "aiquis_idp"."CustomerOrganization" org ON org."environmentId" = h."environmentId" AND org.id = h."organizationId"
    ORDER BY active DESC, "createdAt" DESC NULLS LAST, "expiresAt" DESC, COALESCE(l.hash, h."sessionHash")
    LIMIT ${limit} OFFSET ${offset}
  `;
}
