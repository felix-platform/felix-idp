import type { createSamlRepository } from "../db/saml.ts";
import type { SamlIdentity } from "../../domain/identity.ts";
import { X509Certificate } from "node:crypto";
import { SAML, ValidateInResponseTo } from "@node-saml/node-saml";
import { entraSamlSubject, externalSubject, microsoftTenantPattern, normalizeEmail } from "../../domain/identity.ts";
import { samlLifetimeMs as lifetime } from "../../application/saml-login.ts";

const persistentNameId = "urn:oasis:names:tc:SAML:2.0:nameid-format:persistent";
const callback = "/sign-in/saml/callback";
const entraClaims = "http://schemas.microsoft.com/identity/claims/";

export function readSamlConfig(env: NodeJS.ProcessEnv, issuer: URL) {
  const { IDP_SAML_SSO_URL: sso, IDP_SAML_ENTITY_ID: entityId, IDP_SAML_CERTIFICATE: cert } = env;
  const entraTenant = env.IDP_SAML_ENTRA_TENANT_ID?.toLowerCase();
  if (!sso && !entityId && !cert && !entraTenant) return null;
  if (!sso || !entityId?.trim() || entityId.length > 320 || !cert) throw new Error("Configure the SAML SSO URL, entity ID and certificate");
  if (entraTenant !== undefined && (!microsoftTenantPattern.test(entraTenant)
      || entityId !== `https://sts.windows.net/${entraTenant}/`
      || sso !== `https://login.microsoftonline.com/${entraTenant}/saml2`)) {
    throw new Error("The Entra SAML issuer and SSO URL must match IDP_SAML_ENTRA_TENANT_ID");
  }
  const url = new URL(sso);
  if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new Error("SAML SSO URL must use HTTPS");
  const idpCert = new X509Certificate(cert.replaceAll("\\n", "\n")).toString();
  return { idpCert, idpIssuer: entityId, entraTenant, entryPoint: url.href, issuer: issuer.origin,
    audience: issuer.origin, callbackUrl: new URL(callback, issuer).href };
}

export function createSamlProtocol({ config, repository, issuer }: {
  config: NonNullable<ReturnType<typeof readSamlConfig>>;
  repository: ReturnType<typeof createSamlRepository>;
  issuer: URL;
}) {
  const { entraTenant, ...options } = config;
  const client = (flow: string) => new SAML({
    ...options, validateInResponseTo: ValidateInResponseTo.always, wantAssertionsSigned: true, wantAuthnResponseSigned: true,
    requestIdExpirationPeriodMs: lifetime, maxAssertionAgeMs: lifetime, acceptedClockSkewMs: 15000,
    rejectReplayedAssertions: true, cacheProvider: repository.createCache(flow, config.idpIssuer),
    signatureAlgorithm: "sha256", digestAlgorithm: "sha256", identifierFormat: persistentNameId,
    disableRequestedAuthnContext: true,
  });

  return {
    metadata: () => client("metadata").generateServiceProviderMetadata(null, null),
    authorizationUrl: (relay: string) => client(relay).getAuthorizeUrlAsync(relay, issuer.host, {}),
    async verify(relay: string, response: string): Promise<{ identity: SamlIdentity; microsoftIdentity?: string } | null> {
      const validation = await client(relay).validatePostResponseAsync({ SAMLResponse: response }).catch(() => null);
      const profile = validation?.profile;
      if (!profile || profile.issuer !== config.idpIssuer || profile.nameIDFormat !== persistentNameId
          || typeof profile.nameID !== "string" || !profile.nameID || profile.nameID.length > 1024) return null;
      const nameId = externalSubject("saml", { iss: config.idpIssuer, sub: profile.nameID });
      const identity: SamlIdentity = {
        id: nameId, provider: "saml",
        email: normalizeEmail(profile.mail ?? profile.email),
        name: typeof profile.displayName === "string" ? profile.displayName.slice(0, 254) : null,
      };
      if (!entraTenant) return { identity };
      const attributes = profile.attributes;
      if (!attributes || typeof attributes !== "object") return null;
      const tenant: unknown = Reflect.get(attributes, entraClaims + "tenantid");
      const objectId: unknown = Reflect.get(attributes, entraClaims + "objectidentifier");
      if (typeof tenant !== "string" || tenant.toLowerCase() !== entraTenant) return null;
      const id = entraSamlSubject(tenant, objectId);
      return id && typeof objectId === "string" ? {
        identity: { ...identity, id, legacyId: nameId },
        microsoftIdentity: entraTenant + ":" + objectId.toLowerCase(),
      } : null;
    },
  };
}
