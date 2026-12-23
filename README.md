# n8n-nodes-checkslip

n8n community node for the [Checkslip slip lookup API](https://checkslip.com). Send the slip image or its QR text from your workflow, and Checkslip asks the source that issued the slip (the bank or wallet it came from) for the transfer details. Your workflow decides what to do with the result. 1 credit is taken only when the transfer is found.

## Install

In n8n, go to **Instance settings → Community nodes → Install** and enter:

```
n8n-nodes-checkslip
```

Self-hosted n8n only. Community nodes cannot be installed on n8n Cloud unless they are verified, and
only an Owner or an Admin of the n8n instance can install one.

This node is not verified yet, so a current n8n refuses to install it until you allow unverified
packages. Set this on the n8n server and restart it:

```
N8N_UNVERIFIED_PACKAGES_ENABLED=true
```

Without it the install fails with `Package n8n-nodes-checkslip is not vetted for installation`. Once
the node is verified, it installs without this variable. This variable allows every unverified
community package on that n8n, not only this one. If you would rather not enable it, call the API
directly with n8n's HTTP Request node.

## Quick start

`examples/lookup-slip.json` is a workflow you can paste into n8n: it looks up one slip by QR text and
branches on the outcome. Import it, open the Checkslip node, pick your credential, and run it.

## Operations

### Look up slip

Send either the QR text or an image:

- **QR Text**: the text read from the QR code printed on the slip.
- **Slip Image**: a picture of the slip, read from a binary field on the incoming item
  (`data` by default), so it chains straight onto an HTTP Request, Telegram or Gmail node.

**Your Reference** is optional. To set it, select **Add Field** under **Additional Fields**. It comes
back on the result and in webhooks, which makes it the simplest way to tie an answer to an order.

A workflow saved with 0.2.2 or earlier keeps sending the reference it already has, even though the
node no longer shows it. To change that reference, add **Your Reference** under **Additional Fields**.
To stop sending it, add the field and leave it empty.

The answer is passed through exactly as the API returned it.

### Get balance

Returns the credits left on the account, when they expire, and whether they are running low. The
low-credit threshold follows your account's own usage, so show it as it comes rather than computing
your own.

## Reading the result

Branch on `outcome`:

| `outcome` | What it means |
| --- | --- |
| `FOUND` | The source returned the transfer, in `slip` |
| `NOT_FOUND` | No transfer matching this slip at the time of the lookup |
| `DUPLICATE` | This account already had a `FOUND` answer for the same slip |

One credit is used only when `outcome` is `FOUND`.

`outcome` is an open set, so write the workflow to survive a word it has never seen. New words
may be added. Treat `FOUND` as the only word that means the transfer was returned, and every other
word, including one your workflow does not recognise, as not found. An IF node comparing
`outcome` *equals* `FOUND` does this correctly; a Switch node with one branch per known word does
not, because an unrecognised word falls through.

## Errors

Problems with the request itself, such as a QR that holds no slip we can look up, arrive as errors
rather than as an `outcome`.

By default (**On Error** set to **Stop Workflow**), the run stops at the first item that fails and shows
the error.

In the node's Settings, set **On Error** to **Continue** to handle them as data instead. The failing
item then carries four fields:

| Field | What it holds |
| --- | --- |
| `error` | The message, in English, the same text the error itself carries |
| `code` | The API's error code, such as `INVALID_QR`, or `null` |
| `status` | The HTTP status, or `null` |
| `request_id` | The request id to quote to support, or `null` |

A failed item has no `outcome`, so check for `error` before the IF on `outcome`. Otherwise a failed
lookup looks like a transfer that was not found. This includes `UNAVAILABLE`, which is what you get
when the bank or wallet does not show the transfer yet.

`code` is what to branch on: `INVALID_QR` means ask for another image, and a `402` means the account
is out of credit. When `code`, `status` and `request_id` are all `null`, no answer came from the API:
the network failed, the request timed out, or the item had no image in the binary field you chose.
`error` says which.

With **On Error** set to **Continue (using error output)**, the failing item leaves through the Error
output, and of these four fields n8n may keep only `error`. When the API answered with an error code,
that text starts with the status and the code, for example `422 INVALID_QR:`.

## Retries

A request that fails in a way that can be retried is retried at most twice, so a call is attempted
three times at worst. The wait is 250–500 ms before the first retry and 500–1000 ms before the
second: half an exponential step plus jitter, so two workflows that fail together do not come back
together.

These are retried: `429`, `408`, `500` and above, and a `409` carrying `IDEMPOTENCY_IN_FLIGHT`, which
means an identical request of yours is still being handled. Nothing else is, so a `402` or a `422`
comes back on the first answer rather than after three.

A `Retry-After` header is waited out instead of the backoff. Longer than 60 seconds it is not waited
at all and the failure is reported, so a workflow is never held for minutes.

A slip lookup carries an `Idempotency-Key`, generated once per item and reused by every retry of that
item, so a retried lookup is charged once. A node handling ten items makes ten lookups under ten keys.
Running the workflow again generates new keys, so that is a second lookup of each slip. A repeat of a slip this account has already found is
answered `DUPLICATE` and costs nothing.

Requests time out after 30 seconds.

## Configuration

The node needs one credential, **Checkslip API**:

- **API Key**: the key for your Checkslip account, sent as `Authorization: Bearer csk_…`.
- **Base URL**: leave this as `https://api.checkslip.com` unless Checkslip gave you another host.

**Look Up Slip** needs a key that can look up slips. **Get Balance** needs
`credit:read` or `billing:read`; a key without either answers `403` on that operation.

The credential test in n8n checks that the key works, not what it is allowed to do. A key that can
only look up slips passes, and so does a key that cannot look up slips at all. The test fails if the
key does not work or the account is suspended.

The node never reads the key itself: n8n adds the `Authorization` header from the credential.

## No runtime dependencies

This package installs **no runtime dependencies**, which is what n8n requires of a verified community
node. It calls the API through n8n's own authenticated HTTP helper, so the request shape, the retry
policy and the timeouts above match [`@checkslip/sdk`](https://www.npmjs.com/package/@checkslip/sdk),
the official JavaScript SDK, without shipping it. `npm run check:deps` fails the build if a
dependency appears.

## Links

- Guide to this node: https://checkslip.com/en/docs/n8n
- Documentation: https://checkslip.com/en/docs
- API reference: https://checkslip.com/en/docs/reference
- Error codes: https://checkslip.com/en/docs/errors

## Licence

[MIT](LICENSE)
