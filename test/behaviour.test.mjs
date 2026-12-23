// What the node puts on the wire, and what it returns, for both operations and
// for the failures pm asked to see: 402, 429, 5xx and a timeout.
//
// These drive the BUILT node against a real local server, so the request shape
// is observed rather than assumed.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { after, test } from "node:test";
import { context, mockApi } from "./harness.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "..");
const { Checkslip } = require(path.join(root, "dist/nodes/Checkslip/Checkslip.node.js"));

const servers = [];
async function api(replies) {
	const s = await mockApi(replies);
	servers.push(s);
	return s;
}
after(async () => {
	for (const s of servers) await s.close();
});

const FOUND = { outcome: "FOUND", slip: { amount: "100.00", receiver: { name: "A" } } };

async function run(ctx) {
	return new Checkslip().execute.call(ctx);
}

test("lookup by QR sends the SDK's request and returns the body untouched", async () => {
	const s = await api([{ status: 200, body: FOUND }]);
	const ctx = context({
		baseUrl: s.baseUrl,
		params: { operation: "lookupSlip", inputType: "qr", qr: "0033abc", clientReference: "" },
	});
	const out = await run(ctx);

	assert.equal(s.seen.length, 1, "exactly one request, so one charge");
	const req = s.seen[0];
	assert.equal(req.method, "POST");
	assert.equal(req.path, "/api/slips/lookup");
	assert.deepEqual(JSON.parse(req.text), { qr: "0033abc" });
	assert.equal(req.headers.authorization, "Bearer test-key", "n8n adds the key, not the node");
	assert.match(req.headers["user-agent"], /^n8n-nodes-checkslip\/\d+\.\d+\.\d+$/);
	assert.equal(req.headers.accept, "application/json, application/problem+json");
	assert.ok(req.headers["idempotency-key"], "a lookup carries an idempotency key");
	assert.deepEqual(out[0][0].json, FOUND, "the API's answer is passed through as it came");
});

// `clientReference` at the top level is where 0.2.2 and earlier saved it.
const REFERENCES = [
	["under Additional Fields", { additionalFields: { clientReference: "order-1" } }, "order-1"],
	["saved by 0.2.2", { clientReference: "order-1" }, "order-1"],
	["both, the new field wins", { clientReference: "old", additionalFields: { clientReference: "new" } }, "new"],
	["both, the new one left empty", { clientReference: "old", additionalFields: { clientReference: "" } }, undefined],
	["not added", { clientReference: "", additionalFields: {} }, undefined],
	["added and left empty", { clientReference: "", additionalFields: { clientReference: "" } }, undefined],
	["an expression with no value", { clientReference: "", additionalFields: { clientReference: undefined } }, undefined],
];
for (const [name, fields, expected] of REFERENCES) {
	test(`client_reference, ${name}`, async () => {
		const s = await api([{ status: 200, body: FOUND }]);
		const base = { operation: "lookupSlip", ...fields };
		await run(context({ baseUrl: s.baseUrl, params: { ...base, inputType: "qr", qr: "q" } }));
		assert.deepEqual(
			JSON.parse(s.seen[0].text),
			expected === undefined ? { qr: "q" } : { qr: "q", client_reference: expected },
		);

		const binary = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
		await run(
			context({ baseUrl: s.baseUrl, binary, params: { ...base, inputType: "image", binaryPropertyName: "data" } }),
		);
		const sent = /name="client_reference"\r\n\r\n([^\r]*)\r\n/.exec(s.seen[1].text)?.[1];
		assert.equal(sent, expected);
		assert.equal(s.seen[1].text.includes("client_reference"), expected !== undefined);
	});
}

test("an image goes as multipart, field image, filename slip<ext>", async () => {
	const s = await api([{ status: 200, body: FOUND }]);
	const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
	await run(
		context({
			baseUrl: s.baseUrl,
			binary: jpeg,
			params: {
				operation: "lookupSlip",
				inputType: "image",
				binaryPropertyName: "data",
				clientReference: "",
			},
		}),
	);
	const req = s.seen[0];
	assert.match(req.headers["content-type"] ?? "", /multipart\/form-data/);
	assert.match(req.text, /name="image"/);
	assert.match(req.text, /filename="slip\.jpg"/);
});

test("get balance is a GET with no idempotency key", async () => {
	const s = await api([{ status: 200, body: { credits: 42 } }]);
	const out = await run(context({ baseUrl: s.baseUrl, params: { operation: "getBalance" } }));
	assert.equal(s.seen[0].method, "GET");
	assert.equal(s.seen[0].path, "/api/billing/balance");
	assert.equal(s.seen[0].headers["idempotency-key"], undefined, "a read must not be idempotency-keyed");
	assert.deepEqual(out[0][0].json, { credits: 42 });
});

