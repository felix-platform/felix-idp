import type { Database } from "../infrastructure/db/environment.ts";
import { revokeAccountAccess } from "../infrastructure/db/accounts.ts";
import { externalSubject, microsoftTenantPattern, normalizeEmail } from "../domain/identity.ts";
import { isRecord } from "../domain/input.ts";
import { hashToken, reconcile } from "./directory.ts";

export class SyncError extends Error {
  readonly status: 400 | 401 | 404 | 409;
  constructor(status: SyncError["status"] = 400) { super("Directory request rejected"); this.status = status; }
}
function check(value: unknown, status?: ConstructorParameters<typeof SyncError>[0]): asserts value {
  if (!value) throw new SyncError(status);
}
type Fields = Record<string, unknown>;
function patch(body: Fields, members: Set<string>) {
  check(Array.isArray(body.Operations) && body.Operations.length && body.Operations.length <= 100);
  const result: Fields = {};
  for (const op of body.Operations) {
    check(isRecord(op));
    const verb = String(op.op).toLowerCase();
    check(["add","replace","remove"].includes(verb));
    const path = String(op.path ?? "");
    const match = /^members\[value eq "([^"]+)"\]$/i.exec(path);
    if (match && verb === "remove") { members.delete(match[1]); continue; }
    const values = path ? { [path]: op.value } : op.value;
    check(isRecord(values));
    for (const [key, value] of Object.entries(values)) {
      const attr = key.toLowerCase();
      if (attr === "members") {
        if (verb === "replace" || (verb === "remove" && value === undefined)) members.clear();
        if (verb === "remove" && value === undefined) continue;
        check(Array.isArray(value));
        for (const item of value) {
          check(isRecord(item) && typeof item.value === "string");
          if (verb === "remove") members.delete(item.value);
          else members.add(item.value);
        }
      } else {
        check(verb !== "remove" && ["username","displayname","externalid","active"].includes(attr));
        result[attr] = value;
      }
    }
  }
  return result;
}

