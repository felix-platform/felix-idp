import { createHash, randomBytes } from "node:crypto";
import { factorOptions, verifyFactor, newRecoveryCodes, challengeValue, readChallenge, useRecoveryCode } from "../auth/factors.ts";
import { adminSessionSeconds } from "../../application/admin.ts";
import { lockAdminAccounts, revokeMemberAccess } from "./accounts.ts";
import { fail } from "../../application/admin-error.ts";
import type { DashboardSession, Input } from "../../application/admin.ts";
import type { Database } from "./environment.ts";
import type { ConfigCipher } from "../auth/encryption.ts";
import { Prisma, type DashboardMember } from "@prisma/client";

const factors = (m: DashboardMember) => ({ recovery: !!m.recoveryHashes.length, totp: !!m.totp, passkey: !!m.credentialId });
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

type EmailCodes = ReturnType<typeof import("../../application/email-code.ts").createEmailCodes>;
export function dashboardSecurity(db: Database, issuer: URL, cipher: ConfigCipher, codes: EmailCodes) {
  const rpID = issuer.hostname;
  const origin = issuer.origin;
  return async (session: DashboardSession, action: string, input: Input = {}) => {
    if (action !== "send-code" && !(action === "begin" && input?.verificationCode !== undefined)) {
      return perform(session, action, input);
    }
    const kind = input?.kind;
    if (session.pending || (kind !== "passkey" && kind !== "totp")) fail("invalid_method");
    const target = { scope: "admin-mfa", email: session.member.email, context: session.tokenHash + ":" + kind };
    if (action === "send-code") {
      if (!await codes.available()) fail("email_unavailable");
      if (!await codes.send(target)) fail("mfa_send_failed");
      return { ok: true };
    }
    const account = await codes.verify({ ...target, code: input.verificationCode });
    if (!account || account.id !== session.member.id) fail("mfa_code_invalid");
    return perform(session, action, input, account.authVersion);
  };

  function perform(session: DashboardSession, action: string, input: Input, verifiedVersion?: number) {
    return db.$transaction(async tx => {
      await lockAdminAccounts(tx);
      const where = { tokenHash: session.tokenHash };
      const row = await tx.dashboardSession.findUnique({ where, include: { member: true } });
      if (!row || row.expiresAt <= new Date() || row.member.disabledAt ||
          row.authVersion !== row.member.authVersion || row.pending !== session.pending) fail("unauthorized");
      const m = row.member;
      const audit = (action: string, target?: string) => tx.auditEvent.create({ data: { action, actor: "member:" + m.id, target } });
      const update = (data: Prisma.DashboardSessionUpdateInput) => tx.dashboardSession.update({ where, data });
      if (action === "status") {
        return row.pending && row.replacingFactor ? { enroll: true, recovery: false } : factors(m);
      }
      if (!row.pending && ["role", "reset-mfa", "revoke-access"].includes(action)) {
        const id = input?.id;
        if (m.role !== "admin" || typeof id !== "string" || !id || id === m.id) fail("environment_access_denied");
        const target = await tx.dashboardMember.findUnique({ where: { id }, select: { email: true, role: true, disabledAt: true } });
        if (!target) fail("member_not_found");
        if (action === "revoke-access") {
          if (input.email !== target.email) fail("member_email_mismatch");
          // Sessions and unused email codes cascade with the membership.
          await tx.dashboardMember.delete({ where: { id } });
          await audit("team.member_access_revoked", "member:" + id);
          return { ok: true };
        }
        if (target.disabledAt) fail("member_not_found");
        const data: Prisma.DashboardMemberUpdateInput = { authVersion: { increment: 1 } };
        if (action === "role") {
          if (input.role !== "viewer" && input.role !== "admin") fail("invalid_member_filter");
          if (input.role === target.role) return { ok: true };
          data.role = input.role;
        } else {
          data.totp = null;
          data.lastStep = null;
          data.passkey = Prisma.DbNull;
          data.credentialId = null;
          data.recoveryHashes = [];
        }
        await tx.dashboardMember.update({ where: { id }, data });
        await revokeMemberAccess(tx, id);
        await audit(action === "role" ? "member.role_" + input.role : "team.member_mfa_reset", "member:" + id);
        return { ok: true };
      }
      const kind = input?.kind;
      if (kind !== "passkey" && kind !== "totp" && !(row.pending && kind === "recovery")) fail("invalid_method");
      if (row.replacingFactor && kind === "recovery") fail("invalid_method");
      const enroll = row.replacingFactor || (!row.pending && !factors(m)[kind]);
      const remove = !row.pending && !enroll;
      if (row.pending && !enroll && !factors(m)[kind]) fail("invalid_method");
      // Finish requires the single-use, purpose-bound challenge issued by begin.
      if (enroll && action === "begin" && verifiedVersion !== m.authVersion && Date.now() - row.startedAt.getTime() > 300000) fail("recent_login_required");
      const label = "totp:" + m.id;
      const purpose = kind + (enroll ? ":register" : remove ? ":remove" : ":login");
      if (action === "begin") {
        if (row.attempts >= 5 && row.challengeUntil && row.challengeUntil > new Date()) fail("busy");
        const options = await factorOptions({ kind, enroll, rpID, m });
        const challenge = cipher.encrypt(label, JSON.stringify({ purpose, value: challengeValue(options) }));
        await update({ challenge, challengeUntil: new Date(Date.now() + 300000),
          attempts: row.challengeUntil && row.challengeUntil > new Date() ? row.attempts : 0 });
        return options;
      }
      if (action !== "finish" || !row.challenge || !row.challengeUntil || row.challengeUntil <= new Date() || row.attempts >= 5) fail("invalid_method");
      const saved = readChallenge(cipher, label, row.challenge);
      if (!saved || saved.purpose !== purpose) fail("invalid_method");
      const data = kind === "recovery"
        ? useRecoveryCode(input.code, m.recoveryHashes)
        : await verifyFactor({ kind, enroll, remove, m, input, cipher, saved, label, rpID, origin });
      if (!data) {
        await update({ attempts: { increment: 1 }, ...(kind === "passkey" && { challenge: null }) });
        await audit("admin.mfa_failed");
        return { error: "factor_invalid" };
      }
      const recovery = enroll ? newRecoveryCodes() : null;
      if (recovery) data.recoveryHashes = recovery.hashes;
      if (remove && !(kind === "totp" ? m.credentialId : m.totp)) data.recoveryHashes = [];
      if (kind === "recovery") {
        await tx.dashboardMember.update({ where: { id: m.id }, data });
        await update({ replacingFactor: true, challenge: null, challengeUntil: null, attempts: 0 });
        await audit("admin.recovery_used");
        return { reenroll: true };
      }
      if (row.replacingFactor) {
        if (kind === "passkey") Object.assign(data, { totp: null, lastStep: null });
        else Object.assign(data, { credentialId: null, passkey: {} });
        await audit("admin.factor_replaced", kind);
      }
      await tx.dashboardMember.update({ where: { id: m.id }, data });
      if (!row.pending || row.replacingFactor) await tx.dashboardSession.deleteMany({ where: { memberId: m.id, NOT: where } });
      const token = randomBytes(32).toString("base64url");
      await update({ tokenHash: hash(token), pending: false, replacingFactor: false, challenge: null, challengeUntil: null, attempts: 0,
        ...(row.pending && { expiresAt: new Date(Date.now() + adminSessionSeconds * 1000) }) });
      await audit(row.pending ? "admin.sign_in" : remove ? "admin.factor_removed" : "admin.factor_added", kind);
      return { token, codes: recovery?.codes };
    });
  }
}
