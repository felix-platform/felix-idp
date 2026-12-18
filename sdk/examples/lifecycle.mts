import { FelixIdp } from "@felix/idp";

type Session = {
  accessToken: string;
  subject: string;
  destroy(): Promise<void> | void;
};

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

export function createIdp(redirectUri: string | URL) {
  return new FelixIdp({
    issuer: required("IDP_ISSUER"),
    clientId: required("CLIENT_ID"),
    clientSecret: required("CLIENT_SECRET"),
    redirectUri,
  });
}

// Call on every protected request. Return 503 on an IdP outage.
export async function authorize(idp: FelixIdp, session: Session | null | undefined) {
  if (!session) return false;
  if (await idp.isSessionActive(session.accessToken, session.subject)) return true;
  await session.destroy();
  return false;
}

// Bind this to an authenticated, CSRF-protected POST.
export async function signOut(idp: FelixIdp, session: Session) {
  try {
    await idp.logoutEverywhere(session.accessToken);
  } finally {
    await session.destroy();
  }
}
