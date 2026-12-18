import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { SyncError, type directorySync } from "../../application/directory-sync.ts";
import { isRecord } from "../../domain/input.ts";

export function directoryApi(sync: ReturnType<typeof directorySync>, originOrg?: string) {
  const api = new Hono();
  api.onError((e,c) => {
    const status = e instanceof SyncError ? e.status : "code" in e && e.code === "P2002" ? 409 : null;
    if (!status) throw e;
    return c.json({schemas:["urn:ietf:params:scim:api:messages:2.0:Error"],status:String(status),
      detail:status === 400 ? "Check attributes and externalId (Entra objectId)" : "Directory request rejected"},status);
  });
  api.use("*",bodyLimit({maxSize:1048576}));
  api.on(["GET","POST","PUT","PATCH","DELETE"],originOrg ? "/:resource/:id?" : "/:org/:resource/:id?",async c => {
    c.header("Cache-Control","no-store");
    c.header("Content-Type","application/scim+json");
    const token = /^Bearer ([a-z0-9_-]{32,256})$/i.exec(c.req.header("Authorization") ?? "")?.[1];
    if (!token) throw new SyncError(401);
    const body: unknown = ["GET","DELETE"].includes(c.req.method) ? {} : await c.req.json().catch(()=>null);
    if (!isRecord(body)) throw new SyncError();
    const result = await sync(originOrg ?? c.req.param("org")!,token,c.req.param("resource"),c.req.param("id"),c.req.method,c.req.query(),body);
    return c.req.method === "DELETE" ? c.body(null,204) : c.json(result,c.req.method === "POST" ? 201 : 200);
  });
  return api;
}
