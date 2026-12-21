import { defineConfig } from "tsup";

// n8n loads nodes as CommonJS from the paths in package.json's `n8n` block, so
// the output layout has to mirror the source layout exactly.
//
// Bundling is the point, not a detail: n8n's verification guidelines allow a
// verified community node no runtime dependencies, so @checkslip/sdk is a
// devDependency and is inlined here. `dependencies` in package.json stays
// absent, and scripts/check-no-runtime-deps.mjs fails the build if it ever
// reappears. `n8n-workflow` is the one thing left external, because n8n itself
// provides it at runtime; bundling it would ship a second copy.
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
});
