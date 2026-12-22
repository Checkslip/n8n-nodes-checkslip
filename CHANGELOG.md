# Changelog

## [0.2.0](https://github.com/Checkslip/n8n-nodes-checkslip/compare/0.1.0...0.2.0) (2026-12-22)


### Features

* reach the API through n8n's helper instead of the bundled SDK ([9a2ab98](https://github.com/Checkslip/n8n-nodes-checkslip/commit/9a2ab983e97817f469a83f845308d2f7c6d596a5))
* reach the API through n8n's helper instead of the bundled SDK ([fc823da](https://github.com/Checkslip/n8n-nodes-checkslip/commit/fc823da96e3a9d3ba3c79d2bd47a4d72cbc46a96))


### Bug Fixes

* put last-release-sha where release-please reads it ([44e123c](https://github.com/Checkslip/n8n-nodes-checkslip/commit/44e123c0211a91b406eb0b0e591e220e5730bd38))
* tag without a v, so the release this repo cuts can publish ([ca9f0eb](https://github.com/Checkslip/n8n-nodes-checkslip/commit/ca9f0eb26c05f9fce783a4b9decda06b334000be))
* tell release-please where 0.1.0 ended, its tag being off-branch ([1683654](https://github.com/Checkslip/n8n-nodes-checkslip/commit/168365446d166c25ccab33f0bcc622dc30c15654))

## [0.1.0](https://github.com/Checkslip/n8n-nodes-checkslip/releases/tag/0.1.0) (2026-12-22)

### Features

* n8n community node for slip lookup and balance ([3d7d07b](https://github.com/Checkslip/n8n-nodes-checkslip/commit/3d7d07b90fe491418d1afe99cc431aa5fef81e09))

### Notes

The first release. Published from GitHub Actions with npm provenance, which n8n
requires of a verified community node. The package name was created on npm by
staging a throwaway version, because trusted publishing cannot make a package's
first publish; see RELEASING.md.
