import { createInvitationSignIn } from "./application/invitation-sign-in.ts";
import { gatewayFor } from "./infrastructure/auth/gateway.ts";
import { issuerId } from "./domain/issuer.ts";
import { directorySync } from "./application/directory-sync.ts";
import type { readConfig } from "./infrastructure/config.ts";
import type { IssuerKeys } from "./infrastructure/auth/environment-keys.ts";
import type { createDatabase } from "./infrastructure/db/database.ts";
import type { Database } from "./infrastructure/db/environment.ts";
import type { Settings } from "./application/settings.ts";
import type { EmailOptions } from "./application/email-code.ts";
import type { SmtpConfig } from "./domain/mail.ts";
import { createManagedProjects } from "./application/managed-projects.ts";
import { rootEnvironment, environmentIssuer } from "./domain/issuer.ts";
import { environmentKeys } from "./infrastructure/auth/environment-keys.ts";
import { discoverUpstream as discover } from "./infrastructure/auth/discover.ts";
import { initializeProjects, managedProjectRepository } from "./infrastructure/db/projects.ts";
import { validNewPassword } from "./domain/password.ts";
import { appSecurity } from "./infrastructure/db/app-security.ts";
import { dashboardSecurity } from "./infrastructure/db/dashboard-security.ts";
import { createAdminService } from "./application/admin.ts";
import { createEmailCodes as createEmailCodeService } from "./application/email-code.ts";
import { createExternalLogin } from "./application/external-login.ts";
import { createPasswordService } from "./application/password.ts";
import { createSamlLogin } from "./application/saml-login.ts";
import { createSettingsService } from "./application/settings.ts";
import { createSignIn, limitPasswordChecks } from "./application/sign-in.ts";
import { dashboardExternalMethods } from "./domain/login-methods.ts";
import { createConfigCipher } from "./infrastructure/auth/encryption.ts";
import { createOidcUpstream } from "./infrastructure/auth/oidc-upstream.ts";
import { hashPassword, matchesPassword } from "./infrastructure/auth/password-hash.ts";
import { createSamlProtocol } from "./infrastructure/auth/saml.ts";
import { createAdminRepository } from "./infrastructure/db/admin.ts";
import { checkDatabaseHealth } from "./infrastructure/db/database.ts";
import { createEmailCodeRepository } from "./infrastructure/db/email-code.ts";
import { oidcAdapter } from "./infrastructure/db/oidc-store.ts";
import { createPasswordRepository } from "./infrastructure/db/password.ts";
import { createProvisioningRepository } from "./infrastructure/db/provisioning.ts";
import { createSamlRepository } from "./infrastructure/db/saml.ts";
import { createSettingsRepository } from "./infrastructure/db/settings.ts";
import { createSignInRepository } from "./infrastructure/db/sign-in.ts";
import { createGraphMailSender } from "./infrastructure/mail/graph.ts";
import { sendCloudflareEmail } from "./infrastructure/mail/cloudflare.ts";
import { createSmtpTransport, sendSmtpEmail } from "./infrastructure/mail/smtp.ts";
import { createIdpServer as createHttpServer } from "./presentation/http/server.ts";

type Config = ReturnType<typeof readConfig>;
type SettingsOptions = {
  db: Database; encryptionKey: string; discoverUpstream: typeof discover; initialSmtp?: SmtpConfig | null;
  createTransport?: Parameters<typeof createSmtpTransport>[1]; graphRequest?: typeof fetch; cloudflareRequest?: typeof fetch;
};
type Services = {
  db: Database; issuer: URL; keys: IssuerKeys; settings: Settings; emailCodes: ReturnType<typeof createEmailCodes>;
  originOrg?: string; azureIngress: boolean; assets?: string;
} & Partial<Pick<Config, "consoleEnvironment" | "adminEnvironments" | "saml" | "scimToken">>;
type ServerOptions = Services & {
  db: ReturnType<typeof createDatabase>; projects?: Awaited<ReturnType<typeof prepareProjects>>;
};
export type Bindings = ReturnType<typeof bindings>;

export function bootstrapAdmin(db: Database, { email, password }: NonNullable<Config["admin"]>) {
  return createProvisioningRepository(db).bootstrapMember(email, () => {
    if (!validNewPassword(password, email)) throw new Error("Choose a stronger ADMIN_PASSWORD");
    return hashPassword(password);
  });
}

export function createSettings({ db, encryptionKey, discoverUpstream, initialSmtp, createTransport, graphRequest, cloudflareRequest }: SettingsOptions) {
  return createSettingsService({
    repository: createSettingsRepository(db), cipher: createConfigCipher(encryptionKey), discoverUpstream, initialSmtp,
    graphSenderFor: config => createGraphMailSender(config, graphRequest),
    sendSmtp: (config, message) => sendSmtpEmail(config, message, createTransport),
    sendCloudflare: (config, message) => sendCloudflareEmail(config, message, cloudflareRequest),
    verifySmtp: config => createSmtpTransport(config, createTransport).verify(),
  });
}

export function createEmailCodes({ db, ...options }: { db: Database } & EmailOptions) {
  return {
    app: createEmailCodeService({ repository: createEmailCodeRepository(db), ...options }),
    dashboard: createEmailCodeService({ repository: createEmailCodeRepository(db, { dashboard: true }), ...options }),
  };
}

