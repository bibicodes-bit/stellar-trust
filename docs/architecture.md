# Architecture

```mermaid
flowchart LR
  P[Person's browser and wallet] -->|sign in, review, sign| API[apps/api]
  API -->|prepared transaction| P
  API --> DB[(PostgreSQL)]
  API -->|optional| AI[Gemini or Claude API]
  API --> POL[Deterministic policy<br/>packages/shared]
  POL -->|allowed only| AG[Agent x402 client<br/>apps/agent]
  AG -->|402, pay, retry| SVC[Paid service<br/>apps/paid-service]
  SVC -->|verify, settle| FAC[x402 facilitator]
  FAC --> V[[Agent vault contract]]
  V -->|checked transfer| SVCACC[Service account]
  API -->|submit signed tx| E[[Escrow contract]]
  E -->|release or refund| PARTIES[Buyer or supplier]
```

## Two separate kinds of payment

| | x402 payment | Escrow release |
|---|---|---|
| Buys | A service the agent uses | The goods in the agreement |
| Paid from | The agent's vault | The escrow contract |
| Authorized by | The agent key, inside limits set by the owner | The buyer's own wallet signature |
| Limits enforced by | Server policy, then the vault contract | The escrow contract |
| Paid to | An approved service | Only that agreement's buyer or supplier |

## Person-signed transactions

1. The API checks the person's role, builds the contract call and simulates it.
2. It stores the transaction hash and returns the unsigned transaction.
3. The person's wallet signs it. The server never holds that key.
4. The API accepts it only if the hash is the one it prepared and the signature
   belongs to the signed-in account.
5. It submits, waits for the ledger, then copies state **from the contract** into
   the database. A transaction is shown as pending until then.

A background loop re-checks anything still pending, so a restart loses nothing.

## Agent purchases

1. The owner asks for a purchase, directly or through the assistant.
2. The agent calls the service and gets `402 Payment Required`.
3. Eleven policy checks run on the exact terms the service returned, using limits
   and spending read from the vault contract. All results are recorded.
4. If all pass, the agent key signs one token transfer from the vault.
5. The facilitator submits it. The vault's `__check_auth` checks the limits again.
6. The receipt and signed report are stored, and the report is attached to the
   milestone as evidence.

## Where data lives

- **On-chain:** parties, amounts, deadlines, milestone states, SHA-256 of the
  terms and evidence, agent limits and spending.
- **PostgreSQL:** readable terms, evidence text, receipts and the audit log.
  PGlite runs the same schema in-process when `DATABASE_URL` is empty.
