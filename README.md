# n8n-nodes-checkslip

n8n community node for the [Checkslip slip lookup API](https://checkslip.com). Send the slip image or its QR text from your workflow, and Checkslip asks the bank or wallet that issued the slip for the transfer details. Your workflow decides what to do with the result. 1 credit is taken only when the transfer is found.

ปลั๊กอิน n8n สำหรับ[API เช็คสลิปโอนเงิน](https://checkslip.com) ของ Checkslip ส่งรูปสลิปหรือข้อความ QR จาก workflow ไปถามธนาคารหรือวอลเล็ทต้นทาง แล้วได้ผลว่าพบรายการโอนนั้นไหม ณ เวลาที่ถาม หักเครดิตเฉพาะเมื่อพบรายการ

## Install

In n8n, go to **Settings → Community nodes → Install** and enter:

```
n8n-nodes-checkslip
```

Self-hosted n8n only. Community nodes cannot be installed on n8n Cloud unless they are verified.

## Credential

The node needs one credential, **Checkslip API**:

- **API Key** — the key for your Checkslip account, sent as `Authorization: Bearer csk_…`.
- **Base URL** — leave this as `https://api.checkslip.com` unless Checkslip gave you another host.

**Look Up Slip** needs a key that can look up slips. **Get Balance** additionally needs
`credit:read` or `billing:read`; a key without either answers `403` on that operation and on the
credential test.

## Operations

### Look up slip

Send either the QR text or an image:

- **QR Text** — the text read from the QR code printed on the slip.
- **Slip Image** — a picture of the slip, read from a binary field on the incoming item
  (`data` by default), so it chains straight onto an HTTP Request, Telegram or Gmail node.

**Your Reference** is optional and comes back on the result and in webhooks, which makes it the
simplest way to tie an answer to an order.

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
word — including one your workflow does not recognise — as not found. An IF node comparing
`outcome` *equals* `FOUND` does this correctly; a Switch node with one branch per known word does
not, because an unrecognised word falls through.

Problems with the request itself, such as a QR that holds no slip we can look up, arrive as errors
rather than as an `outcome`. Turn on **Continue On Fail** if you would rather handle them as data;
the message then arrives on `error`.

## Built on the official SDK

The node calls [`@checkslip/sdk`](https://www.npmjs.com/package/@checkslip/sdk), the official
JavaScript and TypeScript SDK, rather than making its own HTTP calls, so retries, timeouts and the
request shape stay identical to every other Checkslip client.

The SDK is bundled into the published files, so this package installs **no runtime dependencies**,
as n8n's verification guidelines require. `npm run check:deps` fails the build if a dependency ever
appears or if the bundle leaves the SDK external.

## Links

- Documentation: https://checkslip.com/en/docs
- API reference: https://checkslip.com/en/docs/reference
- Error codes: https://checkslip.com/en/docs/errors

## Licence

[MIT](LICENSE)
