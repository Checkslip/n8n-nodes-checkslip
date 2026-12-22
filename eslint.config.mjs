// n8n's own lint rules, from the CLI that also builds and releases the node.
//
// This file has to exist and be named exactly this: `n8n-node lint` resolves
// `eslint.config.mjs` and does nothing at all when it is absent. The repo had
// a legacy `.eslintrc.js` instead, so n8n's rules never ran — not in CI, and
// not on the release path, which is how 0.1.0 shipped with nine restricted
// globals in it. A linter that reads nothing exits 0 and looks like a pass.
//
// `config` carries the rules a node needs to run on n8n Cloud as well as
// self-hosted. Use `configWithoutCloudSupport` only if this node ever stops
// claiming Cloud support; it relaxes exactly the rules Cloud requires.
import { config } from '@n8n/node-cli/eslint';

export default config;
