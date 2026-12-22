// 0.1.1 must not change what a workflow sees. These drive the PUBLISHED 0.1.0
// and the node in this tree against the same mock API and compare what each one
// sent and what each one returned.
//
// The old node reached the API through the bundled @checkslip/sdk; this one goes
// through n8n's authenticated helper. That is the whole change, and it is exactly
// the kind of change that quietly alters a header, a field name or a message. So
// the comparison is on the wire, not on the source.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { after, test } from "node:test";
import { context, mockApi } from "./harness.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "..");

const Old = require("n8n-nodes-checkslip-0.1.0/dist/nodes/Checkslip/Checkslip.node.js").Checkslip;
const New = require(path.join(root, "dist/nodes/Checkslip/Checkslip.node.js")).Checkslip;

const servers = [];
async function api(replies) {
	const s = await mockApi(replies);
	servers.push(s);
	return s;
}
after(async () => {
	for (const s of servers) await s.close();
});

/** Runs one node class against its own fresh server, returning what it sent and got. */
async function drive(NodeClass, replies, params, extra = {}) {
	const s = await api(replies);
	const ctx = context({ baseUrl: s.baseUrl, params, ...extra });
	let output;
	let thrown;
	try {
		output = await new NodeClass().execute.call(ctx);
	} catch (error) {
		thrown = error;
	}
	return { sent: s.seen, output, thrown };
}

/** The parts of a request a customer's integration can actually depend on. */
function wire(requests) {
	return requests.map((r) => ({
		method: r.method,
		path: r.path,
		authorization: r.headers.authorization,
		accept: r.headers.accept,
		contentType: (r.headers["content-type"] ?? "").split(";")[0],
		hasIdempotencyKey: Boolean(r.headers["idempotency-key"]),
		body: r.headers["content-type"]?.startsWith("application/json") ? JSON.parse(r.text) : undefined,
	}));
}

const FOUND = { outcome: "FOUND", slip: { amount: "100.00" } };
const QR = { operation: "lookupSlip", inputType: "qr", qr: "0033abc", clientReference: "" };

test("a QR lookup goes out identically", async () => {
	const before = await drive(Old, [{ status: 200, body: FOUND }], QR);
	const after_ = await drive(New, [{ status: 200, body: FOUND }], QR);
	assert.deepEqual(wire(after_.sent), wire(before.sent));
	assert.deepEqual(after_.output[0][0].json, before.output[0][0].json);
});

test("a QR lookup with a client reference goes out identically", async () => {
	const params = { ...QR, clientReference: "order-7" };
	const before = await drive(Old, [{ status: 200, body: FOUND }], params);
	const after_ = await drive(New, [{ status: 200, body: FOUND }], params);
	assert.deepEqual(wire(after_.sent), wire(before.sent));
	assert.deepEqual(JSON.parse(after_.sent[0].text), JSON.parse(before.sent[0].text));
});

test("get balance goes out identically", async () => {
	const params = { operation: "getBalance" };
	const body = { credits: 42, low: false };
	const before = await drive(Old, [{ status: 200, body }], params);
	const after_ = await drive(New, [{ status: 200, body }], params);
	assert.deepEqual(wire(after_.sent), wire(before.sent));
	assert.deepEqual(after_.output[0][0].json, before.output[0][0].json);
});

test("an image upload sends the same field name and filename", async () => {
	const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
	const params = {
		operation: "lookupSlip",
		inputType: "image",
		binaryPropertyName: "data",
		clientReference: "",
	};
	const before = await drive(Old, [{ status: 200, body: FOUND }], params, { binary: jpeg });
	const after_ = await drive(New, [{ status: 200, body: FOUND }], params, { binary: jpeg });

	for (const r of [before.sent[0], after_.sent[0]]) {
		assert.match(r.headers["content-type"] ?? "", /multipart\/form-data/);
		assert.match(r.text, /name="image"/);
		assert.match(r.text, /filename="slip\.jpg"/);
	}
	assert.deepEqual(wire(after_.sent), wire(before.sent));
});

// 0.2.2 changed the sentence on purpose: 0.1.0 printed the API's own text, which
// is Thai, and n8n wants a verified node in English. The start of the message
// did not change, so a workflow matching on the status or the code keeps working.
test("the error message still starts with the same status and code", async () => {
	const reply = {
		status: 422,
		requestId: "req_abc",
		body: { title: "Unprocessable Entity", detail: "Not a slip", code: "INVALID_QR" },
	};
	const before = await drive(Old, [reply], QR, { continueOnFail: true });
	const after_ = await drive(New, [reply], QR, { continueOnFail: true });

	assert.equal(before.output[0][0].json.error, "422 INVALID_QR: Not a slip");
	assert.equal(after_.output[0][0].json.error, "422 INVALID_QR: Invalid QR.");
});

test("0.1.1 adds code, status and request_id and removes nothing", async () => {
	const reply = {
		status: 422,
		requestId: "req_abc",
		body: { title: "Unprocessable Entity", detail: "Not a slip", code: "INVALID_QR" },
	};
	const before = await drive(Old, [reply], QR, { continueOnFail: true });
	const after_ = await drive(New, [reply], QR, { continueOnFail: true });

	for (const key of Object.keys(before.output[0][0].json)) {
		assert.ok(key in after_.output[0][0].json, `0.1.0 reported "${key}" and 0.1.1 must still report it`);
	}
	assert.equal(after_.output[0][0].json.code, "INVALID_QR");
	assert.equal(after_.output[0][0].json.status, 422);
	assert.equal(after_.output[0][0].json.request_id, "req_abc");
});

test("a retried lookup is charged once by both, under the same key", async () => {
	const replies = [{ status: 429, retryAfter: 0, body: { title: "Too Many Requests" } }, { status: 200, body: FOUND }];
	for (const [name, NodeClass] of [
		["0.1.0", Old],
		["0.1.1", New],
	]) {
		const { sent } = await drive(NodeClass, replies, QR);
		assert.equal(sent.length, 2, `${name} retried once`);
		assert.equal(
			sent[0].headers["idempotency-key"],
			sent[1].headers["idempotency-key"],
			`${name}: the retry must reuse the key, or the lookup is charged twice`,
		);
	}
});

test("the one header that does change is User-Agent, and it names this package", async () => {
	const before = await drive(Old, [{ status: 200, body: FOUND }], QR);
	const after_ = await drive(New, [{ status: 200, body: FOUND }], QR);

	// Stated rather than skipped. 0.1.0 reached the API through the bundled SDK,
	// so it identified itself as the SDK. 0.1.1 calls the API directly and says
	// so. Checkslip support reads this header to tell which client a request came
	// from, and "a node pretending to be the SDK" is the worse of the two.
	assert.match(before.sent[0].headers["user-agent"], /^checkslip-js\//);
	assert.match(after_.sent[0].headers["user-agent"], /^n8n-nodes-checkslip\//);
	assert.notEqual(after_.sent[0].headers["user-agent"], before.sent[0].headers["user-agent"]);
});