test("402 is not retried and says so in English", async () => {
	const s = await api([
		{ status: 402, body: { type: "about:blank", title: "เครดิตไม่พอ", detail: "บัญชีไม่มีเครดิต", code: "NO_CREDIT" } },
	]);
	const ctx = context({
		baseUrl: s.baseUrl,
		params: { operation: "lookupSlip", inputType: "qr", qr: "q", clientReference: "" },
	});
	await assert.rejects(run(ctx), (error) => {
		assert.equal(error.message, "402 NO_CREDIT: Not enough credit.");
		return true;
	});
	assert.equal(s.seen.length, 1, "402 means stop, not retry: a retry would risk a second charge");
});

test("429 is retried under the same key, so one item is charged once", async () => {
	const s = await api([
		{ status: 429, retryAfter: 0, body: { title: "Too Many Requests" } },
		{ status: 200, body: FOUND },
	]);
	const out = await run(
		context({
			baseUrl: s.baseUrl,
			params: { operation: "lookupSlip", inputType: "qr", qr: "q", clientReference: "" },
		}),
	);
	assert.equal(s.seen.length, 2, "it retried");
	assert.equal(
		s.seen[0].headers["idempotency-key"],
		s.seen[1].headers["idempotency-key"],
		"the SAME key on the retry, which is what stops a second charge",
	);
	assert.deepEqual(out[0][0].json, FOUND);
});

test("a 5xx is retried and then surfaces", async () => {
	const s = await api([{ status: 503, body: { title: "Service Unavailable" } }]);
	const ctx = context({
		baseUrl: s.baseUrl,
		params: { operation: "getBalance" },
	});
	await assert.rejects(run(ctx));
	assert.ok(s.seen.length > 1, "a 5xx is retryable, so it was tried more than once");
});

test("continueOnFail reports error, code, status and request_id and keeps going", async () => {
	const s = await api([
		{ status: 422, requestId: "req_abc", body: { title: "Unprocessable", detail: "Not a slip", code: "INVALID_QR" } },
	]);
	const out = await run(
		context({
			baseUrl: s.baseUrl,
			continueOnFail: true,
			params: { operation: "lookupSlip", inputType: "qr", qr: "q", clientReference: "" },
		}),
	);
	const json = out[0][0].json;
	assert.equal(json.error, "422 INVALID_QR: Invalid QR.");
	assert.equal(json.code, "INVALID_QR");
	assert.equal(json.status, 422);
	assert.equal(json.request_id, "req_abc");
});

// n8n routes on `item.error`, and erases the json of an item that has it on a
// plain Continue. So it must be there in one mode and absent in the other.
test("only the error-output mode marks the failed item for n8n's Error branch", async () => {
	for (const [onError, marked] of [["continueErrorOutput", true], ["continueRegularOutput", false]]) {
		const s = await api([{ status: 422, requestId: "req_abc", body: { code: "INVALID_QR" } }]);
		const out = await run(
			context({
				baseUrl: s.baseUrl,
				continueOnFail: true,
				onError,
				params: { operation: "lookupSlip", inputType: "qr", qr: "q", clientReference: "" },
			}),
		);
		assert.equal(out[0][0].error !== undefined, marked, onError);
		assert.equal(out[0][0].json.code, "INVALID_QR", onError);
	}
});

test("an item with no image fails before any request, with no code or status", async () => {
	const s = await api([{ status: 200, body: FOUND }]);
	const out = await run(
		context({
			baseUrl: s.baseUrl,
			continueOnFail: true,
			params: { operation: "lookupSlip", inputType: "image", binaryPropertyName: "data", clientReference: "" },
		}),
	);
	const json = out[0][0].json;
	assert.equal(s.seen.length, 0, "nothing was sent, so nothing can be charged");
	assert.ok(json.error.length > 0);
	assert.deepEqual([json.code, json.status, json.request_id], [null, null, null]);
});

test("a timeout is reported as a transport failure, with no code or status", async () => {
	const s = await api([{ hang: true }]);
	const out = await run(
		context({
			baseUrl: s.baseUrl,
			continueOnFail: true,
			params: { operation: "getBalance" },
		}),
	);
	const json = out[0][0].json;
	assert.ok(json.error.length > 0);
	assert.equal(json.code, null);
	assert.equal(json.status, null, "no status: the request never reached a response");
});