export async function prepareProjects({ db, settings, issuer, consoleEnvironment }:
  Pick<Services, "db" | "settings" | "issuer"> & Pick<Config, "consoleEnvironment">) {
  const keys = environmentKeys(settings.factorCipher);
  const organizationId = await initializeProjects(db, consoleEnvironment, keys);
  const repository = managedProjectRepository(db, organizationId);
  const { clientId } = await repository.defaultEnvironment();
  const defaultIssuer = environmentIssuer(issuer.origin, clientId);
  return {
    originOrg: (await db.customerOrganization.findFirst({ where: { originConnection: true }, select: { id: true } }))?.id,
    defaultIssuer,
    controller: createManagedProjects({ repository, keys, origin: issuer.origin, defaultIssuer }),
    async credentials(clientId: string) {
      const record = await repository.material(clientId);
      if (!record?.keyMaterial) return null;
      return { id: record.id, ...keys.read(record.id, record.keyMaterial) };
    },
  };
}

export function createIdpServer(config: ServerOptions) {
  // Keep a single budget for expensive password checks across all issuers.
  const checkPassword = limitPasswordChecks((email, password, service, bootstrapOnly) => service.verify(email, password, bootstrapOnly));
  const { projects } = config;
  if (!projects) return createHttpServer(bindings(config, checkPassword));
  const root = bindings({ ...config, originOrg: projects.originOrg, issuer: new URL(projects.defaultIssuer) }, checkPassword);
  return createHttpServer({
    ...root, projects: projects.controller,
    async loadEnvironment(clientId: string) {
      const material = await projects.credentials(clientId);
      if (!material) return null;
      const issuer = new URL(environmentIssuer(config.issuer.origin, clientId));
      const db = config.db.$forEnvironment(material.id);
      const settings = createSettings({ db, encryptionKey: material.encryptionKey, discoverUpstream: discover });
      const emailCodes = createEmailCodes({
        db, key: material.encryptionKey, sendCode: settings.sendCode, available: settings.emailAvailable,
      });
      // No inherited upstream credentials, enterprise configuration or mail transport.
      return bindings({
        issuer, keys: material.keys, db, settings, emailCodes, azureIngress: config.azureIngress, assets: config.assets,
      }, checkPassword);
    },
  });
}

function bindings({ originOrg, db, issuer, keys, settings, emailCodes, consoleEnvironment, adminEnvironments, saml, scimToken, azureIngress, assets }: Services,
  checkPassword: ReturnType<typeof limitPasswordChecks>) {
  const accounts = createSignInRepository(db);
  const passwordService = (repository: ReturnType<typeof createPasswordRepository>) => createPasswordService({ repository, hashPassword, matchesPassword });
  const appPassword = passwordService(createPasswordRepository(db));
  const dashboardPassword = passwordService(createPasswordRepository(db, { dashboard: true }));
  const repository = createAdminRepository(db);
  // Preserve the redirect URIs already registered with Google and Microsoft.
  const gateway = gatewayFor(issuerId(issuer));
  const externalIssuer = db.$environmentId === rootEnvironment ? new URL(issuer.origin) : issuer;
  const adminService = createAdminService({
    sharedSaml: saml, settings, emailCodes: emailCodes.dashboard, issuer, externalIssuer, consoleEnvironment, repository,
    checkPassword: (email, password, bootstrapOnly) => checkPassword(email, password, dashboardPassword, bootstrapOnly), resetPassword: dashboardPassword.reset,
  });
  const security = appSecurity(db, issuer, settings.factorCipher);
  const appCredentials = {
    settings, emailCodes: emailCodes.app,
    checkPassword: (email: unknown, password: unknown) => checkPassword(email, password, appPassword),
  };
  const signIn = createSignIn({
    subjectNamespace: db.$environmentId === rootEnvironment ? undefined : db.$environmentId,
    ...appCredentials, repository: accounts,
    hasDirectory: async (subject?: string) => !!await db.customerOrganization.findFirst({
      where: { signingCertificate: { not: null }, ...(subject && { identities: { some: { subject, active: true } },
        externalMembers: { some: { accountId: subject, inactiveAt: null } } }) }, select: { id: true },
    }),
    resetPassword: appPassword.reset,
  });
  const samlStore = createSamlRepository(db);
  const samlLogin = createSamlLogin({ originOrg, issuer, repository: samlStore,
    adminProtocol: config => createSamlProtocol({ config, issuer, repository: samlStore }) });
  const external = { settings, repository: accounts, protocol: createOidcUpstream(externalIssuer) };
  return {
    appSecurity: security,
    invitationSignIn: createInvitationSignIn({ ...appCredentials, repository, security, hashPassword }),
    previousSecret: settings.previousSecret,
    loginLinks: settings.loginLinks,
    security: dashboardSecurity(db, issuer, settings.factorCipher, emailCodes.dashboard),
    originOrg, issuer, keys, saml, scimToken, azureIngress, assets, adminService, adminEnvironments, signIn, samlLogin,
    sync: directorySync(db),
    logoutEverywhere: (subject: string) => repository.transaction(async tx => {
      await tx.lockAccounts();
      await tx.invalidateActiveAccount(subject);
      await tx.revokeAccess(subject);
      await tx.audit("account.sessions_revoked", subject, subject);
    }),
    adapter: oidcAdapter(db, async id => {
      const client = await settings.findClient(id);
      if (client && gateway.clients.has(id)) client.grant_types = ["authorization_code", "client_credentials"];
      return client;
    }),
    externalLogin: createExternalLogin(external),
    dashboardExternalLogin: createExternalLogin({ ...external, methodFor: name => dashboardExternalMethods[name] }),
    checkHealth: () => checkDatabaseHealth(db),
  };
}
