# Working in this repository

- `apps/api` HTTP API and assistant; `apps/web` React app; `apps/agent` x402 buyer;
  `apps/paid-service` x402 seller; `packages/shared` policy, schemas and hashing;
  `contracts/*` Soroban contracts.
- Run everything: `npm start`. Development with reload: `npm run dev`.
- Check a change: `npm run typecheck`, `npm test`, `npm run test:contracts`.
- Changes to payments or contracts also need `npm start` plus `npm run e2e`, which
  makes real Testnet transactions.

## Rules

- Every agent payment goes through `runPurchase` in `apps/api/src/agents.ts`. Never
  sign with an agent key anywhere else in the app.
- Never give the assistant a tool that approves, releases, signs or changes limits.
- Never show a transaction as confirmed before the ledger confirms it.
- `__check_auth` in the vault must not emit events; x402 facilitators reject that.
- Amounts are integer base units (`bigint`, 7 decimals). Never use floats.
- Never commit `.data/`, `.env` or any secret key.
- Contract changes need a new build, `npm run deploy:testnet`, and a new e2e run.
