import { normalizeEmail } from "../src/domain/identity.ts";
import { runProvisioning } from "./provisioning.ts";

const args = process.argv.slice(2);
const memberCommand = args[0] === "--member";
if (memberCommand) args.shift();
const [value, ...flags] = args;
const email = normalizeEmail(value);
const createMember = memberCommand || flags[0] === "--admin";
if (!email || (memberCommand && flags.length) || flags.length > 1 || flags.some(flag => flag !== "--admin")) {
  console.error(memberCommand ? "Usage: npm run member:create -- email@example.com"
    : "Usage: npm run user:create -- email@example.com [--admin]");
  process.exit(2);
}

await runProvisioning(service => service.createAccount(email, createMember),
  `${createMember ? "Dashboard member" : "Account"} created for ${email}.`, "Could not create account");
