import { Checkslip as CheckslipClient } from '@checkslip/sdk';
import {
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	NodeOperationError,
} from 'n8n-workflow';

export class Checkslip implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Checkslip',
		name: 'checkslip',
		icon: 'file:checkslip.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description:
			'Look up the transfer behind a Thai transfer slip with the Checkslip API (https://checkslip.com)',
		defaults: { name: 'Checkslip' },
		// Written as plain strings rather than through NodeConnectionTypes: the
		// runtime export was renamed between n8n versions, and the literal is what
		// the type resolves to anyway, so this loads on older n8n too.
		inputs: ['main'],
		outputs: ['main'],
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
				displayName: 'Your Reference',
				name: 'clientReference',
				type: 'string',
				default: '',
				displayOptions: { show: { operation: ['lookupSlip'] } },
				description:
					'Your own reference, such as an order ID. It comes back on the result and in webhooks. Up to 128 printable ASCII characters.',
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];

		const credentials = await this.getCredentials('checkslipApi');
		const client = new CheckslipClient({
			apiKey: credentials.apiKey as string,
			...(credentials.baseUrl ? { baseUrl: credentials.baseUrl as string } : {}),
		});

		for (let i = 0; i < items.length; i++) {
			try {
				const operation = this.getNodeParameter('operation', i) as string;
				let json: unknown;

				if (operation === 'lookupSlip') {
					const clientReference = this.getNodeParameter('clientReference', i, '') as string;
					const reference = clientReference === '' ? {} : { client_reference: clientReference };

					if ((this.getNodeParameter('inputType', i) as string) === 'image') {
						const binaryPropertyName = this.getNodeParameter('binaryPropertyName', i) as string;
						// Throws a clear node error if the field is absent, rather than
						// sending an empty body and reporting the API's complaint instead.
						this.helpers.assertBinaryData(i, binaryPropertyName);
						const image = await this.helpers.getBinaryDataBuffer(i, binaryPropertyName);
						json = await client.slips.lookup({ image, ...reference });
					} else {
						const qr = this.getNodeParameter('qr', i) as string;
						json = await client.slips.lookup({ qr, ...reference });
					}
				} else if (operation === 'getBalance') {
					json = await client.billing.balance.get();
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
				out.push({
					json: json as INodeExecutionData['json'],
					pairedItem: { item: i },
				});
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				throw error;
			}
		}

		return [out];
	}
}
