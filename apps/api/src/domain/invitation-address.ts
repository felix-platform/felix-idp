import freeEmailDomains from "free-email-domains";
import { domainToASCII } from "node:url";
import { normalizeEmail } from "./identity.ts";

const personalDomains = new Set<string>(freeEmailDomains);
type Recipient = { email: string; organizationId: string | null };

// Accept a single mailbox, never an address list or a display name. Compare
// canonical DNS names, but never fold dots or plus tags in the local part.
export function invitationEmail(value: unknown) {
  const normalized = normalizeEmail(value);
  if (!normalized) return null;
  const [local, host] = normalized.split("@");
  if (local.length > 64 || !/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local)
    || /[^\p{L}\p{N}.\p{M}-]/u.test(host)) return null;
  const domain = domainToASCII(host);
  if (!domain.includes(".") || domain.split(".").some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  return normalizeEmail(local + "@" + domain);
}

export function invitationRule(invite: Recipient) {
  if (!invite.organizationId) return "any";
  const domain = invitationEmail(invite.email)?.split("@")[1];
  return !domain || personalDomains.has(domain) ? "exact" : "domain";
}

export function acceptsRecipient(invite: Recipient, email: string) {
  const invited = invitationEmail(invite.email);
  if (!invited) return false;
  switch (invitationRule(invite)) {
    case "any": return true;
    case "exact": return invited === email;
    case "domain": return invited.split("@")[1] === email.split("@")[1];
  }
}
