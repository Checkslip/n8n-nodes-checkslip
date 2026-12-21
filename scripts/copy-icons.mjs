// tsup bundles code, not assets. n8n resolves `icon: 'file:checkslip.svg'`
// relative to the built node file, so the svg has to sit beside it in dist.
import { copyFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
let copied = 0;

for (const dir of await readdir(path.join(root, "nodes"), { withFileTypes: true })) {
  if (!dir.isDirectory()) continue;
  const from = path.join(root, "nodes", dir.name);
  const to = path.join(root, "dist", "nodes", dir.name);
  for (const file of await readdir(from)) {
    if (!file.endsWith(".svg") && !file.endsWith(".png")) continue;
    await mkdir(to, { recursive: true });
    await copyFile(path.join(from, file), path.join(to, file));
    copied += 1;
  }
}

if (copied === 0) {
  console.error("🔴 copy-icons: no icon was copied, so the node would load without one");
  process.exit(1);
}
console.log(`copy-icons: ${copied} icon(s) copied into dist`);
