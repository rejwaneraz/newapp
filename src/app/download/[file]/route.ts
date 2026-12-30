import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { ALLOWED, DELIVERY } from "@/lib";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  ".apk": "application/vnd.android.package-archive",
  ".aab": "application/octet-stream",
  ".md": "text/plain; charset=utf-8",
};

export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!ALLOWED.test(file)) return new Response("Not found", { status: 404 });
  const full = path.join(DELIVERY, file);
  const info = await stat(full).catch(() => null);
  if (!info?.isFile()) return new Response("Not found", { status: 404 });
  const ext = path.extname(file);
  return new Response(Readable.toWeb(createReadStream(full)) as ReadableStream, {
    headers: {
      "Content-Type": TYPES[ext],
      "Content-Length": String(info.size),
      "Content-Disposition": `${ext === ".md" ? "inline" : "attachment"}; filename="${file}"`,
    },
  });
}
