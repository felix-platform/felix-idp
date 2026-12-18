export class AdminError extends Error {}

export function fail(code: string): never {
  throw new AdminError(code);
}
