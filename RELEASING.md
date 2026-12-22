# Releasing this package

`0.1.0` is published by GitHub Actions through OIDC trusted publishing, with a
provenance attestation. **No npm token exists for this repository and none
should be created.** n8n requires community nodes to be published from a GitHub
Action with provenance, so a release made from anyone's laptop cannot be
verified.

## The 0.1.0 tag is not on this branch, and release-please is told where to start

`release-please-config.json` sets `"last-release-sha"` to `946811f721070d39f0dbfa86aedd04db82241217`,
**at the top level of the file, beside `packages`, not inside the `"."` entry.** Release-please's config schema
puts it there, and a copy inside the package entry is accepted by the JSON schema and then ignored: the changelog
comes out unchanged and nothing warns. No other Checkslip repo needs the line at all.

The author history of `main` was rewritten on 22 Dec 2026, deliberately, and tag `0.1.0` was deliberately **not**
moved with it. So the tag still points at `1e8d88d02`, which is not an ancestor of `main`: the commit it names was
replaced by `946811f72`, whose tree is byte-identical to it.

That leaves release-please with no boundary it can walk back to. Asked for the changes since `0.1.0` it found no
such commit on the branch and treated the entire history as unreleased, so the 0.2.0 changelog listed
`3d7d07b`, the feature that shipped *in* 0.1.0.

`last-release-sha` names the boundary directly, which fixes it without moving the tag.

### Take the line out once 0.2.0 is published

`last-release-sha` is a one-off. Release-please's own manifest documentation says to remove or change it once a
good release pull request has been merged, and leaving it in pins the boundary at 0.1.0 for good: the 0.3.0
changelog would list 0.2.0's changes a second time.

So, as the first task after 0.2.0 reaches npm, open a pull request that deletes the `"last-release-sha"` line from
`release-please-config.json` and this section from this file. Nothing replaces it. Tag `0.2.0` is cut from `main`
by release-please, so it is a real ancestor and release-please finds it by itself, which is the case for every
release from 0.2.0 onward. Only `0.1.0`, tagged by hand before the rewrite, was ever off-branch.

**Check this line after any further history rewrite.** It is a raw sha: a rewrite replaces the commit and leaves
the line pointing at nothing, and the symptom is a changelog that quietly grows the whole history back. Find the
replacement by tree:

```sh
git rev-list main | while read -r c; do
  [ "$(git rev-parse "$c^{tree}")" = "$(git rev-parse 0.1.0^{tree})" ] && echo "$c"
done
```

## Tags here carry no `v`, and the four SDKs' do

`release-please-config.json` sets `"include-v-in-tag": false`. The four SDKs leave it at its default, so they tag
`v0.14.2` and this repo tags `0.2.0`.

This is a real difference and it is forced by two things that were already true before release-please arrived:

1. `publish.yml` triggers on `tags: ['*.*.*']` and refuses any ref whose name is not exactly the version in
   `package.json`. `v0.2.0` is not `0.2.0`, so a `v`-prefixed tag is refused and nothing publishes.
2. The first release was tagged `0.1.0`, by hand, before any of this existed. Changing the scheme now would leave
   one release under each, and release-please would stop seeing `0.1.0` as the previous release.

Left at the default it did exactly that: the release pull request for 0.2.0 compared `v0.1.0...v0.2.0`, found no
tag of that name, and so listed the whole history as new, including the commit that shipped in 0.1.0.

**If the `v` is ever wanted here**, the existing `0.1.0` tag has to be re-pointed as `v0.1.0` first, and
`publish.yml`'s guard has to compare against the version with the prefix stripped. Neither is worth doing to match
a cosmetic difference.

## The first publish is different, and why

Trusted publishing cannot create a package. npm's `npm trust` docs, under
Prerequisites: *"Package must exist: The package you're configuring must
already exist on the npm registry."* ([npm/cli#8544] asks for initial publish
over OIDC and is still open.)

The way out without a token is **staged publishing**, which npm documents as
working *"for both new and existing packages"*. Staging a version of a name
that does not exist publishes a public placeholder, `0.0.0-stage`, while the
staged version's own contents stay private until a maintainer approves them.
That is enough to make the name exist, so a trusted publisher can then be
configured and the real release can come from CI.

