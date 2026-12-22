// Runs a failing lookup in a real n8n, once per On Error setting, and checks
// where the item comes out and what it still carries.
//
// The unit tests cannot see this. n8n decides which output a failed item takes,
// and rewrites its json, after the node has returned. From 0.2.0 to 0.2.1 that
// sent failed lookups out of Success under "Continue (using error output)",
// where an IF on `outcome` read them as not found. This also turns red if a new
// n8n changes how it treats a failed item.
//
// It needs an n8n already started, with this package installed, and talks to a
// mock API on this machine, never to Checkslip. N8N_BIN is the n8n command.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const N8N = process.env.N8N_URL ?? "http://127.0.0.1:5678";
const [bin, ...binArgs] = (process.env.N8N_BIN ?? "npx --yes n8n@latest").split(" ");
const THAI = /[\u0E00-\u0E7F]/;
const MODES = ["stopWorkflow", "continueRegularOutput", "continueErrorOutput"];

const api = createServer((req, res) => {
	req.resume();
	res.writeHead(422, { "content-type": "application/problem+json", "x-request-id": "req_abc" });
	res.end(JSON.stringify({ title: "อ่าน QR ไม่ได้", detail: "ไม่มี QR ของสลิป", status: 422, code: "INVALID_QR" }));
});
await new Promise((r) => api.listen(0, "127.0.0.1", r));
const dir = mkdtempSync(path.join(tmpdir(), "checkslip-on-error-"));

// A second n8n process needs its own task broker port beside the running one.
const env = (port) => ({ ...process.env, N8N_RUNNERS_BROKER_PORT: String(port), N8N_DIAGNOSTICS_ENABLED: "false" });
const n8n = (port, ...args) =>
	promisify(execFile)(bin, [...binArgs, ...args], { env: env(port), maxBuffer: 5e7 }).then(
		(r) => r.stdout,
		(e) => `${e.stdout ?? ""}${e.stderr ?? ""}`,
	);

try {
	for (let i = 0; ; i++) {
		const ready = await fetch(`${N8N}/rest/settings`).then((r) => r.ok && r.text(), () => "");
		if (ready && ready.startsWith("{")) break;
		assert.ok(i < 120, "n8n did not become ready");
		await new Promise((r) => setTimeout(r, 1000));
	}
	const owner = await fetch(`${N8N}/rest/owner/setup`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ email: "ci@example.com", firstName: "C", lastName: "I", password: "Passw0rd1x" }),
	});
	assert.equal(owner.status, 200, "n8n owner setup");

	const baseUrl = `http://127.0.0.1:${api.address().port}`;
	const at = { type: "main", index: 0 };
	writeFileSync(
		path.join(dir, "c.json"),
		JSON.stringify([{ id: "cr1", name: "k", type: "checkslipApi", data: { apiKey: "csk_test", baseUrl } }]),
	);
	writeFileSync(
		path.join(dir, "w.json"),
		JSON.stringify(
			MODES.map((onError) => ({
				id: onError,
				name: onError,
				active: false,
				settings: {},
				nodes: [
					{ id: "1", name: "Start", type: "n8n-nodes-base.manualTrigger", typeVersion: 1, position: [0, 0], parameters: {} },
					{
						id: "2",
						name: "Checkslip",
						type: "n8n-nodes-checkslip.checkslip",
						typeVersion: 1,
						position: [200, 0],
						onError,
						parameters: { operation: "lookupSlip", inputType: "qr", qr: "not a slip" },
						credentials: { checkslipApi: { id: "cr1", name: "k" } },
					},
				],
				connections: { Start: { main: [[{ node: "Checkslip", ...at }]] } },
			})),
		),
	);
	await n8n(5699, "import:credentials", `--input=${path.join(dir, "c.json")}`);
	await n8n(5699, "import:workflow", `--input=${path.join(dir, "w.json")}`);

	const MESSAGE = "422 INVALID_QR: Invalid QR.";
	const FULL = { error: MESSAGE, code: "INVALID_QR", status: 422, request_id: "req_abc" };
	let failed = 0;
	for (const [i, mode] of MODES.entries()) {
		const printed = await n8n(5700 + i, "execute", `--id=${mode}`, "--rawOutput");
		try {
			assert.doesNotMatch(printed, THAI, "n8n must show English only");
			if (mode === "stopWorkflow") {
				assert.ok(printed.includes(MESSAGE), "the run stops and shows the message");
				assert.ok(printed.includes("Request id: req_abc."), "and the request id");
			} else {
				const run = JSON.parse(printed.slice(printed.indexOf("{"))).data.resultData.runData.Checkslip[0];
				const [success, error = []] = run.data.main.map((items) => (items ?? []).map((item) => item.json));
				if (mode === "continueRegularOutput") {
					assert.deepEqual({ success, error }, { success: [FULL], error: [] });
				} else {
					// n8n may keep only `error` here, so the rest is not asserted.
					assert.deepEqual([success.length, error.length], [0, 1], "a failed lookup must not leave through Success");
					assert.equal(error[0].error, MESSAGE);
				}
			}
			console.log(`ok    ${mode}`);
		} catch (e) {
			failed++;
			console.log(`::error::On Error = ${mode}: ${e.message}`);
			console.log(printed.slice(0, 1500));
		}
	}
	process.exitCode = failed ? 1 : 0;
} finally {
	api.close();
	rmSync(dir, { recursive: true });
}
