// tsup bundles code, not assets. n8n resolves an `icon: 'file:…'` path relative
// to the built file that declares it, so each icon has to sit beside its own
// node or credential in dist. The credential declares one too, and this script
// used to walk `nodes/` only, which left the credential icon out of dist and
// the credential showing a placeholder.
import { copyFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
let copied = 0;

/** Copies every icon from `from` to the matching directory under dist. */
async function copyIcons(from, to) {
  let entries;
  try {
    entries = await readdir(from);
  } catch {
    return; // the directory does not exist in this layout
  }
  for (const file of entries) {
    if (!file.endsWith(".svg") && !file.endsWith(".png")) continue;
    await mkdir(to, { recursive: true });
    await copyFile(path.join(from, file), path.join(to, file));
    copied += 1;
  }
}

// nodes/<Node>/ → dist/nodes/<Node>/
for (const dir of await readdir(path.join(root, "nodes"), { withFileTypes: true })) {
  if (!dir.isDirectory()) continue;
  await copyIcons(path.join(root, "nodes", dir.name), path.join(root, "dist", "nodes", dir.name));
}

// credentials/ → dist/credentials/
await copyIcons(path.join(root, "credentials"), path.join(root, "dist", "credentials"));

if (copied === 0) {
  console.error("🔴 copy-icons: no icon was copied, so the node would load without one");
  process.exit(1);
}
console.log(`copy-icons: ${copied} icon(s) copied into dist`);
