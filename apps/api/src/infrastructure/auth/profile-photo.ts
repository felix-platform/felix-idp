import { isRecord } from "../../domain/input.ts";
import type { IDToken } from "openid-client";
import sharp from "sharp";

const maxBytes = 1024 * 1024;
const graphPhoto = "https://graph.microsoft.com/v1.0/me/photos/96x96/$value";
const googleUserInfo = "https://openidconnect.googleapis.com/v1/userinfo";

async function googlePhoto({ picture, sub }: IDToken, accessToken: string, signal: AbortSignal) {
  if (!picture && accessToken) {
    const response = await fetch(googleUserInfo, {
      headers: { Authorization: `Bearer ${accessToken}` }, redirect: "error", signal,
    });
    if (!response.ok) return null;
    const profile: unknown = await response.json();
    if (!isRecord(profile) || profile.sub !== sub || typeof profile.picture !== "string") return null;
    picture = profile.picture;
  }
  if (typeof picture !== "string" || picture.length > 2048) return null;
  const url = new URL(picture);
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !/^lh\d+\.googleusercontent\.com$/.test(url.hostname)) return null;
  return url;
}

async function readImage(response: Response) {
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (!response.ok || !response.body || !type || !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(type)
      || Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > maxBytes) return null;
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks, length);
  // Never send SVG or arbitrary document formats to the image decoder.
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
      && bytes.toString("latin1", 0, 8) !== "\x89PNG\r\n\x1a\n"
      && !["GIF87a", "GIF89a"].includes(bytes.toString("latin1", 0, 6))
      && !(bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP")) return null;
  return sharp(bytes, { limitInputPixels: 4096 * 4096 })
    .autoOrient().resize(96, 96, { fit: "cover" }).webp({ quality: 80 }).toBuffer();
}

export async function profilePhoto(provider: string, claims: IDToken | undefined, accessToken: string) {
  const microsoft = provider === "microsoft";
  const signal = AbortSignal.timeout(2000);
  const url = microsoft ? graphPhoto : provider === "google" && claims && await googlePhoto(claims, accessToken, signal);
  if (!url || (microsoft && !accessToken)) return null;
  const response = await fetch(url, {
    headers: microsoft ? { Authorization: `Bearer ${accessToken}` } : {},
    redirect: "error", signal,
  });
  return readImage(response);
}
