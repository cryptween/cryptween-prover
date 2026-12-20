/**
 * Proves one exchange HTTPS response through a Cryptween attestor.
 *
 * The request is built by the caller from the spec the sharing server sent in its
 * challenge. Everything in `secretParams` (API key header, request signature) is
 * redacted from the transcript: neither the attestor nor the sharing server sees it.
 * The attestor signs only the request template, the public parameters, the
 * context (wallet and challenge nonce) and the values extracted from the response.
 */
import { createClaimOnAttestor } from '@reclaimprotocol/attestor-core';
import { setCryptoImplementation } from '@reclaimprotocol/tls';
import { webcryptoCrypto } from '@reclaimprotocol/tls/webcrypto';
import { Wallet, getBytes, hexlify } from 'ethers';
import { createLogger } from './logger.js';

setCryptoImplementation(webcryptoCrypto);

export class ProverError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ProverError';
    this.code = code;
  }
}

const required = (value, name) => {
  if (value === undefined || value === null || value === '') {
    throw new ProverError('BAD_INPUT', `${name} is required`);
  }
  return value;
};

/**
 * The auth request travels as JSON with a hex signature; attestor-core wants bytes.
 * @param {{data: object, signature: string}} authRequest
 */
export function decodeAuthRequest(authRequest) {
  required(authRequest, 'authRequest');
  required(authRequest.data, 'authRequest.data');
  required(authRequest.signature, 'authRequest.signature');
  const { data } = authRequest;
  return {
    data: {
      id: String(data.id || ''),
      createdAt: Number(data.createdAt),
      expiresAt: Number(data.expiresAt),
      hostWhitelist: Array.isArray(data.hostWhitelist) ? data.hostWhitelist.map(String) : [],
    },
    signature: getBytes(authRequest.signature),
  };
}

/**
 * @param {object} input
 * @param {string} input.attestorUrl - wss://<host>/ws, from the challenge
 * @param {{data: object, signature: string}} input.authRequest - signed by the sharing server, from the challenge
 * @param {object} input.params - public http provider parameters (url, method, responseMatches, ...)
 * @param {object} [input.secretParams] - { headers, paramValues }: redacted from the transcript
 * @param {object} [input.context] - signed into the claim (contextAddress, contextMessage)
 * @param {object} [deps] - injectable for tests
 * @returns {Promise<{claim: object, signatures: {attestorAddress: string, claimSignature: string}}>}
 */
export async function prove(input, { createClaim = createClaimOnAttestor, logger = createLogger() } = {}) {
  required(input, 'input');
  const attestorUrl = required(input.attestorUrl, 'attestorUrl');
  if (!/^wss?:\/\//.test(attestorUrl)) {
    throw new ProverError('BAD_INPUT', 'attestorUrl must be a ws:// or wss:// URL');
  }
  const params = required(input.params, 'params');
  required(params.url, 'params.url');
  required(params.method, 'params.method');
  if (!Array.isArray(params.responseMatches) || !params.responseMatches.length) {
    throw new ProverError('BAD_INPUT', 'params.responseMatches must list at least one match');
  }

  // The owner key only identifies who asked for the claim; the sharing server binds
  // the claim to the wallet through the signed context, so a throwaway key is enough.
  const owner = Wallet.createRandom();
  const result = await createClaim({
    name: 'http',
    params,
    secretParams: input.secretParams || {},
    context: input.context || {},
    ownerPrivateKey: owner.privateKey,
    client: { url: attestorUrl, authRequest: decodeAuthRequest(input.authRequest) },
    maxRetries: input.maxRetries ?? 1,
    logger,
  });

  if (result.error) {
    throw new ProverError(result.error.code || 'ATTESTOR_ERROR', result.error.message || 'the attestor refused the claim');
  }
  if (!result.claim || !result.signatures || !result.signatures.claimSignature) {
    throw new ProverError('ATTESTOR_ERROR', 'the attestor answered without a signed claim');
  }
  const { claim, signatures } = result;
  return {
    claim: {
      provider: claim.provider,
      parameters: claim.parameters,
      owner: claim.owner,
      timestampS: claim.timestampS,
      context: claim.context,
      identifier: claim.identifier,
      epoch: claim.epoch,
    },
    signatures: {
      attestorAddress: typeof signatures.attestorAddress === 'string' ? signatures.attestorAddress : hexlify(signatures.attestorAddress),
      claimSignature: hexlify(signatures.claimSignature),
    },
  };
}
