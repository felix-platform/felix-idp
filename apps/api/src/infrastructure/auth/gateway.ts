// Explicit issuer binding keeps client IDs scoped to their environment.
export const gatewayScope = "ai.invoke";
export function gatewayFor(issuer: string) {
  const entries = (process.env.AI_GATEWAY_CLIENTS ?? "").split(",").map(s => s.trim()).filter(Boolean);
  const audience = process.env.OAUTH_AUDIENCE?.trim();
  const clients = new Set<string>();
  for (const entry of entries) {
    const separator = entry.lastIndexOf("|");
    if (!audience || separator <= 0 || separator === entry.length - 1) {
      throw new Error("Set OAUTH_AUDIENCE and AI_GATEWAY_CLIENTS=issuer|client_id");
    }
    if (entry.slice(0, separator) === issuer) clients.add(entry.slice(separator + 1));
  }
  return { clients, audience, resource: issuer + "/ai-gateway" };
}
