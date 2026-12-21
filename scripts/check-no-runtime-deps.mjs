// Assert this package ships with no runtime dependencies, and that the bundle
// really inlined the SDK instead of leaving a require() behind.
//
// Why: n8n's verification guidelines allow a verified community node no runtime
// dependencies, and an entry under `dependencies` is the most common reason a
// submission is rejected. @checkslip/sdk is therefore a devDependency that tsup
// inlines. Two ways that can quietly break — someone runs `npm install --save`,
// or the tsup `external` list grows — and both leave a package that installs a
// dependency at runtime while every other check stays green.
//
// Checking package.json alone is not enough: it would pass even if the bundle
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
    `package.json declares runtime dependencies, which a verified n8n node may not have: ${deps.join(", ")}. ` +
      `Move them to devDependencies and let tsup inline them.`,
  );
}

// 2. Every file n8n is told to load must exist and must not require the SDK.
const entries = [...(pkg.n8n?.credentials ?? []), ...(pkg.n8n?.nodes ?? [])];
if (entries.length === 0) {
  problems.push("package.json's n8n block names no credentials or nodes, so there is nothing to load.");
}

let sdkInlined = false;
for (const rel of entries) {
  let built;
  try {
    built = await readFile(path.join(root, rel), "utf8");
  } catch {
    problems.push(`${rel} is named in the n8n block but was not built. Run the build first.`);
    continue;
  }

  // A bare require of the SDK means tsup treated it as external, so npm would
  // have to install it at runtime — exactly what this package must not need.
  if (/require\(["']@checkslip\/sdk["']\)/.test(built)) {
    problems.push(
      `${rel} still calls require("@checkslip/sdk"), so the SDK was left external instead of inlined. ` +
        `Check the "external" list in tsup.config.ts.`,
    );
  }

  // n8n-workflow is supposed to stay external: n8n provides it.
  if (built.includes("@checkslip/sdk") || /DEFAULT_BASE_URL|api\.checkslip\.com/.test(built)) {
    sdkInlined = true;
  }
}

// 3. The control. If nothing of the SDK can be found in any built file, the
// check above proved nothing — a bundle that dropped the SDK entirely would
// also show no require() of it.
if (entries.length > 0 && !sdkInlined) {
  problems.push(
    "No trace of the SDK was found in the built output, so the no-require result above is not evidence. " +
      "Either the bundle is empty or the node no longer uses the SDK.",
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
console.log(`  n8n entry files checked: ${entries.length}`);
console.log(`  SDK present in the bundle rather than required: yes`);
console.log("  ✅ publishable as a verified community node");
