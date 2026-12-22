# Contributing

Thanks for helping. Bug reports and pull requests are welcome at
https://github.com/Checkslip/n8n-nodes-checkslip.

## Setup

You need Node.js 22 or later. npm, not bun: `@n8n/node-cli` and n8n's own lint rules are npm tools, and the
published package must be installable by n8n's community-node installer.

Clone with the identity hooks, not with a plain `git clone`:

```sh
../scripts/sdk-git.sh clone https://github.com/Checkslip/n8n-nodes-checkslip.git
```

A plain clone carries no guard. This repo's author history had to be rewritten twice because it was the one clone
made without them.

```sh
npm ci
npm test          # node --test, against a mock server
npm run lint      # eslint with eslint-plugin-n8n-nodes-base
npm run typecheck # tsc --noEmit
npm run build     # tsup: dist/ as CommonJS, the layout n8n loads
npm run check:deps # fails if a runtime dependency appears
npm run scan      # n8n's own rules against the built dist
```

## What a verified community node may not do

These are n8n's rules, not ours, and `npm run scan` enforces them:

- **No runtime dependencies.** `dependencies` must stay empty. `n8n-workflow` is a peer dependency, provided by n8n.
- **No restricted globals**: `setTimeout`, `clearTimeout`, `setInterval`, `globalThis`, `process`, `__dirname` and
  the rest. Use `sleep` and `sleepWithAbort` from `n8n-workflow`.
- **No environment variables and no file access.**
- **Imports** are limited to `n8n-workflow`, `node:crypto` and a short allowed list.
- **Throw `NodeApiError` or `NodeOperationError`**, never a bare `Error`.
- **English only**, in the interface and in the documentation, README included.

This is why the node calls the API through `this.helpers.httpRequestWithAuthentication` instead of using
`@checkslip/sdk`. The SDK is correct for every other runtime and cannot be used here: with no runtime dependencies
allowed it would have to be bundled, and then its own source is what n8n lints.

## Pull requests

- Add or update tests for any behaviour change. Tests run against a local mock server and never call the live API.
- Do not edit `CHANGELOG.md` by hand; release-please writes it from commit subjects.
- Commit subjects follow Conventional Commits and stay within 72 characters. `.github/workflows/commits.yml`
  checks this and also refuses a local `Merge branch` subject.

## Releasing

See [RELEASING.md](RELEASING.md). In short: release-please opens a release PR, merging it tags the release, and
that starts the publish workflow, which publishes to npm with provenance. Nothing is published from a laptop —
n8n does not accept a verified node published that way.
