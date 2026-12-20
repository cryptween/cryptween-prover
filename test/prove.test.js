import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prove, decodeAuthRequest, ProverError } from '../src/prove.js';

const silent = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {}, child() { return silent; } };

const input = () => ({
  attestorUrl: 'wss://attestor-us.example/ws',
  authRequest: {
    data: { id: '0xabc:ch1', createdAt: 10, expiresAt: 20, hostWhitelist: ['api.binance.us'] },
    signature: '0x' + '11'.repeat(65),
  },
  params: {
    url: 'https://api.binance.us/api/v3/account?timestamp={{timestamp}}&signature={{signature}}',
    method: 'GET',
    paramValues: { timestamp: '1' },
    responseMatches: [{ type: 'regex', value: '"balances":(?<balances>\\[[^\\]]*\\])' }],
  },
  secretParams: { headers: { 'X-MBX-APIKEY': 'key' }, paramValues: { signature: 'sig' } },
  context: { contextAddress: '0xabc', contextMessage: 'nonce' },
});

const signedClaim = {
  claim: { provider: 'http', parameters: '{}', owner: '0xowner', timestampS: 5, context: '{}', identifier: '0xid', epoch: 1 },
  signatures: { attestorAddress: '0xattestor', claimSignature: new Uint8Array([1, 2, 3]) },
};

test('passes the request to the attestor with the auth request as bytes and a throwaway owner key', async () => {
  let seen;
  const answer = await prove(input(), {
    logger: silent,
    createClaim: async (opts) => {
      seen = opts;
      return signedClaim;
    },
  });
  assert.equal(seen.name, 'http');
  assert.equal(seen.client.url, 'wss://attestor-us.example/ws');
  assert.ok(seen.client.authRequest.signature instanceof Uint8Array);
  assert.equal(seen.client.authRequest.signature.length, 65);
  assert.deepEqual(seen.client.authRequest.data.hostWhitelist, ['api.binance.us']);
  assert.match(seen.ownerPrivateKey, /^0x[0-9a-f]{64}$/);
  assert.deepEqual(seen.secretParams, input().secretParams);
  assert.equal(answer.signatures.claimSignature, '0x010203');
  assert.equal(answer.claim.identifier, '0xid');
});

test('reports the attestor refusal as an error with its code', async () => {
  await assert.rejects(
    prove(input(), { logger: silent, createClaim: async () => ({ error: { code: 'ERROR_BAD_REQUEST', message: 'Host not allowed' } }) }),
    (error) => error instanceof ProverError && error.code === 'ERROR_BAD_REQUEST'
  );
});

test('refuses input without a ws attestor URL or response matches', async () => {
  const noUrl = { ...input(), attestorUrl: 'https://attestor' };
  await assert.rejects(prove(noUrl, { logger: silent, createClaim: async () => signedClaim }), { code: 'BAD_INPUT' });
  const noMatches = input();
  noMatches.params.responseMatches = [];
  await assert.rejects(prove(noMatches, { logger: silent, createClaim: async () => signedClaim }), { code: 'BAD_INPUT' });
});

test('decodes the auth request data with numbers and strings', () => {
  const decoded = decodeAuthRequest({ data: { id: 1, createdAt: '10', expiresAt: '20' }, signature: '0x01' });
  assert.deepEqual(decoded.data, { id: '1', createdAt: 10, expiresAt: 20, hostWhitelist: [] });
});
