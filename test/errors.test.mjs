// n8n shows a verified node in English only, error messages included, and the
// API answers in Thai whatever Accept-Language says. So the node writes its own
// sentence per code and prints nothing the API worded. These tests look at every
// place the text could surface: the item, and the whole thrown error.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import { inspect } from "node:util";
import { context, mockApi } from "./harness.mjs";

const { Checkslip } = createRequire(import.meta.url)("../dist/nodes/Checkslip/Checkslip.node.js");
const node = new Checkslip();
const run = (ctx) => node.execute.call(ctx);
const servers = [];
const api = async (replies) => {
	const s = await mockApi(replies);
	servers.push(s);
	return s;
};
after(() => Promise.all(servers.map((s) => s.close())));

const THAI = /[\u0E00-\u0E7F]/;
const QR = { operation: "lookupSlip", inputType: "qr", qr: "q", clientReference: "" };

const problem = (status, code) => ({
	status,
	requestId: "req_abc",
	body: {
		type: "https://checkslip.com/problems/x",
		title: "ยืนยันตัวตนไม่สำเร็จ",
		detail: "ข้อความภาษาไทยจาก API",
		status,
		...(code ? { code } : {}),
		errors: [{ pointer: "/qr", code: "X", detail: "ค่านี้ไม่ถูกต้อง" }],
	},
});

/** Every string the error can show: own properties, hidden ones, cause and JSON. */
const everything = (error) =>
	inspect(error, { depth: 12, showHidden: true, maxStringLength: null }) + JSON.stringify(error) + String(error.stack);

async function fail(reply) {
	const s = await api([reply]);
	const params = { baseUrl: s.baseUrl, params: QR };
	let thrown;
	await assert.rejects(run(context(params)), (error) => {
		thrown = error;
		return true;
	});
	const s2 = await api([reply]);
	const out = await run(context({ baseUrl: s2.baseUrl, params: QR, continueOnFail: true }));
	return { thrown, item: out[0][0].json };
}

const CASES = [
	["a known code", problem(401, "UNAUTHENTICATED"), "UNAUTHENTICATED", /^401 UNAUTHENTICATED: Authentication failed\.$/],
	["a code this version does not know", problem(422, "SOMETHING_NEW"), "SOMETHING_NEW", /^422 SOMETHING_NEW: This request could not be completed\.$/],
	["no code at all", problem(422), null, /^422: This request could not be completed\.$/],
	["a code that is not a code", problem(422, "รหัสผิด"), null, /^422: This request could not be completed\.$/],
	["a body that is not JSON", { status: 422, requestId: "req_abc", body: "<h1>ระบบขัดข้อง</h1>" }, null, /^422: This request could not be completed\.$/],
];

for (const [name, reply, code, message] of CASES) {
	test(`no Thai reaches the output for ${name}`, async () => {
		const { thrown, item } = await fail(reply);
		assert.doesNotMatch(everything(thrown), THAI);
		assert.doesNotMatch(JSON.stringify(item), THAI);
		assert.match(thrown.message, message);
		assert.equal(item.error, thrown.message, "the item carries the same text as the error");
		assert.equal(item.code, code);
		assert.equal(item.status, reply.status);
		assert.equal(item.request_id, "req_abc");
		assert.match(thrown.description, / Request id: req_abc\.$/, "a stopped workflow shows the request id nowhere else");
	});
}

test("the Thai detector itself works", () => {
	assert.match(everything(Object.assign(new Error("x"), { context: { data: "ไทย" } })), THAI);
});
