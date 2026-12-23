// Runs lookups in a real n8n and checks which client_reference leaves the node.
//
// The unit tests cannot see this. n8n drops a saved parameter the node does not
// declare before the node runs, so a workflow saved with 0.2.2, where the field
// was at the top level, would stop sending its reference with no error.
//
// Runs after on-error.mjs, against the same n8n, and talks to a mock API on this
// machine, never to Checkslip. N8N_BIN is the n8n command.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const [bin, ...binArgs] = (process.env.N8N_BIN ?? "npx --yes n8n@latest").split(" ");
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);

// The mock answers each lookup with the reference it received, or null.
const api = createServer(async (req, res) => {
	const chunks = [];
	for await (const chunk of req) chunks.push(chunk);
	const text = Buffer.concat(chunks).toString("latin1");
	if (req.method === "GET") {
		res.writeHead(200, { "content-type": "image/jpeg" });
		return res.end(JPEG);
	}
	const isForm = (req.headers["content-type"] ?? "").startsWith("multipart/form-data");
	const got = isForm
		? /name="client_reference"\r\n\r\n([^\r]*)\r\n/.exec(text)?.[1]
		: JSON.parse(text).client_reference;
	res.writeHead(200, { "content-type": "application/json" });
	res.end(JSON.stringify({ outcome: "NOT_FOUND", form: isForm, got: got ?? null }));
});
await new Promise((r) => api.listen(0, "127.0.0.1", r));
const baseUrl = `http://127.0.0.1:${api.address().port}`;
const dir = mkdtempSync(path.join(tmpdir(), "checkslip-reference-"));

const n8n = (port, ...args) =>
	promisify(execFile)(bin, [...binArgs, ...args], {
		env: { ...process.env, N8N_RUNNERS_BROKER_PORT: String(port), N8N_DIAGNOSTICS_ENABLED: "false" },
		maxBuffer: 5e7,
	}).then(
		(r) => r.stdout,
		(e) => `${e.stdout ?? ""}${e.stderr ?? ""}`,
	);

// [name, the saved parameters, the reference that must be sent]
const CASES = [
	["saved by 0.2.2", { clientReference: "order-1" }, "order-1"],
	["saved by 0.2.2, expression", { clientReference: "={{ 'order-' + 2 }}" }, "order-2"],
	["saved by 0.2.2, empty", {}, null],
	["new field", { additionalFields: { clientReference: "order-3" } }, "order-3"],
	["new field, not added", { additionalFields: {} }, null],
	["both, new wins", { clientReference: "old", additionalFields: { clientReference: "order-4" } }, "order-4"],
	["both, new left empty", { clientReference: "old", additionalFields: { clientReference: "" } }, null],
].flatMap(([name, fields, expected]) => [
	{ name: `qr: ${name}`, fields: { inputType: "qr", qr: "q", ...fields }, expected, from: "Start" },
	{ name: `image: ${name}`, fields: { inputType: "image", ...fields }, expected, from: "Get image" },
]);

try {
	const to = (from) =>
		CASES.filter((c) => c.from === from).map((c) => ({ node: c.name, type: "main", index: 0 }));
	writeFileSync(
		path.join(dir, "c.json"),
		JSON.stringify([{ id: "cr2", name: "k2", type: "checkslipApi", data: { apiKey: "csk_test", baseUrl } }]),
	);
	writeFileSync(
		path.join(dir, "w.json"),
		JSON.stringify([
			{
				id: "clientReference",
				name: "client reference",
				active: false,
				settings: {},
				nodes: [
					{ id: "s", name: "Start", type: "n8n-nodes-base.manualTrigger", typeVersion: 1, position: [0, 0], parameters: {} },
					{
						id: "g",
						name: "Get image",
						type: "n8n-nodes-base.httpRequest",
						typeVersion: 4.2,
						position: [200, 0],
						parameters: { url: `${baseUrl}/slip.jpg`, options: { response: { response: { responseFormat: "file" } } } },
					},
					...CASES.map((c, i) => ({
						id: `c${i}`,
						name: c.name,
						type: "n8n-nodes-checkslip.checkslip",
						typeVersion: 1,
						position: [400, i * 100],
						// `operation` and `inputType: qr` are defaults, which n8n leaves out
						// when it saves, so they are left out here for half of the cases.
						parameters: c.from === "Start" ? { ...c.fields, inputType: undefined } : c.fields,
						credentials: { checkslipApi: { id: "cr2", name: "k2" } },
					})),
				],
				connections: {
					Start: { main: [[{ node: "Get image", type: "main", index: 0 }, ...to("Start")]] },
					"Get image": { main: [to("Get image")] },
				},
			},
		]),
	);
	await n8n(5709, "import:credentials", `--input=${path.join(dir, "c.json")}`);
	await n8n(5709, "import:workflow", `--input=${path.join(dir, "w.json")}`);
	const printed = await n8n(5710, "execute", "--id=clientReference", "--rawOutput");
	let runData;
	try {
		({ runData } = JSON.parse(printed.slice(printed.indexOf("{"))).data.resultData);
	} catch {
		assert.fail(`n8n printed no run: ${printed.slice(0, 1500)}`);
	}
	let failed = 0;
	for (const c of CASES) {
		try {
			const json = runData[c.name]?.[0]?.data?.main?.[0]?.[0]?.json;
			assert.deepEqual(json, { outcome: "NOT_FOUND", form: c.from !== "Start", got: c.expected });
			console.log(`ok    ${c.name} -> ${c.expected}`);
		} catch (e) {
			failed++;
			console.log(`::error::${c.name}: ${e.message}`);
		}
	}
	process.exitCode = failed ? 1 : 0;
} finally {
	api.close();
	rmSync(dir, { recursive: true });
}
