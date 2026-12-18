import type { PrismaClient, Prisma } from "@prisma/client";

// Dashboard identities and the project catalogue are team-wide. All other
// models, including those used in transactions, belong to one environment.
const shared = new Set<Prisma.ModelName>([
  "DashboardMember", "DashboardSession", "DashboardEmailCode",
  "ConsoleOrganization", "ConsoleProject", "ConsoleEnvironment", "ManagedEnvironment",
]);

export type Database = ReturnType<typeof environmentDatabase>;
export type Transaction = Omit<Database, "$connect" | "$disconnect" | "$extends" | "$transaction" | "$on">;

export function environmentDatabase(pool: PrismaClient, environmentId: string) {
  if (!environmentId) throw new Error("An environment is required");
  const insert = <T extends object>(data: T) => ({ ...data, environmentId });
  const scoped = <T extends { where?: object }>(args: T) => ({
    ...args, where: { ...args.where, environmentId },
  });
  return pool.$extends({
    name: "environment",
    client: { $environmentId: environmentId },
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          if (shared.has(model)) return query(args);
          if (operation === "create") return query({ ...args, data: insert(args.data) });
          if (operation === "createMany" || operation === "createManyAndReturn") {
            return query({ ...args, data: Array.isArray(args.data) ? args.data.map(insert) : insert(args.data) });
          }
          const update = operation === "upsert" ? args.update : "data" in args ? args.data : undefined;
          if (update && (("environmentId" in update && update.environmentId !== undefined) ||
            ("environment" in update && update.environment !== undefined))) {
            throw new Error("Cannot change an object's environment");
          }
          // Keep the outer guard even for Prisma's composite unique selectors.
          if (operation === "upsert") return query(scoped({ ...args, create: insert(args.create) }));
          return query(scoped(args));
        },
      },
    },
  });
}
