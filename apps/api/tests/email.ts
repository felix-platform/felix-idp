import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import { test } from "node:test";
import * as oidc from "openid-client";
import { createEmailCodes, createIdpServer, createSettings } from "../src/runtime.ts";
import { createDatabase } from "../src/infrastructure/db/database.ts";
import { generateIssuerKeys } from "../src/infrastructure/auth/environment-keys.ts";
import { hashPassword } from "../src/infrastructure/auth/password-hash.ts";
import { discoverUpstream } from "../src/infrastructure/auth/discover.ts";

async function localIssuer() {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address() as AddressInfo;
  socket.close();
  await once(socket, "close");
  return new URL("http://127.0.0.1:" + port);
}

test("only verified mailbox ownership grants the email_verified claim", async t => {
  const url = process.env.FELIX_TEST_DATABASE_URL;
  assert(url, "Set FELIX_TEST_DATABASE_URL to a disposable database");
  const db = createDatabase(url);
  const issuer = await localIssuer();
  const email = randomUUID() + "@example.org";
  const password = randomBytes(24).toString("hex");
  const client = { id: "email-" + randomUUID(), secret: randomBytes(32).toString("hex"),
    redirectUri: "http://127.0.0.1:5173/callback" };
  const encryptionKey = randomBytes(32).toString("hex");
  const settings = createSettings({ db, encryptionKey, discoverUpstream });
  let code: string | undefined;
  const emailCodes = createEmailCodes({ db, key: encryptionKey,
    sendCode: async message => { assert.equal(message.email, email); code = message.code; } });
  const server = createIdpServer({
    issuer, db, keys: await generateIssuerKeys(), settings, emailCodes, azureIngress: false,
  });
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await db.$disconnect();
  });
  await db.loginMethod.createMany({ data: [{ id: "password", enabled: true }], skipDuplicates: true });
  await settings.seed({ client });
  const account = await db.passwordAccount.create({ data: { email, passwordHash: await hashPassword(password) } });
  server.listen(Number(issuer.port), issuer.hostname);
  await once(server, "listening");
  const provider = new oidc.Configuration({
    issuer: issuer.origin, authorization_endpoint: issuer.href + "auth",
    token_endpoint: issuer.href + "token", jwks_uri: issuer.href + "jwks",
  }, client.id, { id_token_signed_response_alg: "RS256" }, oidc.ClientSecretBasic(client.secret));
  oidc.allowInsecureRequests(provider);
  oidc.enableNonRepudiationChecks(provider);

  async function signIn(method: "password" | "email", scope = "openid email") {
    const state = oidc.randomState(), nonce = oidc.randomNonce(), verifier = oidc.randomPKCECodeVerifier();
    let url = oidc.buildAuthorizationUrl(provider, {
      redirect_uri: client.redirectUri, response_type: "code", scope, state, nonce,
      code_challenge_method: "S256", code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    });
    const cookies = new Map<string, string>();
    const request = async (target: URL, body?: object) => {
      assert.equal(target.origin, issuer.origin);
      const response = await fetch(target, {
        redirect: "manual", method: body ? "POST" : "GET", body: JSON.stringify(body),
        headers: { origin: issuer.origin, "content-type": "application/json",
          cookie: [...cookies.values()].join("; ") },
      });
      for (const value of response.headers.getSetCookie()) {
        const pair = value.split(";")[0];
        cookies.set(pair.split("=")[0], pair);
      }
      return response;
    };
    for (let redirects = 0; redirects < 12; redirects++) {
      if (url.origin + url.pathname === client.redirectUri) {
        const tokens = await oidc.authorizationCodeGrant(provider, url, {
          expectedState: state, expectedNonce: nonce, pkceCodeVerifier: verifier, idTokenExpected: true,
        });
        return tokens.claims()!;
      }
      const response = await request(url);
      const location = response.headers.get("location");
      if (location) {
        url = new URL(location, issuer);
        continue;
      }
      assert.equal(url.pathname, "/sign-in");
      const submit = (path: string, data: object) => request(new URL("/sign-in/" + path, issuer), data);
      if (method === "email") {
        assert.equal((await submit("email/start", { email })).status, 200);
        assert.ok(code);
        const wrong = code === "000000" ? "000001" : "000000";
        assert.equal((await submit("email/verify", { email, code: wrong })).status, 401);
        assert.equal((await db.passwordAccount.findFirstOrThrow({ where: { id: account.id } })).emailVerified, false);
      }
      const result = method === "email" ? await submit("email/verify", { email, code })
        : await submit("password", { email, password });
      assert.equal(result.status, 200);
      const data = await result.json() as { redirect: string };
      url = new URL(data.redirect, issuer);
    }
    throw Error("Too many OIDC redirects");
  }

  assert.equal((await signIn("password")).email_verified, false);
  const verified = await signIn("email");
  assert.equal(verified.email, email);
  assert.equal(verified.email_verified, true);
  assert.equal(verified.sub, "password:" + account.id);
  assert.equal((await signIn("password")).email_verified, true);
  const minimal = await signIn("password", "openid");
  assert.equal(minimal.email, undefined);
  assert.equal(minimal.email_verified, undefined);
});
