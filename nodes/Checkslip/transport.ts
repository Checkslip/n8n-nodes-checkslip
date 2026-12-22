/**
 * Talks to the Checkslip API through n8n's own authenticated HTTP helper.
 *
 * This file replaces the bundled `@checkslip/sdk`, which a verified community
 * node may not ship: the no-runtime-dependencies rule forces the SDK to be
 * inlined, and then n8n's scanner lints the SDK's source as if it were ours.
 * The SDK reaches for `globalThis`, `setTimeout` and `process.env`, all of
 * which n8n forbids. Nothing about the SDK is wrong; it is simply written for
 * a runtime n8n does not offer.
 *
 * The behaviour below is a deliberate copy of what the SDK did for the two
 * calls this node makes. Where a value is reproduced rather than chosen, the
 * comment says so, because changing one silently would change what a workflow
 * sees.
 */

import { randomUUID } from 'node:crypto';
import {
	type IDataObject,
	type IExecuteFunctions,
	type IHttpRequestMethods,
	type JsonObject,
	NodeApiError,
	sleep,
} from 'n8n-workflow';

/** Copied from the SDK's DEFAULT_TIMEOUT_MS. */
const TIMEOUT_MS = 30_000;
/** Copied from the SDK's DEFAULT_MAX_RETRIES: 2 retries, so 3 attempts at most. */
const MAX_RETRIES = 2;
/** Copied from the SDK: a longer Retry-After is surfaced instead of waited out. */
const MAX_RETRY_AFTER_SECONDS = 60;
const INITIAL_DELAY_MS = 500;
const MAX_DELAY_MS = 8_000;

const CREDENTIAL = 'checkslipApi';

export interface ApiFailure {
	/** The SDK's message format, reproduced exactly. */
	message: string;
	status: number | undefined;
	code: string | undefined;
	requestId: string | undefined;
	problem: JsonObject | undefined;
	/** True when the request never reached a response: network failure or timeout. */
	transport: boolean;
}

/**
 * The failure detail, carried on the thrown NodeApiError.
 *
 * n8n's `require-node-api-error` rule refuses a node that throws anything but
 * NodeApiError or NodeOperationError, so there is no error class of our own to
 * catch. The detail rides along under this symbol instead, and `failureOf`
 * reads it back for the continueOnFail branch, which reports `code`, `status`
 * and `request_id` beside the message.
 */
const FAILURE = Symbol.for('checkslip.apiFailure');

interface CarriesFailure {
	[FAILURE]?: ApiFailure;
}

/** The API detail behind a thrown error, or undefined if it came from elsewhere. */
export function failureOf(error: unknown): ApiFailure | undefined {
	if (error === null || typeof error !== 'object') return undefined;
	return (error as CarriesFailure)[FAILURE];
}

/**
 * Builds the NodeApiError for a failure, with the SDK's message preserved
 * byte for byte so a workflow that matches on the text keeps working.
 */
function apiError(
	context: IExecuteFunctions,
	failure: ApiFailure,
	itemIndex: number | undefined,
): NodeApiError {
	const error = new NodeApiError(context.getNode(), (failure.problem ?? {}) as JsonObject, {
		message: failure.message,
		...(itemIndex === undefined ? {} : { itemIndex }),
		...(failure.status === undefined ? {} : { httpCode: String(failure.status) }),
	});
	(error as NodeApiError & CarriesFailure)[FAILURE] = failure;
	return error;
}

/**
 * Exponential backoff with jitter: a random delay between half and all of
 * 0.5s, 1s, 2s, ... capped at 8s. Copied from the SDK's `backoff`.
 *
 * `randomInt` is not used here: this picks a millisecond delay, not a secret,
 * and `Math.random` is not a restricted global.
 */
export function backoff(attempt: number): number {
	const base = Math.min(MAX_DELAY_MS, INITIAL_DELAY_MS * 2 ** attempt);
	return base / 2 + Math.random() * (base / 2);
}

