import { isRecord } from "../../domain/input.ts";
import type { GraphConfig, MailMessage } from "../../domain/mail.ts";

export function createGraphMailSender(config: GraphConfig, request = fetch) {
  let cached: { accessToken: string; refreshAt: number } | undefined;
  let pending: Promise<string> | undefined;

  async function refreshToken() {
    const response = await request(`https://login.microsoftonline.com/${config.tenantId}/oauth2/v2.0/token`, {
      method: "POST",
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret,
        grant_type: "client_credentials", scope: "https://graph.microsoft.com/.default" }),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Microsoft Graph token request failed (${response.status})`);
    }
    const payload: unknown = await response.json();
    const { access_token: accessToken, expires_in: seconds } = isRecord(payload) ? payload : {};
    if (typeof accessToken !== "string" || !accessToken || typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
      throw new Error("Microsoft Graph returned an invalid access token");
    }
    cached = { accessToken, refreshAt: Date.now() + (seconds - 60) * 1000 };
    return accessToken;
  }

  async function accessToken() {
    if (cached && cached.refreshAt > Date.now()) return cached.accessToken;
    pending ??= refreshToken().finally(() => { pending = undefined; });
    return pending;
  }

  return {
    async verify() {
      await accessToken();
      return true;
    },

    async send({ email, subject, text }: MailMessage) {
      const response = await request(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(config.from)}/sendMail`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            subject, body: { contentType: "Text", content: text },
            toRecipients: [{ emailAddress: { address: email } }],
          },
          saveToSentItems: false,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      if (response.status !== 202) {
        await response.body?.cancel();
        throw new Error(`Microsoft Graph rejected email (${response.status})`);
      }
    },
  };
}
