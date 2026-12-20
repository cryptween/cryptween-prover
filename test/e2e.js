/**
 * End to end against a running attestor: proves a public npm registry response
 * with a fake secret header, then checks the attestor signature and that the
 * secret is not in the proof. Needs the attestor's AUTHENTICATION_PUBLIC_KEY to
 * match AUTH_PRIVATE_KEY.
 *
 *   ATTESTOR_URL=ws://localhost:8001/ws AUTH_PRIVATE_KEY=0x... ATTESTOR_ADDRESS=0x... npm run e2e
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Wallet, hashMessage, keccak256, toUtf8Bytes, verifyMessage } from 'ethers';
import canonicalize from 'canonicalize';

const env = (name) => {
  if (!process.env[name]) {
    console.error(`Set ${name}`);
    process.exit(2);
  }
  return process.env[name];
};

// AuthenticatedUserData protobuf: id=1 string, createdAt=2 uint32, expiresAt=3 uint32, hostWhitelist=4 repeated string
const varint = (n) => {
  const out = [];
  let v = n >>> 0;
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return Buffer.from(out);
};
const str = (tag, s) => Buffer.concat([varint(tag), varint(Buffer.byteLength(s)), Buffer.from(s)]);
const authRequest = (data, key) => {
  const bytes = Buffer.concat([str(10, data.id), varint(16), varint(data.createdAt), varint(24), varint(data.expiresAt), ...data.hostWhitelist.map((h) => str(34, h))]);
  return { data, signature: new Wallet(key).signingKey.sign(hashMessage(bytes)).serialized };
};

const now = Math.floor(Date.now() / 1000);
const host = 'registry.npmjs.org';
const input = {
  attestorUrl: env('ATTESTOR_URL'),
  authRequest: authRequest({ id: 'e2e', createdAt: now, expiresAt: now + 300, hostWhitelist: [host] }, env('AUTH_PRIVATE_KEY')),
  params: {
    url: `https://${host}/canonicalize/latest`,
    method: 'GET',
    responseMatches: [{ type: 'regex', value: '"version":"(?<version>[^"]+)"' }],
    responseRedactions: [{ regex: '"version":"(?<version>[^"]+)"' }],
  },
  secretParams: { headers: { Authorization: 'Bearer E2E-SECRET-TOKEN' } },
  context: { contextAddress: '0x0000000000000000000000000000000000000001', contextMessage: 'e2e-nonce' },
};

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const started = Date.now();
const run = spawnSync(process.execPath, [cli], { input: JSON.stringify(input), encoding: 'utf8', timeout: 180000 });
const answer = JSON.parse(run.stdout || '{}');
if (run.status !== 0 || answer.error) {
  console.error(run.stderr, answer);
  process.exit(1);
}
const { claim, signatures } = answer;
const identifier = keccak256(toUtf8Bytes(`${claim.provider}\n${claim.parameters}\n${canonicalize(JSON.parse(claim.context))}`)).toLowerCase();
const signer = verifyMessage([identifier, claim.owner.toLowerCase(), claim.timestampS, claim.epoch].join('\n'), signatures.claimSignature).toLowerCase();
const checks = {
  identifier: identifier === claim.identifier.toLowerCase(),
  signer: !process.env.ATTESTOR_ADDRESS || signer === process.env.ATTESTOR_ADDRESS.toLowerCase(),
  secretHidden: !run.stdout.includes('E2E-SECRET-TOKEN'),
  extracted: Boolean(JSON.parse(claim.context).extractedParameters?.version),
};
console.log(JSON.stringify({ seconds: (Date.now() - started) / 1000, signer, checks }, null, 2));
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
