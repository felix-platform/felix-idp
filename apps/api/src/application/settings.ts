import type { AdapterPayload } from "oidc-provider";
import type { ConfigCipher } from "../infrastructure/auth/encryption.ts";
import type { ExternalCredentials, discoverUpstream } from "../infrastructure/auth/discover.ts";
import type { createSettingsRepository } from "../infrastructure/db/settings.ts";
import type { createGraphMailSender } from "../infrastructure/mail/graph.ts";
import type { GraphConfig, LoginMessage, MailMessage, ProviderAccount, ProviderConfig, SmtpConfig } from "../domain/mail.ts";
import { randomBytes, randomUUID } from "node:crypto";
import { dashboardSamlMethod, dashboardExternalMethods, dashboardPasswordMethod, externalProvider, loginMethods } from "../domain/login-methods.ts";
import { emailProviderIds, identifySmtpProvider, loginEmailContent, memberInvitationEmailContent,
  namedProviderSmtp, readNamedEmailProvider, readSmtpSettings, readGraphMailSettings } from "../domain/mail.ts";

type SettingsRepository = ReturnType<typeof createSettingsRepository>;
type GraphSender = ReturnType<typeof createGraphMailSender>;
type Discovery = ReturnType<typeof discoverUpstream>;
type Dependencies = {
  repository: SettingsRepository;
  cipher: ConfigCipher;
  discoverUpstream: typeof discoverUpstream;
  initialSmtp?: SmtpConfig | null;
  graphSenderFor(config: GraphConfig): GraphSender;
  sendSmtp(config: SmtpConfig, message: MailMessage): Promise<void>;
  sendCloudflare(config: ProviderConfig, message: MailMessage): Promise<void>;
  verifySmtp(config: SmtpConfig): Promise<boolean>;
};
type Seed = { client?: { id: string; secret: string; redirectUri: string }; methods?: Record<string, ExternalCredentials> };
export type MethodInput = { enabled: boolean; clientId: string | null; clientSecret?: string; tenantId: string | null };
export type Settings = ReturnType<typeof createSettingsService>;

function secretPreview(secret: string) {
  const suffix = secret.slice(-4);
  return secret.length > 4 && /^[A-Za-z0-9_-]{4}$/.test(suffix) ? `...${suffix}` : "...";
}