[npm/cli#8544]: https://github.com/npm/cli/issues/8544

## Bootstrap, once, by hand

Done by the npm account that owns the `@checkslip` scope. Needs npm >= 11.15.0
and Node >= 22.14.0 (npm's stated minimum for staged publishing) and 2FA on the
account.

**Stage from a bare directory, not from a clone of this repository.** Measured
on 22 Dec 2026: `npm stage publish` *does* run `prepublishOnly`, which here is
`npm run build && npm run check:deps`. From a clone it would need
`node_modules` installed and would upload this package's real code under a
throwaway version number. The npm docs do not say which lifecycle scripts
`npm stage publish` runs, so this was established by `--dry-run`, not read.

```sh
mkdir -p ~/checkslip-n8n-bootstrap && cd ~/checkslip-n8n-bootstrap
cat > package.json <<'JSON'
{
  "name": "n8n-nodes-checkslip",
  "version": "0.0.1",
  "description": "Placeholder that creates the package name. The real release is published from GitHub Actions.",
  "license": "MIT"
}
JSON

npm login
npm stage publish --tag bootstrap   # --dry-run first to see the 1-file tarball
```

`--tag bootstrap` keeps the throwaway away from `latest`. The tag is an
immutable property of a staged package, so a `latest`-tagged `0.0.1` approved
by accident later could move `latest` backwards off a real release.

Staging does not prompt for 2FA. Check it landed:

```sh
npm view n8n-nodes-checkslip versions     # expect 0.0.0-stage
npm stage list n8n-nodes-checkslip        # expect 0.0.1, pending, with a stage id
```

## Configure the trusted publisher

Either on npmjs.com under the package's **Publish access -> Trusted
Publishers**, or:

```sh
npm trust github n8n-nodes-checkslip \
  --repo Checkslip/n8n-nodes-checkslip \
  --file publish.yml \
  --allow-publish
```

Four fields, exactly: owner `Checkslip`, repository `n8n-nodes-checkslip`,
workflow `publish.yml`, environment blank.

**`npm trust` needs a terminal (TTY).** Its web approval step cannot complete
without one, so it will not run from a script, a CI job or any non-interactive
shell. Run it from an interactive terminal, or use the website form instead.

**`--allow-publish` is not optional.** A new configuration permits
`npm stage publish` only, and `.github/workflows/publish.yml` runs
`npm publish` by way of `n8n-node release`. Without it the release fails.

Two timing traps from npm's docs: a new configuration **expires unless its
first successful publish happens within 2 days**, and npm **does not validate
the configuration when it is saved**, so a typo in any of the four fields shows
up only as a failed publish.

## Release

A tag matching `*.*.*` on this repository triggers
`.github/workflows/publish.yml`, which is the only thing that publishes. The
workflow refuses to run if an `NPM_TOKEN` secret has appeared, because a stored
token silently overrides OIDC and takes provenance with it.

**The first release does not use `npm run release`.** Read from
`@n8n/node-cli`'s `commands/release.js`: outside GitHub Actions that command
runs `release-it` with `--git.tag --git.push`, which **bumps the version**.
`package.json` already says `0.1.0`, so bumping would skip it and publish
`0.1.1`. Tag the commit as it stands instead:

```sh
git switch main && git pull --ff-only
git status --porcelain           # must be empty
node -p "require('./package.json').version"   # must print 0.1.0
git tag 0.1.0 && git push origin 0.1.0
```

**Later releases** can use the bumping path, which also writes the changelog and
opens a GitHub release:

```sh
npm run release        # release-it: bump, changelog, commit, tag, push
```

It requires a clean working directory on `main` with an upstream and at least
one new commit, and it does **not** publish to npm by itself
(`--npm.publish=false`). The tag it pushes is what makes CI publish.

## Afterwards: clear the throwaway

Only once `0.1.0` is live. A pending staged version does **not** block a
different version number. npm: *"You can still publish packages normally while
you have staged packages pending"*, and only the exact staged string is
reserved. So there is no reason to reject `0.0.1` before the real release, and
one reason not to: npm documents reject as *"removing it from the registry"*
but says nothing about whether the package name and the `0.0.0-stage`
placeholder survive it. Rejecting after a real version exists cannot cost us
the name.

```sh
npm stage list n8n-nodes-checkslip
npm stage reject <stage-id>          # prompts for 2FA
```

Leaving it staged indefinitely has one cost: someone could click **Approve**,
which would publish `0.0.1` for real and burn that version number.

## What 0.1.0 actually produced, 22 Dec 2026

The first release went out from run
[51021531581](https://github.com/Checkslip/n8n-nodes-checkslip/actions/runs/51021531581)
on tag `0.1.0` at commit `1e8d88d02`. Recorded so a later release has something
to compare against:

- 8 files, 41.9 kB packed, 158.8 kB unpacked; `dist/` plus README, LICENSE and
  package.json, which npm always includes
- `latest` points at 0.1.0; `0.0.0-stage` remains as the bootstrap placeholder
- provenance names repository `Checkslip/n8n-nodes-checkslip`, workflow
  `.github/workflows/publish.yml`, ref `refs/tags/0.1.0`, commit `1e8d88d02`,
  builder `github-hosted`, 2 signatures
- the readme npm serves is README.md byte for byte (3526 bytes,
  sha256 `9e612e7f…`), English, no Thai
- `dependencies` is empty. Installing it pulls the `n8n-workflow` peer tree,
  which a real n8n already provides. That is why it is a peer dependency and
  not a dependency, and it is not a verification problem
- a real n8n container logged `Loaded all credentials and nodes from
  n8n-nodes-checkslip {credentials:1, nodes:1}` with no error

One cosmetic gap seen in that run: `No codex available for: checkslip`. A
`*.codex.json` beside the node would give the UI its categories and doc links.
Not required, and not a blocker for verification.

**The registry lags.** `latest` still read `0.0.0-stage` for 13 polls, about
two minutes, after the publish job had gone green. Read the specific version,
and poll before concluding a publish failed.
