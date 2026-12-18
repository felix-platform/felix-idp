import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type ConfigCipher = ReturnType<typeof createConfigCipher>;

export function createConfigCipher(encryptionKey: string | undefined) {
  const normalizedKey = encryptionKey?.trim() ?? "";
  if (!/^[a-f\d]{64}$/i.test(normalizedKey)) throw new Error("IDP_CONFIG_ENCRYPTION_KEY must be 64 hex characters");
  const key = Buffer.from(normalizedKey, "hex");

  function encrypt(label: string, value: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(label));
    const content = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), content]).toString("base64url");
  }

  function decrypt(label: string, value: string) {
    const bytes = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(label));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
  }

  return { encrypt, decrypt };
}
