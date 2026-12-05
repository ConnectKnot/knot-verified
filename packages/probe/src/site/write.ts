import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export function writeSite(files: Map<string, string>, outDir: string): void {
  const root = path.resolve(outDir);
  for (const [rel, body] of files) {
    const target = path.resolve(root, rel);
    if (!target.startsWith(root + path.sep)) throw new Error(`refusing to write ${rel}: outside ${root}`);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, body);
  }
}
