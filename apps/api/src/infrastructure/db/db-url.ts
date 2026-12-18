export const idpSchema = "aiquis_idp";

export function idpDatabaseUrl(connectionString: string | undefined) {
  if (!connectionString) return undefined;
  const url = new URL(connectionString);
  const schemas = url.searchParams.getAll("schema");
  if (schemas.some((schema) => schema !== idpSchema)) {
    throw new Error(`IdP database schema must be ${idpSchema}`);
  }
  url.searchParams.set("schema", idpSchema);
  return url.href;
}
