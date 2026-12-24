# Security model

The contracts have not been audited. Use Testnet only.

## Who can do what

| Action | Who | Enforced by |
|---|---|---|
| Create, fund or approve | Buyer's wallet | Escrow contract |
| Submit evidence | Supplier's wallet | Escrow contract |
| Refund | Supplier any time before release; buyer after the deadline if nothing was submitted | Escrow contract |
| Resolve a dispute | The arbiter named in the agreement | Escrow contract |
| Set agent limits, freeze, withdraw | Agent's owner | Vault contract |
| Pay a service | Agent key, within limits | Server policy **and** vault contract |

Neither contract has an admin or an upgrade function.

## What is enforced where

**On-chain, in the vault's `__check_auth`:** one transfer per authorization, the
asset, the recipient list, the per-payment limit, the total budget, the expiry and
the freeze switch. These hold even if the server, the agent key or the AI is
compromised. The most an attacker with the agent key can do is pay approved
recipients within the remaining budget.

**Server only:** duplicate-purchase protection, the service list (URLs), and the
rule that only the owner can ask for a purchase. The vault does not know what a
payment was for.

## The AI

- It has nine tools. None can approve a milestone, release funds, sign, or change
  a limit. `request_milestone_approval` only notifies the buyer.
- Its tools run with the signed-in person's own access.
- Payment requests from the AI go through the same policy code as any other.
- Documents are passed to it as untrusted data.
- It never receives keys.
- What people type, and the records needed to answer, go to the AI provider. The
  app says which one. With no key set, nothing is sent.
- If the AI fails after using a tool, the request is not run again.

## Evidence

A hash proves a document has not changed since it was submitted. It does not prove
the document is true. The verification service checks arithmetic, dates and check
digits; **no document or photo proves physical delivery.** People decide.

Approval includes the hash of the evidence the buyer reviewed. If the supplier
swaps it, the contract refuses to pay.

## Keys

- People's keys stay in their wallet. The demo accounts keep Testnet keys in
  browser storage, which is not safe for real money.
- Agent keys are derived from `AGENT_MASTER_SEED` with HMAC-SHA256. None is stored
  in the database. Whoever has the seed can act as every agent, within the limits
  above. Production use would need a KMS or HSM.

## Failure handling

- A purchase takes a database lock on the document before paying. If the result of
  a payment is unknown, the lock stays, so it is never paid twice. Clearing it is
  a manual step.
- A disputed milestone cannot be released by approval. If the arbiter never rules,
  either party can split it evenly after 30 days, so funds cannot be locked forever.
- Purchases are queued per agent inside one API process. With several API
  processes the vault still enforces the budget.
