import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class CheckslipApi implements ICredentialType {
	name = 'checkslipApi';

	displayName = 'Checkslip API';

	// n8n's icon-validation and cred-class-field-icon-missing rules both require
	// this; without it the credential shows a generic placeholder in the list.
	// Byte copies of the official brand marks, the same two files the node uses.
	icon = { light: 'file:checkslip.png', dark: 'file:checkslip.dark.png' } as const;

	// A real URL, not a slug into n8n's own docs: a community node has no page
	// there, and n8n renders this as the Docs link in the credential dialog. The
	// n8n-nodes-base rule that wanted a slug is off in @n8n/node-cli's config, so
	// the disable directive this used to carry is gone; its autofix would have
	// rewritten the URL to `httpsCheckslipComEnDocs` and shipped a dead link.
	documentationUrl = 'https://checkslip.com/en/docs';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'The API key for your Checkslip account. "Get Balance" needs a key with the credit:read or billing:read scope; a key that can only look up slips answers 403 on that operation.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.checkslip.com',
			description: 'Change this only if Checkslip gave you a different host',
		},
	];

	// Sends the key the way the API expects it, so the credential test below and
	// every node request authenticate identically.
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	// The question is whether the key works, whatever it is allowed to do. This
	// path needs no permission, but the API checks any key it is sent before it
	// looks at the path: a working key gets 200, a bad one 401, and the key of
	// a suspended account 403. It uses no credit. The balance path was wrong here, because a
	// key that can only look up slips answers 403 there and showed red.
	//
	// With no key at all this path also answers 200, so the Authorization header
	// must always be sent. `authenticate` above sends it even when the field is
	// empty, and an empty key gets 401.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/api/api-keys/scopes',
			method: 'GET',
		},
		// n8n shows the bare status text for an error without a rule, which is
		// enough for a 401. A rule sees only the status, not the body, so each
		// message has to be true for every cause of that status:
		// - 403: a suspended account, or Cloudflare or a proxy on the way.
		// - 429: a bad key from an address that already sent several, or a good key
		//   over its rate limit.
		rules: [
			{
				type: 'responseCode',
				properties: {
					value: 403,
					message:
						'This request was refused. Your Checkslip account may be suspended, or something between n8n and Checkslip, such as a company proxy, may have blocked the request. Message the Checkslip team on LINE at @201rehgf and tell us the email you sign in with.',
				},
			},
			{
				type: 'responseCode',
				properties: {
					value: 429,
					message:
						'Checkslip got too many requests and did not finish this test. Check that you copied the whole key, then try again later.',
				},
			},
		],
	};
}