export function createSettingsService({ repository, cipher: { encrypt, decrypt }, discoverUpstream,
  initialSmtp, graphSenderFor, sendSmtp, verifySmtp, sendCloudflare }: Dependencies) {
  const discovery = new Map<string, { version: string; client: Discovery }>();
  let graphSender: { version: string; sender: GraphSender } | undefined;

  async function getGraphSender(onlyEnabled: boolean) {
    const stored = await repository.getGraphMail();
    if (!stored || (onlyEnabled && !stored.enabled)) return null;
    if (graphSender?.version !== stored.version) {
      const config = { ...stored, clientSecret: decrypt("graph-mail:secret", stored.clientSecret) };
      graphSender = { version: stored.version, sender: graphSenderFor(config) };
    }
    return graphSender.sender;
  }

  async function smtpConfig(store = repository) {
    const stored = await store.getSmtp();
    if (!stored) return initialSmtp;
    return { ...stored, password: decrypt("smtp:password", stored.password) };
  }

  const providerSecret = (id: string) => `email-provider:${id}`;
  const sameProviderAccount = (left: ProviderAccount, right: ProviderAccount) => left?.region === right.region
    && left?.username === right.username && left?.accountId === right.accountId;

  function sendNamed(config: ProviderConfig, message: MailMessage) {
    const decoded = { ...config, credential: decrypt(providerSecret(config.id), config.credential) };
    return decoded.id === "cloudflare" ? sendCloudflare(decoded, message) : sendSmtp(namedProviderSmtp(decoded), message);
  }

  async function legacyEmailStatus() {
    const [graph, smtp] = await Promise.all([repository.getPublicGraphMail(), repository.getPublicSmtp()]);
    const smtpSettings = smtp ?? initialSmtp;
    const identified = identifySmtpProvider(smtpSettings);
    return { identified, active: graph?.enabled ? "graph" : identified?.id ?? (smtpSettings ? "smtp" : null) };
  }

  async function sendEmail(message: MailMessage) {
    const active = await repository.getActiveEmailProvider();
    if (active) return sendNamed(active, message);
    const graph = await getGraphSender(true);
    if (graph) return graph.send(message);
    const config = await smtpConfig();
    if (!config) throw new Error("Email delivery is not configured");
    await sendSmtp(config, message);
  }

  return {
    factorCipher: { encrypt, decrypt },
    async seed({ client, methods = {} }: Seed) {
      if (client) {
        await repository.seedClient({
          id: client.id, name: client.id, redirectUris: [client.redirectUri],
          secret: encrypt(`client:${client.id}`, client.secret),
        });
      }
      // Retain the shared provider settings already in use before seeding application defaults.
      for (const [name, id] of Object.entries(dashboardExternalMethods)) {
        if (await repository.getMethodStatus(id)) continue;
        const legacy = await repository.getMethod(name);
        const clientSecret = legacy?.clientSecret &&
          encrypt(`method:${id}`, decrypt(`method:${name}`, legacy.clientSecret));
        await repository.seedMethod({
          id, enabled: Boolean(legacy?.enabled && legacy.clientId && clientSecret),
          clientId: legacy?.clientId, tenantId: legacy?.tenantId, version: legacy?.version, clientSecret,
        });
      }
      for (const name of loginMethods) {
        const initial = methods[name];
        await repository.seedMethod({
          id: name, enabled: name === "email" || Boolean(initial),
          clientId: initial?.clientId, tenantId: initial?.tenantId,
          clientSecret: initial && encrypt(`method:${name}`, initial.clientSecret),
        });
      }
      const password = await repository.getMethodStatus("password");
      await repository.seedMethod({ id: dashboardPasswordMethod, enabled: password?.enabled ?? false });
    },

    async smtpSettings() {
      const stored = await repository.getPublicSmtp();
      if (stored) return { ...stored, hasPassword: true };
      const initial = initialSmtp;
      return { host: initial?.host ?? "", port: initial?.port ?? 587, username: initial?.username ?? "",
        from: initial?.from ?? "", hasPassword: Boolean(initial) };
    },

    async emailAvailable() {
      if (initialSmtp || await repository.getActiveEmailProvider()) return true;
      return Boolean((await legacyEmailStatus()).active);
    },

    async emailProviders() {
      const [rows, legacy] = await Promise.all([repository.listEmailProviders(), legacyEmailStatus()]);
      const selected = rows.find(row => row.activeSlot)?.id ?? null;
      const profiles: ({ id: string; from: string; saved: boolean } & Partial<ProviderAccount>)[] = rows.map(({ activeSlot, ...profile }) => ({ ...profile, saved: true }));
      if (legacy.identified && !profiles.some(row => row.id === legacy.identified?.id)) {
        profiles.push({ ...legacy.identified, saved: false });
      }
      return { selected, active: selected ?? legacy.active, fallback: legacy.active, profiles };
    },

    async saveEmailProvider(writer: SettingsRepository, id: string, input: Record<string, unknown>) {
      const data = readNamedEmailProvider(id, input);
      if (!data) return false;
      const { credential, ...config } = data;
      const current = await writer.getEmailProvider(id);
      let encrypted = credential ? encrypt(providerSecret(id), credential)
        : current && sameProviderAccount(current, config) ? current.credential : null;
      if (!encrypted && !current && id !== "cloudflare") {
        const fallback = await smtpConfig(writer);
        const legacy = identifySmtpProvider(fallback);
        if (fallback && legacy?.id === id && (id !== "ses" || (legacy.region === config.region && legacy.username === config.username))) {
          encrypted = encrypt(providerSecret(id), fallback.password);
        }
      }
      if (!encrypted) return false;
      await writer.saveEmailProvider(id, { ...config, credential: encrypted });
      return true;
    },

    async selectEmailProvider(writer: SettingsRepository, id: string | null) {
      if (id !== null && (!emailProviderIds.includes(id) || !await writer.getEmailProvider(id))) return false;
      await writer.selectEmailProvider(id);
      return true;
    },

    async testEmailProvider(id: string | undefined, email: string) {
      const message = { email, requestId: randomUUID(), subject: "Felix IdP テストメール",
        text: "Felix IdPのメール送信設定を確認するためのテストメールです。" };
      if (id === undefined) {
        await sendEmail(message);
        return true;
      }
      if (!emailProviderIds.includes(id)) return false;
      const configured = await repository.getEmailProvider(id);
      if (configured) {
        await sendNamed(configured, message);
        return true;
      }
      const smtp = await smtpConfig();
      if (!smtp || identifySmtpProvider(smtp)?.id !== id) return false;
      await sendSmtp(smtp, message);
      return true;
    },

    async graphMailSettings() {
      const stored = await repository.getPublicGraphMail();
      return stored ? { ...stored, hasSecret: true }
        : { enabled: false, tenantId: "", clientId: "", from: "", hasSecret: false };
    },

    async saveGraphMail(writer: SettingsRepository, input: Record<string, unknown>) {
      const validated = readGraphMailSettings(input);
      if (!validated) return false;
      const current = await writer.getGraphMail();
      const { clientSecret, ...fields } = validated;
      const sameApp = current?.tenantId === fields.tenantId && current?.clientId === fields.clientId;
      const encrypted = clientSecret ? encrypt("graph-mail:secret", clientSecret) : sameApp ? current.clientSecret : null;
      if (!encrypted) return false;
      const data = { ...fields, clientSecret: encrypted, version: randomUUID() };
      await writer.saveGraphMail(data);
      return true;
    },

    async verifyGraphMail() {
      return Boolean(await (await getGraphSender(false))?.verify());
    },

    async saveSmtp(writer: SettingsRepository, input: Record<string, unknown>) {
      const validated = readSmtpSettings(input);
      if (!validated) return false;
      const current = await writer.getSmtp();
      const { password, ...fields } = validated;
      const matches = (config: SmtpConfig) => config.host === fields.host && config.port === fields.port && config.username === fields.username;
      const encrypted = password ? encrypt("smtp:password", password)
        : current && matches(current) ? current.password
          : !current && initialSmtp && matches(initialSmtp) ? encrypt("smtp:password", initialSmtp.password) : null;
      if (!encrypted) return false;
      const data = { ...fields, password: encrypted };
      await writer.saveSmtp(data);
      return true;
    },

    sendCode: (message: LoginMessage) => sendEmail({ email: message.email, requestId: message.requestId, ...loginEmailContent(message) }),

    sendMemberInvitation: (email: string, issuer: URL | string) => sendEmail({
      email, requestId: randomUUID(), ...memberInvitationEmailContent(issuer),
    }),

    sendUserInvitation: (email: string, url: string, organization?: string) => sendEmail({
      email, requestId: randomUUID(), subject: "Felix IdP ユーザー招待",
      text: `${organization ? `「${organization}」への招待です。` : "接続アプリへの招待です。"}7日以内に次のリンクを開き、招待を承諾してください。

${url}`,
    }),

    async verifySmtp() {
      const config = await smtpConfig();
      if (!config) return false;
      return verifySmtp(config);
    },

    async loginLinks(id: unknown) {
      if (typeof id !== "string") return null;
      const client = await repository.getClient(id);
      if (!client?.redirectUris.length) return null;
      const { signUpUrl, initiateLoginUrl, passwordResetUrl } = client;
      return { signUpUrl, initiateLoginUrl, passwordResetUrl,
        defaultRedirect: client.redirectUris[0], defaultSignOut: client.signOutRedirectUris[0] };
    },

    async findClient(id: string): Promise<AdapterPayload | undefined> {
      const client = await repository.getClient(id);
      if (!client?.redirectUris.length) return undefined;
      const grants: AdapterPayload["grant_types"] = client.environmentReadAccess ? ["authorization_code", "client_credentials"] : ["authorization_code"];
      return { client_id: client.id, client_name: client.name, redirect_uris: client.redirectUris,
        post_logout_redirect_uris: client.signOutRedirectUris,
        aiquis_policy: { maxSessionSeconds: client.maxSessionSeconds, idleTimeoutSeconds: client.idleTimeoutSeconds,
          accessTokenSeconds: client.accessTokenSeconds, allowedOrigins: client.allowedOrigins },
        client_secret: decrypt(`client:${id}`, client.secret),
        token_endpoint_auth_method: "client_secret_basic", grant_types: grants, response_types: ["code"] };
    },

    async clientCredentialPreviews() {
      const clients = await repository.listClientCredentials();
      return clients.map(({ id, name, secret }) => ({ id, name, preview: secretPreview(decrypt(`client:${id}`, secret)) }));
    },

    async clientCredentials(reader: SettingsRepository, id: string) {
      const client = await reader.getClient(id);
      return client && { clientId: client.id, secret: decrypt(`client:${id}`, client.secret) };
    },

    async environmentReadAllowed(id: string) {
      return (await repository.getClient(id))?.environmentReadAccess === true;
    },

    async newClient(writer: SettingsRepository, { id, name, redirectUris }: { id: string; name: string; redirectUris: string[] }) {
      const secret = randomBytes(32).toString("base64url");
      await writer.createClient({ id, name, redirectUris, draft: !redirectUris.length, secret: encrypt(`client:${id}`, secret) });
      return secret;
    },

    async previousSecret(id: string) {
      const client = await repository.getClient(id);
      return client?.previousSecret && client.previousUntil && client.previousUntil > new Date()
        ? decrypt(`client:${id}`, client.previousSecret) : null;
    },

    async rotateSecret(writer: SettingsRepository, id: string, overlap: boolean) {
      const secret = randomBytes(32).toString("base64url");
      const count = await writer.updateSecret(id, encrypt(`client:${id}`, secret), overlap);
      if (count === -1) return false;
      return count ? secret : null;
    },

    async samlMethod(id: string, reader = repository) {
      const method = await reader.getMethod(id);
      return { method, certificate: method?.clientSecret ? decrypt('method:' + id, method.clientSecret) : null };
    },

    async saveMethod(writer: SettingsRepository, id: string, input: MethodInput) {
      const current = await writer.getMethod(id);
      const sameApplication = current?.clientId === input.clientId && current?.tenantId === input.tenantId;
      const clientSecret = input.clientSecret
        ? encrypt(`method:${id}`, input.clientSecret)
        : current && sameApplication && id !== dashboardSamlMethod ? current.clientSecret : null;
      if (externalProvider(id) && input.enabled && (!input.clientId || !clientSecret)) return false;
      const data = { enabled: input.enabled, clientId: input.clientId, tenantId: input.tenantId,
        clientSecret, version: randomUUID() };
      await writer.saveMethod(id, data);
      return true;
    },

    async methodSecretPreview(id: string) {
      const method = await repository.getMethod(id);
      if (!method?.clientSecret) return null;
      return secretPreview(decrypt(`method:${id}`, method.clientSecret));
    },

    async enabled(id: string) {
      const method = await repository.getMethodStatus(id);
      return method?.enabled ?? id === "email";
    },

    async upstream(id: string, expectedVersion?: string | null) {
      const method = await repository.getMethod(id);
      if (!method?.enabled || !method.clientId || !method.clientSecret
          || (expectedVersion !== undefined && method.version !== expectedVersion)) return null;
      const provider = externalProvider(id);
      if (!provider) return null;
      const { clientId, clientSecret } = method;
      let cached = discovery.get(id);
      if (cached?.version !== method.version) {
        cached = {
          version: method.version,
          client: Promise.resolve().then(() => discoverUpstream(provider, {
            clientId, clientSecret: decrypt(`method:${id}`, clientSecret),
            tenantId: method.tenantId,
          })),
        };
        discovery.set(id, cached);
      }
      try {
        return { client: await cached.client, version: method.version, tenantId: method.tenantId };
      } catch (error) {
        if (discovery.get(id) === cached) discovery.delete(id);
        throw error;
      }
    },
  };
}
