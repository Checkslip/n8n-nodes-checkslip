import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class CheckslipApi implements ICredentialType {
	name = 'checkslipApi';

	displayName = 'Checkslip API';

	// The lint rule behind this exception expects a slug into n8n's own docs,
	// which is right for a built-in node. A community node has no page there, so
	// the field holds the real documentation URL and n8n renders it as the Docs
	// link in the credential dialog. Its autofix rewrites the URL to
	// `httpsCheckslipComEnDocs`, which would ship a dead link.
	// eslint-disable-next-line n8n-nodes-base/cred-class-field-documentation-url-miscased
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
