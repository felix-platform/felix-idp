import { isRecord } from "../../domain/input.ts";
import type { RegistrationResponseJSON, AuthenticationResponseJSON } from "@simplewebauthn/server";
import type { DashboardMember } from "@prisma/client";
import type { ConfigCipher } from "./encryption.ts";
import { Secret, TOTP } from "otpauth";
import { generateRegistrationOptions, generateAuthenticationOptions,
  verifyRegistrationResponse, verifyAuthenticationResponse } from "@simplewebauthn/server";
import { createHash, randomBytes } from "node:crypto";

type FactorMember = Pick<DashboardMember, "id" | "credentialId" | "passkey" | "totp" | "lastStep"> & { email: string | null };
type FactorRequest = { kind: string; enroll: boolean; rpID: string; m: FactorMember };
type Verification = FactorRequest & {
  remove?: boolean; input: Record<string, unknown>; cipher: ConfigCipher; saved: { value?: string }; label: string; origin: string;
};
export type FactorUpdate = {
  totp?: string | null; lastStep?: number | null; credentialId?: string | null;
  passkey?: { counter: number; publicKey: string } | Record<string, never>; recoveryHashes?: string[];
};

export function newRecoveryCodes() {
  const codes = Array.from({ length: 8 }, () => randomBytes(12).toString("hex"));
  return { codes, hashes: codes.map(recoveryHash) };
}
export const recoveryHash = (code: string) => createHash("sha256").update(code).digest("hex");

export async function factorOptions({ kind, enroll, rpID, m }: FactorRequest) {
  if (kind === "passkey") {
    if (enroll) return generateRegistrationOptions({
      rpName: "Felix IdP", rpID, userName: m.email || m.id, userID: createHash("sha256").update(m.id).digest(),
      authenticatorSelection: { userVerification: "required", residentKey: "preferred" },
    });
    if (!m.credentialId) throw new Error("Missing passkey");
    return generateAuthenticationOptions({ rpID, userVerification: "required",
      allowCredentials: [{ id: m.credentialId }] });
  }
  if (enroll) return { secret: new Secret({ size: 20 }).base32 };
  return {};
}

export function challengeValue(options: Awaited<ReturnType<typeof factorOptions>>) {
  return "secret" in options ? options.secret : "challenge" in options ? options.challenge : undefined;
}

export function readChallenge(cipher: ConfigCipher, label: string, encrypted: string) {
  const data: unknown = JSON.parse(cipher.decrypt(label, encrypted));
  if (!isRecord(data) || (data.value !== undefined && typeof data.value !== "string")) return null;
  return { value: data.value, purpose: data.purpose };
}

export function useRecoveryCode(code: unknown, hashes: string[]): FactorUpdate | undefined {
  if (typeof code !== "string") return;
  const hash = recoveryHash(code);
  if (hashes.includes(hash)) return { recoveryHashes: hashes.filter(value => value !== hash) };
}

export async function verifyFactor({ kind, enroll, remove, m, input, cipher, saved, label, rpID, origin }: Verification) {
  let data: FactorUpdate | undefined;
  if (kind === "totp") {
    const secret = enroll ? saved.value : m.totp && cipher.decrypt(label, m.totp);
    if (!secret) return;
    const otp = new TOTP({ secret });
    const timestamp = Date.now();
    const delta = typeof input.code === "string" && /^\d{6}$/.test(input.code)
      ? otp.validate({ token: input.code, timestamp, window: 1 }) : null;
    if (delta === null) return;
    const step = Math.floor(timestamp / 30000) + delta;
    if (enroll || m.lastStep === null || step > m.lastStep)
      data = { totp: remove ? null : cipher.encrypt(label, secret), lastStep: remove ? null : step };
  } else {
    const response = input.response;
    if (!saved.value || !response || typeof response !== "object" || !("id" in response)) return;
    const params = { expectedChallenge: saved.value,
      expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true };
    try {
      if (enroll) {
        const result = await verifyRegistrationResponse({ ...params, response: response as RegistrationResponseJSON });
        if (result.verified) {
          const { id, publicKey, counter } = result.registrationInfo.credential;
          data = { credentialId: id, passkey: { counter, publicKey: Buffer.from(publicKey).toString("base64url") } };
        }
      } else if (m.credentialId && response.id === m.credentialId && m.passkey && typeof m.passkey === "object"
          && !Array.isArray(m.passkey) && typeof m.passkey.publicKey === "string" && typeof m.passkey.counter === "number") {
        const result = await verifyAuthenticationResponse({ ...params, response: response as AuthenticationResponseJSON, credential: {
          id: m.credentialId, counter: m.passkey.counter, publicKey: Buffer.from(m.passkey.publicKey, "base64url") } });
        if (result.verified) data = remove ? { credentialId: null, passkey: {} }
          : { passkey: { publicKey: m.passkey.publicKey, counter: result.authenticationInfo.newCounter } };
      }
    } catch { /* Invalid authenticator responses consume an attempt below. */ }
  }
  return data;
}
