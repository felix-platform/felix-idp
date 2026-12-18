import { generateIssuerKeys } from "../src/infrastructure/auth/environment-keys.ts";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const path = process.argv[2] ?? "secrets/keys.json";
const keys = await generateIssuerKeys();
await mkdir(dirname(path), { recursive: true, mode: 0o700 });
await writeFile(path, JSON.stringify(keys, null, 2) + "\n", { flag: "wx", mode: 0o600 });
console.log(`Keys saved to ${path}`);
