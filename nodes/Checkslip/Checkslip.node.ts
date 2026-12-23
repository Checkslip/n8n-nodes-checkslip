import {
	type IDataObject,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	NodeConnectionTypes,
	type NodeApiError,
	NodeOperationError,
} from 'n8n-workflow';
import { checkslipRequest, extensionFor, failureOf, sniffImageType } from './transport';

export class Checkslip implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Checkslip',
		name: 'checkslip',
		icon: { light: 'file:checkslip.png', dark: 'file:checkslip.dark.png' },
		group: ['transform'],
		version: 1,
		// Was '={{$parameter["operation"]}}', which printed the raw value
		// "lookupSlip" on the canvas. This prints the same label as the dropdown.
		// The stored values are untouched: only what is displayed changes.
		subtitle: '={{ $parameter["operation"] === "getBalance" ? "Get Balance" : "Look Up Slip" }}',
		description:
			'Look up the transfer behind a Thai transfer slip with the Checkslip API (https://checkslip.com)',
		defaults: { name: 'Checkslip' },
		// n8n's node-usable-as-tool rule asks for this and says to set it true when
		// in doubt. It lets an AI Agent call the node; it changes no parameter and
		// no output for an ordinary workflow.
		usableAsTool: true,
		// NodeConnectionTypes.Main, not the string: n8n's node-connection-type-literal
		// rule requires the constant. Checked against the installed n8n-workflow,
		// NodeConnectionTypes.Main === 'main', so the wire value is unchanged. The
		// export that was renamed between versions is the SINGULAR NodeConnectionType,
		// which is absent here; the plural is the current one.
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'checkslipApi', required: true }],
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				default: 'lookupSlip',
				options: [
					{
						name: 'Look Up Slip',
						value: 'lookupSlip',
						description:
							'Ask the bank or wallet that holds the transfer whether it has the one on this slip',
						action: 'Look up a slip',
					},
					{
						name: 'Get Balance',
						value: 'getBalance',
						description:
							'Read the credit balance on the account, and whether it is running low',
						action: 'Get the credit balance',
					},
				],
			},
			{
				displayName: 'Send',
				name: 'inputType',
				type: 'options',
				default: 'qr',
				required: true,
				displayOptions: { show: { operation: ['lookupSlip'] } },
				options: [
					{
						name: 'QR Text',
						value: 'qr',
						description: 'The text read from the QR code on the slip',
					},
					{
						name: 'Slip Image',
						value: 'image',
						description: 'A picture of the slip, taken from the binary data on this item',
					},
				],
			},
			{
				displayName: 'QR Text',
				name: 'qr',
				type: 'string',
				default: '',
				required: true,
				placeholder: '00330006000001010306902...',
				displayOptions: { show: { operation: ['lookupSlip'], inputType: ['qr'] } },
				description: 'The text read from the QR code printed on the slip',
			},
			{
				displayName: 'Input Binary Field',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				required: true,
				displayOptions: { show: { operation: ['lookupSlip'], inputType: ['image'] } },
				description: 'The name of the binary field on this item that holds the slip image',
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { operation: ['lookupSlip'] } },
				options: [
					{
						displayName: 'Your Reference',
						name: 'clientReference',
						type: 'string',
						default: '',
						description:
							'Your own reference, such as an order ID. It comes back on the result and in webhooks. Up to 128 printable ASCII characters.',
					},
				],
			},
			// Where 0.2.2 and earlier kept Your Reference. n8n drops a saved
			// parameter the node does not declare, so without this a workflow saved
			// back then would stop sending its reference, with no error.
			{
				displayName: 'Your Reference',
				name: 'clientReference',
				type: 'hidden',
				default: '',
				displayOptions: { show: { operation: ['lookupSlip'] } },
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];

		// Only the host is read here. The API key is never touched by this node:
		// the credential's `authenticate` block adds the bearer header, so the key
		// does not pass through our code at all.
		const credentials = await this.getCredentials('checkslipApi');
		const baseUrl = (credentials.baseUrl as string) || 'https://api.checkslip.com';

		// One item's work. Kept as a function so the no-continueOnFail path can
		// call it without a try/catch at all: transport.ts throws NodeApiError,
		// and re-throwing it from a catch is what n8n's require-node-api-error
		// rule refuses — it cannot tell a correct NodeApiError from a raw one.
		const runItem = async (i: number): Promise<unknown> => {
			const operation = this.getNodeParameter('operation', i) as string;
			let json: unknown;

			if (operation === 'lookupSlip') {
				// The field under Additional Fields wins whenever it was added, even
				// left empty: that is how someone stops an older workflow's reference.
				const additionalFields = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
				const clientReference = (
					'clientReference' in additionalFields
						? (additionalFields.clientReference ?? '')
						: this.getNodeParameter('clientReference', i, '')
				) as string;

				if ((this.getNodeParameter('inputType', i) as string) === 'image') {
					const binaryPropertyName = this.getNodeParameter('binaryPropertyName', i) as string;
					// Throws a clear node error if the field is absent, rather than
					// sending an empty body and reporting the API's complaint instead.
					this.helpers.assertBinaryData(i, binaryPropertyName);
					const image = await this.helpers.getBinaryDataBuffer(i, binaryPropertyName);
					json = await checkslipRequest(this, {
						itemIndex: i,
						method: 'POST',
						path: '/api/slips/lookup',
						baseUrl,
						idempotency: true,
						// Rebuilt on every attempt, and shaped exactly as the SDK
						// shaped it: field name `image`, a filename of `slip` plus an
						// extension guessed from the bytes, and `client_reference` as a
						// second form field only when it is set.
						form: () => {
							const type = sniffImageType(image);
							const form = new FormData();
							form.append('image', new Blob([image], { type }), `slip${extensionFor(type)}`);
							if (clientReference !== '') form.append('client_reference', clientReference);
							return form;
						},
					});
				} else {
					const qr = this.getNodeParameter('qr', i) as string;
					json = await checkslipRequest(this, {
						itemIndex: i,
						method: 'POST',
						path: '/api/slips/lookup',
						baseUrl,
						idempotency: true,
						body:
							clientReference === ''
								? { qr }
								: ({ qr, client_reference: clientReference } as IDataObject),
					});
				}
			} else if (operation === 'getBalance') {
				json = await checkslipRequest(this, {
						itemIndex: i,
					method: 'GET',
					path: '/api/billing/balance',
					baseUrl,
					idempotency: false,
				});
			} else {
				throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, {
					itemIndex: i,
				});
			}

			// The answer is passed through exactly as the API returned it. `outcome`
			// is an open set: today a 200 is FOUND, NOT_FOUND or DUPLICATE, and new
			// words may be added. Nothing here narrows it to a fixed list, so a
			// workflow keeps receiving the word the API actually sent. Branch on
			// `outcome === "FOUND"` and treat every other word, known or not, as
			// not found.
			return json;
		};

		for (let i = 0; i < items.length; i++) {
			// The answer is passed through exactly as the API returned it. `outcome`
			// is an open set: today a 200 is FOUND, NOT_FOUND or DUPLICATE, and new
			// words may be added. Nothing here narrows it to a fixed list, so a
			// workflow keeps receiving the word the API actually sent. Branch on
			// `outcome === "FOUND"` and treat every other word, known or not, as
			// not found.
			if (!this.continueOnFail()) {
				out.push({
					json: (await runItem(i)) as INodeExecutionData['json'],
					pairedItem: { item: i },
				});
				continue;
			}

			try {
				out.push({
					json: (await runItem(i)) as INodeExecutionData['json'],
					pairedItem: { item: i },
				});
			} catch (error) {
				// `error` is the same string it has always been, because n8n routes
				// on it. `code`, `status` and `request_id` sit beside it so a
				// workflow can tell INVALID_QR, which means ask for another image,
				// from UNAVAILABLE, which means try later, from a 402. All three are
				// null when the request never reached a response, which is itself the
				// signal that this was a transport failure and not an API answer.
				const failure = failureOf(error);
				out.push({
					json: {
						error: (error as Error).message,
						code: failure?.code ?? null,
						status: failure?.status ?? null,
						request_id: failure?.requestId ?? null,
					},
					// With On Error set to "using error output", n8n sends an item to the
					// Error branch when it has an `error` of its own, or when its json
					// holds nothing but an error text. Ours holds more, so without this
					// a failed lookup left through Success and read as not found. It is
					// set for that mode only, because n8n then replaces the json with
					// the error text, and a plain Continue must keep code, status and
					// request_id. The text still starts with the status and the code.
					...(this.getNode().onError === 'continueErrorOutput'
						? { error: error as NodeApiError | NodeOperationError }
						: {}),
					pairedItem: { item: i },
				});
			}
		}

		return [out];
	}
}
