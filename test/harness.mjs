// A mock Checkslip API and a stand-in for n8n's execute context.
//
// The requests go over real HTTP to a local server, so what the node puts on
// the wire is what the test reads back: method, path, headers, body. Faking
// the helper's return value instead would leave the request shape unproven,
// and the request shape is what must not change between 0.1.0 and 0.1.1.

import { createServer } from "node:http";
import { createRequire } from "node:module";

// n8n-workflow's ESM build imports its own files without extensions, so an
// `import` of it fails under Node's ESM resolver. The node ships CommonJS and
// n8n loads it as CommonJS, so require is both what works and what is true to
// how this code runs.
const require = createRequire(import.meta.url);
const { NodeApiError } = require("n8n-workflow");

/** Starts a server that answers from a queue of replies, recording every request. */
export async function mockApi(replies) {
	const seen = [];
	const queue = [...replies];
	const server = createServer((req, res) => {
		const chunks = [];
		req.on("data", (c) => chunks.push(c));
		req.on("end", async () => {
			const body = Buffer.concat(chunks);
			seen.push({
				method: req.method,
				path: req.url,
				headers: { ...req.headers },
				body,
				text: body.toString("utf8"),
			});
			const reply = queue.length > 1 ? queue.shift() : queue[0];
			if (reply.hang) return; // never answers: for the timeout case
			const payload = typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body ?? {});
			res.writeHead(reply.status, {
				"content-type": reply.contentType ?? "application/json",
				"x-request-id": reply.requestId ?? "req_test",
				...(reply.retryAfter === undefined ? {} : { "retry-after": String(reply.retryAfter) }),
			});
			res.end(payload);
		});
	});
	await new Promise((r) => server.listen(0, "127.0.0.1", r));
	const { port } = server.address();
	return {
		baseUrl: `http://127.0.0.1:${port}`,
		seen,
		close: () => new Promise((r) => server.close(r)),
	};
}

/**
 * n8n's httpRequestWithAuthentication, as far as this node uses it. The bearer
 * header is added here because that is where n8n adds it: from the credential,
 * never from node code.
 */
async function httpRequestWithAuthentication(apiKey, options) {
	const url = `${options.baseURL ?? ""}${options.url ?? ""}`;

	// Header names are case-insensitive, and a real client treats them that way.
	// Keeping a plain object with both "Content-Type" and "content-type" in it
	// made fetch send "application/json, application/json", which looked like a
	// difference between the two nodes and was this harness's own doing.
	const headers = new Headers();
	for (const [k, v] of Object.entries(options.headers ?? {})) headers.set(k, String(v));
	headers.set("Authorization", `Bearer ${apiKey}`);

	let body;
	if (options.body instanceof FormData) body = options.body;
	else if (options.body !== undefined) {
		body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
		if (!headers.has("content-type")) headers.set("content-type", "application/json");
	}

	const controller = new AbortController();
	const timer = options.timeout ? setTimeout(() => controller.abort(), options.timeout) : undefined;
	let response;
	try {
		response = await fetch(url, { method: options.method, headers, body, signal: controller.signal });
	} finally {
		if (timer) clearTimeout(timer);
	}

	const text = await response.text();
	if (!options.ignoreHttpStatusErrors && !response.ok) {
		const error = new Error(`${response.status} - ${text}`);
		error.statusCode = response.status;
		throw error;
	}
	if (!options.returnFullResponse) return options.json === false ? text : JSON.parse(text || "{}");
	return {
		statusCode: response.status,
		statusMessage: response.statusText,
		headers: Object.fromEntries(response.headers.entries()),
		body: options.json === false ? text : text,
	};
}

/** A fake IExecuteFunctions carrying one item's parameters. */
export function context({ baseUrl, params, items = [{ json: {} }], continueOnFail = false, onError, binary }) {
	const calls = [];
	return {
		calls,
		getInputData: () => items,
		getCredentials: async () => ({ apiKey: "test-key", baseUrl }),
		getNodeParameter(name, _i, fallback) {
			if (name in params) return params[name];
			if (fallback !== undefined) return fallback;
			throw new Error(`test harness: no parameter "${name}"`);
		},
		continueOnFail: () => continueOnFail,
		getNode: () => ({ name: "Checkslip", type: "n8n-nodes-checkslip.checkslip", typeVersion: 1, onError }),
		helpers: {
			assertBinaryData: () => {
				if (!binary) throw new Error("no binary data");
				return { mimeType: "image/jpeg" };
			},
			getBinaryDataBuffer: async () => binary,
			httpRequest: async (options) => {
				calls.push(options);
				return httpRequestWithAuthentication("test-key", options);
			},
			httpRequestWithAuthentication: async (_credential, options) => {
				calls.push(options);
				return httpRequestWithAuthentication("test-key", options);
			},
		},
	};
}

export { NodeApiError };
