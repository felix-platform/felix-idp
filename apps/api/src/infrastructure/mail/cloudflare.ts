import { isRecord } from "../../domain/input.ts";
import type { MailMessage, ProviderConfig } from "../../domain/mail.ts";

export async function sendCloudflareEmail({ accountId, credential, from }: ProviderConfig,
  { email, subject, text }: MailMessage, request = fetch) {
  if (!accountId) throw new Error("Missing Cloudflare account ID");
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/email/sending/send`;
  const response = await request(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${credential}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: { address: from, name: "Felix IdP" }, to: email, subject, text }),
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  const payload: unknown = response.ok ? await response.json() : null;
  const result = isRecord(payload) && payload.success === true && isRecord(payload.result) ? payload.result : null;
  const accepted = [result?.delivered, result?.queued].some(recipients =>
    Array.isArray(recipients) && recipients.includes(email));
  if (!accepted) throw new Error("Cloudflare Email Sending did not accept the recipient");
}
