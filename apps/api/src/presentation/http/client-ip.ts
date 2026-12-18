import type { IncomingMessage } from "node:http";
import { parseAddress } from "../../domain/ip-allowlist.ts";

export function clientIp(request: IncomingMessage, azureIngress: boolean) {
  // Container Apps appends the peer address. Earlier entries can be supplied by the client.
  const forwarded = request.headers["x-forwarded-for"];
  const address = azureIngress
    ? (Array.isArray(forwarded) ? forwarded.at(-1) : forwarded)?.split(",").at(-1)?.trim()
    : request.socket.remoteAddress;
  return parseAddress(address);
}
