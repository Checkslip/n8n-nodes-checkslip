# Security

## Reporting a problem

Please report security problems to security@checkslip.com and not in a public issue. Include the package version,
your n8n version, and the steps to reproduce. We will reply to confirm we received the report.

If you find a problem in the Checkslip API itself rather than in this node, use the same address.

## Supported versions

Security fixes go into the latest published version.

## Handling secrets

- Your API key lives in an n8n credential, where it is stored encrypted and shown as a password field. The node
  never reads the key: n8n adds the `Authorization` header itself from the credential.
- Do not paste a key into a node parameter, an expression or a workflow note. Anything outside the credential is
  saved in the workflow and visible to anyone who can open it.
- If a key leaks, revoke it in the Checkslip web app and create a new one, then update the credential.
- This node makes no outbound call other than to the host in the credential's Base URL, reads no environment
  variable and touches no file. A verified community node may not do any of those, and the published build is
  checked against n8n's own rules before release.

## Provenance

Every release is published by `.github/workflows/publish.yml` through npm trusted publishing, with a provenance
attestation naming this repository, that workflow and the exact commit. Verify it with:

```sh
npm view n8n-nodes-checkslip@0.1.0 dist.attestations
```

A release published any other way is not ours.
