# cryptween-prover

Proves an exchange HTTPS response through a Cryptween attestor (zkTLS), so the
sharing server can check that a portfolio upload really came from the exchange,
without ever seeing the user's API key.

The Cryptween daemon runs this program as a separate process. It is kept apart
from the daemon because it links [`@reclaimprotocol/attestor-core`](https://github.com/reclaimprotocol/attestor-core),
which is licensed under the **AGPL-3.0**, and because it carries the ZK circuits
and a native module. This repository is licensed under the AGPL-3.0 as well (see
[LICENSE](LICENSE)), and its source is offered to everyone who receives the daemon.

## How it is used

```
daemon ── stdin JSON ──► cryptween-prover ── wss ──► attestor (attestor-us / attestor-global) ── TLS ──► exchange API
daemon ◄── stdout JSON ──┘                     ◄── signed claim
```

1. The daemon asks the sharing server for a challenge (`POST /v1/attestation/challenge`).
   The challenge holds the request spec, the attestor URL, an auth request signed by
   the sharing server (only the exchange host is allowed), the wallet and a nonce.
2. The daemon fills in the secrets (API key header, request signature) and writes one
   JSON request on stdin.
3. The prover runs the request through the attestor. The secrets are redacted from the
   TLS transcript: the attestor never sees them. The attestor signs the request template,
   the public parameters, the context (wallet and nonce) and the values the response
   matches extracted.
4. The prover writes the signed claim on stdout. The daemon sends it to the sharing
   server (`POST /v1/attestation`), which checks the attestor signature itself.

### Input (stdin)

```json
{
  "attestorUrl": "wss://attestor-us.cryptween.app/ws",
  "authRequest": { "data": { "id": "...", "createdAt": 0, "expiresAt": 0, "hostWhitelist": ["api.binance.us"] }, "signature": "0x..." },
  "params": {
    "url": "https://api.binance.us/api/v3/account?recvWindow=10000&timestamp={{timestamp}}&signature={{signature}}",
    "method": "GET",
    "paramValues": { "timestamp": "1766236000000" },
    "responseMatches": [{ "type": "regex", "value": "\"balances\":(?<balances>\\[[^\\]]*\\])" }],
    "responseRedactions": [{ "regex": "\"balances\":(?<balances>\\[[^\\]]*\\])" }]
  },
  "secretParams": { "headers": { "X-MBX-APIKEY": "..." }, "paramValues": { "signature": "..." } },
  "context": { "contextAddress": "0x<wallet>", "contextMessage": "<challenge nonce>" }
}
```

### Output (stdout)

`{ "claim": { provider, parameters, owner, timestampS, context, identifier, epoch }, "signatures": { attestorAddress, claimSignature } }`
with exit code 0, or `{ "error": { "code", "message" } }` with exit code 1. Logs go to
stderr (`PROVER_LOG_LEVEL`, default `warn`).

## Development

```bash
npm install          # also downloads the ZK files (from github.com/reclaimprotocol/zk-symmetric-crypto)
npm test             # unit tests, no network
```

End to end against a running attestor (see the `attestor` repository for running one
locally). The attestor must have `AUTHENTICATION_PUBLIC_KEY` set to the public key of
`AUTH_PRIVATE_KEY`:

```bash
ATTESTOR_URL=ws://localhost:8001/ws AUTH_PRIVATE_KEY=0x... ATTESTOR_ADDRESS=0x... npm run e2e
```

It proves a public npm registry response with a fake secret header, checks the
attestor signature the same way the sharing server does, and checks that the secret is
not in the proof (about 6 s).

## Packaging for the daemon

```bash
scripts/package.sh linux-x64      # or darwin-x64, darwin-arm64, win-x64
```

builds `dist/cryptween-prover-<version>-<platform>.tar.gz`: a Node runtime, the prover,
its production dependencies and the ZK files. The daemon looks for
`bin/cryptween-prover` (`bin/cryptween-prover.cmd` on Windows) in the folder given by
its `PROVER_DIR` setting; without it, the daemon does not answer attestation
challenges.

## License

AGPL-3.0-only. The upstream attestor-core is used unmodified, at version 5.2.0.
