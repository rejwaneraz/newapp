import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

/** Only this folder is ever served. Signing material lives outside it. */
export const DELIVERY = path.join(process.cwd(), "delivery");
export const ALLOWED = /^[\w.-]+\.(apk|aab|md)$/;

export type Artifact = { name: string; size: number; sha256: string | null };

export async function artifacts(): Promise<Artifact[]> {
  const names = await readdir(DELIVERY).catch(() => [] as string[]);
  return Promise.all(
    names.filter((n) => ALLOWED.test(n)).sort().map(async (name) => {
      const file = path.join(DELIVERY, name);
      let sha256: string | null = null;
      if (!name.endsWith(".md")) {
        const hash = createHash("sha256");
        for await (const chunk of createReadStream(file)) hash.update(chunk);
        sha256 = hash.digest("hex");
      }
      return { name, size: (await stat(file)).size, sha256 };
    }),
  );
}
