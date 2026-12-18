import type { JWKS } from "oidc-provider";
import { isRecord, isStringArray } from "../../domain/input.ts";
import type { ConfigCipher } from "./encryption.ts";
import { generateKeyPair, randomBytes, randomUUID } from "node:crypto";
import { promisify } from "node:util";

const keyPair = promisify(generateKeyPair);

export async function generateIssuerKeys(): Promise<IssuerKeys> {
  const { privateKey } = await keyPair("rsa", { modulusLength: 2048 });
  return {
    cookieKeys: [randomBytes(32).toString("base64url")],
    jwks: { keys: [{ ...privateKey.export({ format: "jwk" }), kid: randomUUID(), use: "sig", alg: "RS256" }] },
  };
}

// Bind the ciphertext to the immutable environment ID, independent of project
// names and of the project that currently owns this environment.
export type IssuerKeys = { cookieKeys: string[]; jwks: JWKS };
export type KeyMaterial = { keys: IssuerKeys; encryptionKey: string };

export function parseIssuerKeys(value: unknown): IssuerKeys {
  if (!isRecord(value) || !isStringArray(value.cookieKeys) || !value.cookieKeys.length
      || !isRecord(value.jwks) || !Array.isArray(value.jwks.keys) || !value.jwks.keys.length
      || !value.jwks.keys.every(key => isRecord(key) && typeof key.kty === "string")) {
    throw new Error("Invalid issuer keys");
  }
  return { cookieKeys: value.cookieKeys, jwks: { keys: value.jwks.keys } };
}

export function environmentKeys(cipher: ConfigCipher) {
  return {
    async generate() {
      const id = randomUUID();
      const keys = await generateIssuerKeys();
      const material = { keys, encryptionKey: randomBytes(32).toString("hex") };
      return { id, keyMaterial: cipher.encrypt("environment:" + id, JSON.stringify(material)) };
    },
    read(id: string, value: string): KeyMaterial {
      const material: unknown = JSON.parse(cipher.decrypt("environment:" + id, value));
      if (!isRecord(material) || typeof material.encryptionKey !== "string") throw new Error("Invalid environment keys");
      return { keys: parseIssuerKeys(material.keys), encryptionKey: material.encryptionKey };
    },
  };
}
