/**
 * The English this node shows for each API error code.
 *
 * n8n requires a verified node to be in English only, error messages included.
 * The API words its errors in Thai and does not follow Accept-Language, so the
 * node never prints the API's own `title` or `detail`. The sentences come from
 * the English in Checkslip's API contracts, for the codes that Look Up Slip and
 * Get Balance can answer with. Advice an n8n user cannot follow, such as
 * resending the same Idempotency-Key, is left out: the node sets that header. Codes
 * that this node's own requests cannot cause get the general sentence.
 */
export interface ErrorText {
	/** What happened. Goes in the error message. */
	message: string;
	/** What to do. n8n shows it under the message. */
	description: string;
}

const NO_CREDIT_USED = 'Nothing was looked up and no credit was used.';

const TEXT: Record<string, ErrorText> = {
	VALIDATION_FAILED: {
		message: 'The request is invalid.',
		description: 'Check the values in this node, then try again. Sending the same values gives the same result.',
	},
	UNAUTHENTICATED: {
		message: 'Authentication failed.',
		description:
			'The API key is malformed, revoked, expired or unknown. Check the key in the Checkslip credential.',
	},
	FORBIDDEN: {
		message: 'Not allowed.',
		description:
			'The API key does not have the permission this operation needs. Look Up Slip needs slip:lookup. Get Balance needs credit:read or billing:read. Permissions on a key cannot be changed later, so create a new key.',
	},
	ACCOUNT_SUSPENDED: {
		message: 'Account suspended.',
		description:
			'Message the Checkslip team on LINE at @201rehgf and tell us the email you sign in with. Include the request id.',
	},
	NO_CREDIT: {
		message: 'Not enough credit.',
		description: `The account has no usable credit left. ${NO_CREDIT_USED} Top up at app.checkslip.com, then try again.`,
	},
	CREDIT_EXPIRED: {
		message: 'Credit expired.',
		description: `The account's credit has expired. ${NO_CREDIT_USED} Buy a new package at app.checkslip.com.`,
	},
	CAMPAIGN_DAILY_LIMIT: {
		message: "Today's campaign credits are used up.",
		description: `${NO_CREDIT_USED} Campaign credits work again from 00:00 Thailand time the next day. To keep going today, top up at app.checkslip.com.`,
	},
	INVALID_QR: {
		message: 'Invalid QR.',
		description:
			'There is no QR of a slip we can look up in what was sent. No credit was used. If you sent a QR for receiving money, send the slip shown after the transfer instead. If the QR is cut off, send an image with a clear QR or the QR text from the slip. A wallet slip that is not wallet-to-wallet is not looked up yet.',
	},
	// UNAVAILABLE and QR_TAMPERED say what a source is. If slips of a third kind of
	// source are ever looked up, both sentences need it.
	QR_TAMPERED: {
		message: 'QR mismatch.',
		description:
			'The QR content is not what the source issued. The source is the bank or wallet the slip came from. It was not asked and no credit was used. Ask the payer for the original slip from the app they paid from.',
	},
	TOO_OLD: {
		message: 'Too old.',
		description:
			"This slip is older than the look-back window for its sending bank. No lookup was made and no credit was used. Check this transfer with the bank directly, or look at the incoming transfers in your shop's account.",
	},
	MULTIPLE_SLIP_QR: {
		message: 'More than one slip QR in one image.',
		description: 'No credit was used. Crop the image to one slip, or send one slip per item.',
	},
	INVALID_FILE: {
		message: 'Unreadable file.',
		description:
			'The file is empty, broken, too large or not a supported image. No credit was used. Save the slip as a JPEG, PNG or WebP image and send it again.',
	},
	PAYLOAD_TOO_LARGE: {
		message: 'Payload too large.',
		description: 'The image is over 10 MB. Nothing was done. Send a smaller image.',
	},
	IDEMPOTENCY_IN_FLIGHT: {
		message: 'Original request still in progress.',
		description:
			'Checkslip is still working on this lookup. Check the result in your lookup history at app.checkslip.com before you look the slip up again.',
	},
	RATE_LIMITED: {
		message: 'Rate limit exceeded.',
		description:
			'There were too many requests. This one was not processed and no credit was used. Wait, then try again, and spread your requests out.',
	},
	TOO_MANY_NOT_FOUND: {
		message: 'Too many requests with a key that does not work.',
		description:
			'This request was not processed and no credit was used. Check the API key in the Checkslip credential, wait, then try again.',
	},
	CREDIT_UNAVAILABLE: {
		message: 'Cannot check or hold credits right now.',
		description: 'Nothing was looked up and no credit was used. Wait, then try again.',
	},
	UNAVAILABLE: {
		message: 'No definite answer from the source right now.',
		description:
			'The source is the bank or wallet that issued the slip. No credit was used. Wait, then look the slip up again. A transfer made moments ago may need more than one lookup.',
	},
	SERVICE_UNAVAILABLE: {
		message: 'Temporarily unavailable.',
		description: 'The request was not processed and no credit was used. Wait, then try again.',
	},
	GATEWAY_TIMEOUT: {
		message: 'The answer took too long.',
		description:
			'A slip lookup may still finish and use a credit. Check your lookup history at app.checkslip.com before you look the slip up again.',
	},
	MISDIRECTED_REQUEST: {
		message: 'Request sent to the wrong host.',
		description: 'Change the base URL in the Checkslip credential to https://api.checkslip.com.',
	},
	INTERNAL: {
		message: 'Internal error.',
		description:
			'Checkslip failed and no credit was used. Try again. If it keeps happening, contact the Checkslip team with the request id.',
	},
};

/** For a code this version does not know, and for an answer with no code. */
const GENERAL: ErrorText = {
	message: 'This request could not be completed.',
	description:
		'If this message shows a code, look it up at https://checkslip.com/en/docs/errors. If it keeps happening, contact the Checkslip team with the request id.',
};

/** When no answer came back, so nobody knows whether a lookup went through. */
export const NO_ANSWER =
	'No answer came back from Checkslip. A slip lookup may still have gone through and used a credit. Check the connection and your lookup history at app.checkslip.com before you look the slip up again.';

/**
 * The text for a code. The request id goes at the end of the description,
 * because a workflow that stops on the error shows it nowhere else.
 */
export function errorText(code: string | undefined, requestId: string | undefined): ErrorText {
	const text = code !== undefined && Object.hasOwn(TEXT, code) ? (TEXT[code] as ErrorText) : GENERAL;
	if (requestId === undefined || !/^[\w.-]+$/.test(requestId)) return text;
	return { message: text.message, description: `${text.description} Request id: ${requestId}.` };
}
