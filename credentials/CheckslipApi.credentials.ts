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
				'The API key for your Checkslip account. "Get Balance" additionally needs a key with the credit:read or billing:read scope; a key that can only look up slips answers 403 on that operation.',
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

	// Reads the balance, the cheapest authenticated call that uses no credit.
	// A key without credit:read or billing:read returns 403 here, which is the
	// same answer the Get Balance operation would give, so the test tells the
	// user something true about their key rather than only that it exists.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/api/billing/balance',
			method: 'GET',
		},
	};
}
