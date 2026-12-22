import { readFileSync } from "node:fs";
import { defineConfig } from "tsup";

// n8n loads nodes as CommonJS from the paths in package.json's `n8n` block, so
// the output layout has to mirror the source layout exactly.
//
// Nothing is bundled in any more. @checkslip/sdk used to be inlined here,
// because a verified community node may carry no runtime dependencies — but
// inlining it put the SDK's own source into the artifact n8n lints, and the
// SDK uses `globalThis`, `setTimeout` and `process.env`, which n8n forbids.
// The two calls this node makes now go through n8n's authenticated HTTP
// helper instead (see nodes/Checkslip/transport.ts). `dependencies` stays
// absent and scripts/check-no-runtime-deps.mjs fails the build if it returns.
// `n8n-workflow` is external because n8n provides it at runtime.
// Read with a path relative to the process's working directory, not
// `import.meta.url`: tsconfig sets `module: commonjs`, under which TypeScript
// rejects import.meta outright (TS1343), and this file is type-checked.
const { version } = JSON.parse(readFileSync("./package.json", "utf8")) as {
  version: string;
};

export default defineConfig({
  entry: ["credentials/CheckslipApi.credentials.ts", "nodes/Checkslip/Checkslip.node.ts"],
  outDir: "dist",
  format: ["cjs"],
  target: "node20",
  platform: "node",
  sourcemap: true,
  clean: true,
  dts: false,
  splitting: false,
  external: ["n8n-workflow"],
  // The User-Agent has to name a real version, and package.json is the one
  // place it is written down. Substituted at build time so no code reads a
  // file or an environment variable at runtime.
  define: { PACKAGE_VERSION: JSON.stringify(version) },
});
