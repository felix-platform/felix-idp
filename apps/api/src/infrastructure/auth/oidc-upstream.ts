import { issuerId } from "../../domain/issuer.ts";
import * as oidc from "openid-client";
import { profilePhoto } from "./profile-photo.ts";

export function createOidcUpstream(issuer: URL) {
  return {
    async authorize(name: string, client: oidc.Configuration, statePrefix: string) {
      const state = statePrefix + oidc.randomState();
      const nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      const destination = oidc.buildAuthorizationUrl(client, {
        redirect_uri: issuerId(issuer) + `/sign-in/${name}/callback`,
        response_type: "code",
        scope: name === "microsoft" ? "openid profile email User.Read" : "openid profile email",
        state,
        nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
      });
      return { location: destination.href, state, nonce, verifier };
    },
    async verify(client: oidc.Configuration, callback: URL, state: string,
      attempt: { nonce: string; verifier: string; provider: string }) {
      const tokens = await oidc.authorizationCodeGrant(client, callback, {
        expectedState: state,
        expectedNonce: attempt.nonce,
        pkceCodeVerifier: attempt.verifier,
      });
      const claims = tokens.claims();
      return { claims, loadAvatar: () => profilePhoto(attempt.provider, claims, tokens.access_token) };
    },
  };
}
