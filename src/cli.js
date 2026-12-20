#!/usr/bin/env node
/**
 * cryptween-prover: the daemon writes one JSON request on stdin and reads one JSON
 * answer on stdout. Logs go to stderr.
 *
 *   stdin:  { attestorUrl, authRequest, params, secretParams, context }
 *   stdout: { claim, signatures }            exit 0
 *           { error: { code, message } }     exit 1
 *
 * Kept as a separate program from the daemon: it links attestor-core, which is
 * AGPL-3.0, and carries the ZK circuits and a native module.
 */
import { prove } from './prove.js';

const MAX_INPUT_BYTES = 1024 * 1024;

async function readStdin() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_INPUT_BYTES) throw Object.assign(new Error('input is too large'), { code: 'BAD_INPUT' });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  if (process.argv.includes('--version')) {
    process.stdout.write(`${JSON.stringify({ version: '0.1.0' })}\n`);
    return;
  }
  let input;
  try {
    input = JSON.parse(await readStdin());
  } catch (error) {
    throw Object.assign(new Error(`input is not JSON: ${error.message}`), { code: error.code || 'BAD_INPUT' });
  }
  const answer = await prove(input);
  process.stdout.write(`${JSON.stringify(answer)}\n`);
}

main().then(
  () => process.exit(0),
  (error) => {
    process.stdout.write(`${JSON.stringify({ error: { code: error.code || 'PROVER_ERROR', message: error.message || String(error) } })}\n`);
    process.exit(1);
  }
);
