# Releasing this package

`0.1.0` is published by GitHub Actions through OIDC trusted publishing, with a
provenance attestation. **No npm token exists for this repository and none
should be created.** n8n requires community nodes to be published from a GitHub
Action with provenance, so a release made from anyone's laptop cannot be
verified.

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
(`--npm.publish=false`) — the tag it pushes is what makes CI publish.

## Afterwards: clear the throwaway

Only once `0.1.0` is live. A pending staged version does **not** block a
different version number — npm: *"You can still publish packages normally while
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