export function directorySync(db: Database) {
  return async (organizationId: string, token: string, resource: string, id: string | undefined,
    method: string, query: Record<string,string>, body: Fields) => db.$transaction(async tx => {
    const scope = { organizationId };
    const auth = { id: organizationId, directoryHash: hashToken(token) };
    check(token && await tx.customerOrganization.findFirst({ where: auth, select: { id: true } }), 401);
    if (method === "GET" && !id && resource === "ServiceProviderConfig") {
      return { schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
        patch: { supported: true }, filter: { supported: true, maxResults: 200 },
        bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 }, changePassword: { supported: false },
        sort: { supported: false }, etag: { supported: false },
        authenticationSchemes: [{ type: "oauthbearertoken", name: "Bearer", description: "Directory bearer token" }] };
    }
    const group = resource === "Groups";
    check(group || resource === "Users", 404);
    const users = tx.organizationIdentity;
    const groups = tx.organizationGroup;
    const schema = "urn:ietf:params:scim:schemas:core:2.0:" + (group ? "Group" : "User");
    const userView = (u: { id:string; externalId:string; email:string; name:string|null; active:boolean }) =>
      ({ schemas:[schema], id:u.id, externalId:u.externalId, userName:u.email, displayName:u.name ?? u.email, active:u.active,
        emails:[{value:u.email,primary:true}], meta:{resourceType:"User"} });
    const groupView = (g: { id:string; externalId:string|null; displayName:string; members:string[] }) =>
      ({ schemas:[schema], id:g.id, externalId:g.externalId ?? undefined, displayName:g.displayName,
        members:query.excludedAttributes === "members" ? undefined : g.members.map(value => ({value})), meta:{resourceType:"Group"} });
    if (method === "GET" && !id) {
      const match = /^(userName|displayName|externalId|id) eq "([^"]+)"$/i.exec(query.filter ?? "");
      check(!query.filter || match);
      const field = match?.[1].toLowerCase();
      check(field !== (group ? "username" : "displayname"));
      const value = match?.[2];
      const where = { ...scope, ...(field === "externalid" ? {externalId:value} : field === "id" ? {id:value} : {}) };
      const skip = Number(query.startIndex ?? 1)-1, take = Math.min(200, Number(query.count ?? 100));
      check(Number.isSafeInteger(skip) && skip >= 0 && skip < 2147483647 && Number.isInteger(take) && take >= 0);
      const page = {skip,take,orderBy:{id:"asc" as const}};
      const gw = {...where,displayName:field === "displayname" ? value : undefined};
      const uw = {...where,email:field === "username" ? value?.toLowerCase() : undefined};
      const Resources = group ? (await groups.findMany({...page,where:gw})).map(groupView) : (await users.findMany({...page,where:uw})).map(userView);
      return { schemas:["urn:ietf:params:scim:api:messages:2.0:ListResponse"], Resources, startIndex:skip+1, itemsPerPage:Resources.length,
        totalResults:group ? await groups.count({where:gw}) : await users.count({where:uw}) };
    }
    check(method === "POST" ? !id : !!id);
    if (method !== "GET") {
      check((await tx.customerOrganization.updateMany({where:auth,data:{directoryUpdatedAt:new Date()}})).count,401);
      await tx.auditEvent.create({data:{action:group ? "directory.group_sync" : "directory.user_sync",actor:"SCIM",target:organizationId}});
    }
    const where = { ...scope, id };
    const old = group && id ? await groups.findFirst({where}) : null;
    const user = !group && id ? await users.findFirst({where}) : null;
    check(!id || old || user,404);
    if (method === "GET") return old ? groupView(old) : userView(user!);
    const members = new Set(method === "PATCH" ? old?.members : []);
    const fields: Fields = method === "PATCH" ? patch(body,members) : Object.fromEntries(Object.entries(body).map(([k,v])=>[k.toLowerCase(),v]));
    if (old && method === "DELETE") {
      await groups.delete({where:{id:old.id,...scope}});
      await reconcile(tx,organizationId,old.members);
      return null;
    }
    const externalId = fields.externalid ?? old?.externalId ?? user?.externalId;
    check(externalId == null || (typeof externalId === "string" && externalId.length <= 254));
    if (group) {
      const displayName = fields.displayname ?? old?.displayName;
      check(typeof displayName === "string" && displayName.trim() && displayName.length <= 254);
      if (fields.members !== undefined) {
        check(Array.isArray(fields.members));
        for (const m of fields.members) { check(isRecord(m) && typeof m.value === "string"); members.add(m.value); }
      }
      const data = {displayName,externalId,members:[...members]};
      check(await users.count({where:{...scope,id:{in:data.members}}}) === members.size);
      const saved = old ? await groups.update({where:{id:old.id,...scope},data}) : await groups.create({data:{...scope,...data}});
      await reconcile(tx,organizationId,[...members,...old?.members ?? []]);
      return groupView(saved);
    }
    check(typeof externalId === "string" && microsoftTenantPattern.test(externalId));
    const oid = externalId.toLowerCase();
    check(!user || user.externalId === oid);
    const email = normalizeEmail(fields.username ?? user?.email);
    const name = fields.displayname ?? user?.name ?? null;
    const state = method === "DELETE" ? false : fields.active ?? user?.active ?? true;
    check(email && (name === null || typeof name === "string" && name.length <= 254));
    check(typeof state === "boolean" || (typeof state === "string" && /^(true|false)$/i.test(state)));
    const active = String(state).toLowerCase() === "true";
    const subject = user?.subject ?? externalSubject("saml:org", {iss:organizationId,sub:oid},db.$environmentId);
    const data = {email,name,active};
    if (!user) await tx.externalAccount.create({data:{id:subject,provider:"saml",email,name,disabledAt:active ? null : new Date()}});
    else {
      await tx.externalAccount.update({where:{id:subject},data:{email,name,...(!active ? {disabledAt:new Date()} : !user.active ? {disabledAt:null} : {})}});
      if (!active || user.email !== email) await revokeAccountAccess(tx,subject);
    }
    const saved = user ? await users.update({where:{id:user.id,...scope},data})
      : await users.create({data:{...scope,...data,externalId:oid,subject}});
    if (!active) {
      const assigned = await groups.findMany({ where: { ...scope, members: { has: saved.id } } });
      for (const g of assigned) await groups.update({ where: { ...scope, id: g.id },
        data: { members: g.members.filter(member => member !== saved.id) } });
    }
    await reconcile(tx,organizationId,[saved.id]);
    return userView(saved);
  });
}
