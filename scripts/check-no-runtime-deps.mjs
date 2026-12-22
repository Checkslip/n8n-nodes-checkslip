// Assert this package ships with no runtime dependencies, and that the SDK is
// genuinely absent from the built output.
//
// Why: n8n's verification guidelines allow a verified community node no runtime
// dependencies, and an entry under `dependencies` is the most common reason a
// submission is rejected.
//
// This check used to assert the opposite of what it asserts now. Until 0.1.1 the
// SDK was a devDependency that tsup INLINED, and the check proved the bundle had
// really inlined it. That is what made the published 0.1.0 unverifiable: inlining
// put the SDK's own source into the artifact n8n lints, and n8n's scanner
// reported nine restricted globals (globalThis, setTimeout, clearTimeout) from
// src/core/http.ts and src/core/runtime.ts. The node now calls the API through
// n8n's authenticated HTTP helper, so the SDK must not appear at all — neither
// required nor inlined.
//
// Checking package.json alone is not enough: it would pass on a bundle that
// still required the SDK at runtime. So the built output is read too.

import { readFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const problems = [];

const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

// 1. Nothing may be declared as a runtime dependency.
const deps = Object.keys(pkg.dependencies ?? {});
if (deps.length > 0) {
  problems.push(
    `package.json declares runtime dependencies, which a verified n8n node may not have: ${deps.join(", ")}.`,
  );
}

// 2. Every file n8n is told to load must exist.
const entries = [...(pkg.n8n?.credentials ?? []), ...(pkg.n8n?.nodes ?? [])];
if (entries.length === 0) {
  problems.push("package.json's n8n block names no credentials or nodes, so there is nothing to load.");
}

let bytesRead = 0;
let sawOwnTransport = false;

for (const rel of entries) {
  let built;
  try {
    built = await readFile(path.join(root, rel), "utf8");
  } catch {
    problems.push(`${rel} is named in the n8n block but was not built. Run the build first.`);
    continue;
  }
  bytesRead += built.length;

  // A require() means npm would install it at runtime.
  if (/require\(["']@checkslip\/sdk["']\)/.test(built)) {
    problems.push(`${rel} calls require("@checkslip/sdk"), so the SDK would be installed at runtime.`);
  }

  // Inlined is no better: n8n lints the shipped JavaScript, and the SDK's own
  // source breaks the restricted-globals rule.
  for (const forbidden of ["globalThis", "process.env", "setInterval"]) {
    if (built.includes(forbidden)) {
      problems.push(`${rel} contains "${forbidden}", which n8n's no-restricted-globals rule rejects.`);
    }
  }

  // The node's own transport leaves a mark the SDK never had.
  if (built.includes("httpRequestWithAuthentication")) sawOwnTransport = true;
}

// 3. The control. Without it, an empty or missing bundle would satisfy every
// "does not contain" test above and report a clean pass.
if (entries.length > 0 && bytesRead < 1000) {
  problems.push(
    `The built files total ${bytesRead} bytes, too few to be the real output, so the absence checks above prove nothing.`,
  );
}
if (entries.length > 0 && !sawOwnTransport) {
  problems.push(
    "No call to httpRequestWithAuthentication was found in the built output, so the node is not reaching the API " +
      "the way 0.1.1 is supposed to, and the absence of the SDK is not evidence of anything.",
  );
}

if (problems.length > 0) {
  console.error("\n🔴 check-no-runtime-deps");
  for (const p of problems) console.error(`   - ${p}`);
  console.error("");
  process.exit(1);
}

console.log("check-no-runtime-deps:");
console.log(`  runtime dependencies: 0`);
console.log(`  n8n entry files checked: ${entries.length} (${bytesRead} bytes)`);
console.log(`  @checkslip/sdk in the built output: no, neither required nor inlined`);
console.log(`  reaches the API through n8n's authenticated helper: yes`);
console.log("  ✅ publishable as a verified community node");
