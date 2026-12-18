// Keep a batch within the dashboard request limit and the admin transaction.
export const maxMembershipBatch = 20;

export const rolePattern = /^[a-z][a-z0-9_-]{0,63}$/;
export const permissionPattern = /^[a-z][a-z0-9_.:-]{0,63}$/;
export const builtInRole = (slug: string) => slug === "member" || slug === "admin";

export function parseMembership(input: Record<string, unknown>) {
  const { subject, subjects, role, member, active } = input;
  if (active !== undefined) {
    if (typeof active !== "boolean" || !validSubject(subject) || Object.keys(input).length !== 2) return null;
    return { kind: "status", subject, active } as const;
  }
  if (subjects !== undefined) {
    if (member !== true || role !== undefined || subject !== undefined || !Array.isArray(subjects)
      || !subjects.length || subjects.length > maxMembershipBatch || !subjects.every(validSubject)
      || new Set(subjects).size !== subjects.length) return null;
    return { kind: "add", subjects } as const;
  }
  if (!validSubject(subject)) return null;
  if (member === undefined && typeof role === "string" && rolePattern.test(role)) return { kind: "role", subject, role } as const;
  if (role !== undefined || typeof member !== "boolean") return null;
  return member ? { kind: "add", subjects: [subject] } as const : { kind: "remove", subject } as const;
}

function validSubject(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.length <= 1024;
}