/** Parses Retry-After as seconds or an HTTP date. Copied from the SDK. */
export function parseRetryAfter(value: string | null | undefined): number | undefined {
	if (value === null || value === undefined || value.trim() === '') return undefined;
	const trimmed = value.trim();
	if (/^\d+$/.test(trimmed)) return Number(trimmed);
	const date = Date.parse(trimmed);
	if (Number.isNaN(date)) return undefined;
	return Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

/** Guesses JPEG, PNG or WebP from the first bytes. Copied from the SDK. */
export function sniffImageType(bytes: Uint8Array): string {
	const b = (i: number) => bytes[i] ?? -1;
	if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg';
	if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'image/png';
	if (
		b(0) === 0x52 &&
		b(1) === 0x49 &&
		b(2) === 0x46 &&
		b(3) === 0x46 &&
		b(8) === 0x57 &&
		b(9) === 0x45 &&
		b(10) === 0x42 &&
		b(11) === 0x50
	) {
		return 'image/webp';
	}
	return 'application/octet-stream';
}

/** Copied from the SDK's `extensionFor`. */
export function extensionFor(type: string): string {
	switch (type) {
		case 'image/jpeg':
			return '.jpg';
		case 'image/png':
			return '.png';
		case 'image/webp':
			return '.webp';
		default:
			return '';
	}
}

function headerValue(headers: unknown, name: string): string | undefined {
	if (headers === null || typeof headers !== 'object') return undefined;
	const bag = headers as Record<string, unknown>;
	const direct = bag[name] ?? bag[name.toLowerCase()];
	const value = Array.isArray(direct) ? direct[0] : direct;
	return typeof value === 'string' ? value : undefined;
}

/**
 * Builds the SDK's error message for a response, byte for byte:
 * `status[ CODE][: detail]`, where detail falls back to the problem title,
 * then the first 200 characters of the body, then the status text.
 */
function failureFromResponse(status: number, statusText: string, raw: string, headers: unknown): ApiFailure {
	let problem: JsonObject | undefined;
	try {
		const parsed: unknown = raw === '' ? undefined : JSON.parse(raw);
		if (parsed !== null && typeof parsed === 'object') problem = parsed as JsonObject;
	} catch {
		// Not JSON. The text still carries the message, as in the SDK.
	}
	const code = typeof problem?.code === 'string' ? problem.code : undefined;
	const detail = typeof problem?.detail === 'string' ? problem.detail : undefined;
	const title = typeof problem?.title === 'string' ? problem.title : undefined;
	const summary = detail ?? title ?? (raw.slice(0, 200) || statusText);
	return {
		message: `${status}${code ? ` ${code}` : ''}${summary ? `: ${summary}` : ''}`,
		status,
		code,
		requestId: headerValue(headers, 'x-request-id'),
		problem,
		transport: false,
	};
}

/**
 * Decides whether to retry and how long to wait. Returns undefined to throw.
 * Copied from the SDK's `retryDelay`, including which statuses are safe.
 *
 * `retryable` is always true for this node's calls: the lookup carries an
 * Idempotency-Key and the balance read is a GET.
 */
function retryDelay(failure: ApiFailure, retryAfterHeader: string | undefined, attempt: number): number | undefined {
	if (attempt >= MAX_RETRIES) return undefined;
	const status = failure.status ?? 0;
	const safe =
		status === 429 ||
		(status === 409 && failure.code === 'IDEMPOTENCY_IN_FLIGHT') ||
		status === 408 ||
		status >= 500;
	if (!safe) return undefined;
	const retryAfter = parseRetryAfter(retryAfterHeader);
	if (retryAfter !== undefined) {
		if (retryAfter > MAX_RETRY_AFTER_SECONDS) return undefined;
		return retryAfter * 1000;
	}
	return backoff(attempt);
}

export interface CheckslipRequest {
	/** The item this request belongs to, so a thrown error points at it. */
	itemIndex?: number;
	method: IHttpRequestMethods;
	path: string;
	baseUrl: string;
	/** JSON body. Ignored when `form` is given. */
	body?: IDataObject;
	/** Rebuilt on every attempt, as the SDK did, because a body may be consumed. */
	form?: () => FormData;
	/**
	 * When true an Idempotency-Key is generated once and reused by every
	 * attempt, so a retry cannot be charged twice. The SDK did this for
	 * `slips.lookup` through `idempotency: "auto"`.
	 */
	idempotency: boolean;
}

/**
 * Sends one request, retrying on the same conditions the SDK retried on, and
 * returns the parsed JSON body.
 *
 * Authentication is left entirely to n8n: the credential's `authenticate`
 * block adds the bearer header, so no key is read or assembled here.
 */
export async function checkslipRequest(
	context: IExecuteFunctions,
	req: CheckslipRequest,
): Promise<unknown> {
	// Generated once per call to this function, which is once per item, and so
	// outside the attempt loop: exactly as the SDK does. A key regenerated per
	// attempt would let a retried lookup be charged twice. Ten items means ten
	// keys, which is right: they are ten different lookups.
	const idempotencyKey = req.idempotency ? randomUUID() : undefined;

	for (let attempt = 0; ; attempt++) {
		const headers: IDataObject = {
			Accept: 'application/json, application/problem+json',
			'User-Agent': `n8n-nodes-checkslip/${PACKAGE_VERSION}`,
		};
		if (idempotencyKey !== undefined) headers['Idempotency-Key'] = idempotencyKey;

		let body: FormData | IDataObject | undefined;
		if (req.form) {
			body = req.form();
		} else if (req.body !== undefined) {
			body = req.body;
			headers['Content-Type'] = 'application/json';
		}

		let response: { body?: unknown; statusCode?: number; statusMessage?: string; headers?: unknown };
		try {
			response = (await context.helpers.httpRequestWithAuthentication.call(context, CREDENTIAL, {
				method: req.method,
				baseURL: req.baseUrl,
				url: req.path,
				headers,
				...(body === undefined ? {} : { body }),
				timeout: TIMEOUT_MS,
				json: false,
				returnFullResponse: true,
				ignoreHttpStatusErrors: true,
			})) as typeof response;
		} catch (error) {
			// No response at all: a network failure, a refused connection or the
			// timeout above. The SDK retried these on a retryable request and
			// reported them with these two message shapes.
			const cause = error instanceof Error ? error.message : String(error);
			const timedOut = /timeout|ETIMEDOUT|ECONNABORTED/i.test(cause);
			const failure: ApiFailure = {
				message: timedOut
					? `Request timed out after ${TIMEOUT_MS} ms.`
					: `Request to ${req.method} ${req.path} failed: ${cause}`,
				status: undefined,
				code: undefined,
				requestId: undefined,
				problem: undefined,
				transport: true,
			};
			if (attempt < MAX_RETRIES) {
				await sleep(backoff(attempt));
				continue;
			}
			throw apiError(context, failure, req.itemIndex);
		}

		const status = response.statusCode ?? 0;
		const raw = typeof response.body === 'string' ? response.body : JSON.stringify(response.body ?? '');

		if (status >= 200 && status < 300) {
			if (status === 204 || raw === '') return undefined;
			try {
				return JSON.parse(raw);
			} catch {
				// The SDK would have thrown the JSON parse error as-is. Report it
				// as an API problem instead, so the item carries a usable message.
				throw apiError(context, {
					message: `${status}: the API returned a body that is not JSON`,
					status,
					code: undefined,
					requestId: headerValue(response.headers, 'x-request-id'),
					problem: undefined,
					transport: false,
				}, req.itemIndex);
			}
		}

		const failure = failureFromResponse(status, response.statusMessage ?? '', raw, response.headers);
		const delay = retryDelay(failure, headerValue(response.headers, 'retry-after'), attempt);
		if (delay !== undefined) {
			await sleep(delay);
			continue;
		}
		throw apiError(context, failure, req.itemIndex);
	}
}

/** Turns a transport failure into the error n8n expects a node to throw. */
/** Replaced at build time with the version in package.json. */
declare const PACKAGE_VERSION: string;
