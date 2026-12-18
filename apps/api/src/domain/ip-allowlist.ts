import { isStringArray } from "./input.ts";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

export function parseAddress(value: unknown) {
  if (typeof value !== "string" || value.includes("%") || !isIP(value)) return null;
  return ipaddr.process(value);
}

export type Address = ipaddr.IPv4 | ipaddr.IPv6;

function network(value: string): [Address, number] | null {
  const [host, prefix, ...extra] = value.split("/");
  const address = parseAddress(host);
  if (!address || extra.length || (prefix !== undefined && !/^(0|[1-9]\d{0,2})$/.test(prefix))) return null;
  // Do not reinterpret the prefix length of a mapped IPv6 network as IPv4.
  if (prefix !== undefined && host.includes(":") && address.kind() === "ipv4") return null;
  const width = address.kind() === "ipv4" ? 32 : 128;
  const bits = Number(prefix ?? width);
  return bits <= width ? [address, bits] : null;
}

export function validNetworks(entries: unknown): entries is string[] {
  return isStringArray(entries) && entries.length <= 50 &&
    entries.every(value => network(value));
}

export function permits(entries: readonly string[], address: Address | null) {
  if (!entries.length) return true;
  if (!address) return false;
  return entries.some(entry => {
    const range = network(entry);
    if (!range) return false;
    const [base, bits] = range;
    return address instanceof ipaddr.IPv4
      ? base instanceof ipaddr.IPv4 && address.match(base, bits)
      : base instanceof ipaddr.IPv6 && address.match(base, bits);
  });
}
