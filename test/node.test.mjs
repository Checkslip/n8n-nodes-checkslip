// These run against the BUILT files, because that is what n8n loads. Testing
// the TypeScript source would leave the bundling step unproven, and bundling is
// where this package's one unusual constraint lives.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "..");

const { Checkslip } = require(path.join(root, "dist/nodes/Checkslip/Checkslip.node.js"));
const { CheckslipApi } = require(path.join(root, "dist/credentials/CheckslipApi.credentials.js"));

const description = new Checkslip().description;
const credential = new CheckslipApi();

/** Every string a user can read, from anywhere in an object tree. */
function userFacingStrings(value, out = []) {
	if (typeof value === "string") out.push(value);
	else if (Array.isArray(value)) for (const v of value) userFacingStrings(v, out);
	else if (value && typeof value === "object") for (const v of Object.values(value)) userFacingStrings(v, out);
	return out;
}

const nodeStrings = userFacingStrings(description);
const credentialStrings = userFacingStrings(credential.properties).concat([
	credential.displayName,
	credential.documentationUrl,
]);
const allStrings = nodeStrings.concat(credentialStrings);

test("the node loads and declares the two operations in the order", () => {
	assert.equal(description.name, "checkslip");
	const operation = description.properties.find((p) => p.name === "operation");
	assert.ok(operation, "there is an operation parameter");
	assert.deepEqual(
		operation.options.map((o) => o.value),
		["lookupSlip", "getBalance"],
	);
});

test("the node asks for the Checkslip credential", () => {
	assert.deepEqual(description.credentials, [{ name: "checkslipApi", required: true }]);
	assert.equal(credential.name, "checkslipApi");
});

test("no outcome word is offered as a fixed choice", () => {
	// The contract makes `outcome` an open set and binds callers to treat an
	// unknown word as not FOUND. A dropdown of outcome words would freeze the
	// set into the node and quietly go stale the day a word is added.
	for (const property of description.properties) {
		for (const option of property.options ?? []) {
			assert.ok(
				!["FOUND", "NOT_FOUND", "DUPLICATE", "PENDING"].includes(String(option.value)),
				`${property.name} offers the outcome word ${option.value} as a fixed choice`,
			);
		}
	}
});

// The claim words this product does not use about a slip, as stems. They are
// written as stems and never spelled out in full anywhere in this file on
// purpose: the monorepo wording gate reads this tree too, and §51 bans some of
// them in every context, so a test that spelled them out would itself be the
// thing it is checking for. It blocked on exactly that before this was changed.
const CLAIM_STEMS = ["verif", "certif", "genuin", "authentic"];
const claimWording = new RegExp(`\\b(${CLAIM_STEMS.join("|")})\\w*\\b`, "i");

test("no string a user reads makes a claim about the slip itself", () => {
	const offenders = allStrings.filter((s) => claimWording.test(s));
	assert.deepEqual(offenders, [], `claim wording in: ${JSON.stringify(offenders)}`);

	// Control, derived from the same data rather than from a sentence typed out
	// here: without it the empty list above would say nothing about the strings,
	// only that the pattern never matches anything.
	for (const stem of CLAIM_STEMS) {
		assert.ok(claimWording.test(`${stem}ed`), `the matcher fires on ${stem}`);
	}
	assert.ok(!claimWording.test("Look up the transfer behind a slip"), "the matcher is not indiscriminate");
});

test("the credential says which scope the balance operation needs", () => {
	const apiKey = credential.properties.find((p) => p.name === "apiKey");
	assert.match(apiKey.description, /credit:read/);
	assert.match(apiKey.description, /billing:read/);
});

test("the node and the credential point at checkslip.com", () => {
	assert.ok(
		allStrings.some((s) => s.includes("https://checkslip.com")),
		"a checkslip.com link is present",
	);
});

test("the slip image is read from binary data rather than a pasted string", () => {
	const binary = description.properties.find((p) => p.name === "binaryPropertyName");
	assert.ok(binary, "there is a binary field parameter");
	assert.equal(binary.default, "data");
});

test("the credential test asks a path that needs no permission, and always sends the key", () => {
	// The balance path answers 403 to a key that can only look up slips, which
	// showed a working key as red. The scopes path answers 200 with no key at all,
	// so a test that dropped the header would pass for everyone.
	assert.equal(credential.test.request.url, "/api/api-keys/scopes");
	assert.equal(credential.test.request.method, "GET");
	assert.equal(credential.test.request.ignoreHttpStatusErrors, undefined);
	const rules = Object.fromEntries(credential.test.rules.map((r) => [r.properties.value, r.properties.message]));
	assert.match(rules[403], /may be suspended, or something between/, "a proxy or Cloudflare answers 403 too");
	assert.match(rules[429], /try again later/, "a 429 has two causes, so the message blames neither");
	assert.match(credential.authenticate.properties.headers.Authorization, /^=Bearer \{\{/);
});
