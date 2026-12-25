# Stellar Trust

[![Tests](https://github.com/bibicodes-bit/stellar-trust/actions/workflows/tests.yml/badge.svg)](https://github.com/bibicodes-bit/stellar-trust/actions/workflows/tests.yml)

**Let AI agents spend. Keep control of the money.**

Stellar Trust is escrow for buying from suppliers you don't know yet. The supplier is paid only when
you approve the evidence, and the AI agent that helps you check it has a budget it can't exceed.
Smart contracts on Stellar enforce both rules.

**Try it now: [stellar-trust-beta.vercel.app](https://stellar-trust-beta.vercel.app)**. Choose **Use demo accounts**. You need no wallet.

**Watch the demo: [2-minute video](https://youtu.be/WRcdl7GcpUg)**, with voices by elevenlabs.io.

![An agreement in the app: the buyer paid in 2,000 XLM, the escrow contract holds 1,300 and the seller has received 700](docs/images/where-the-money-is.png)

> Runs on Stellar **Testnet** only. The contracts are not audited. This is an independent
> project, not affiliated with or endorsed by the Stellar Development Foundation.

## See it on Stellar

| What happened | Proof |
|---|---|
| The escrow contract is live | [Contract](https://stellar.expert/explorer/testnet/contract/CBL4ZIS7BQYZCYVXNM5YMFQDL3LE7YUQAZ7TL4NSKAAGFN6QTM5MVYU2) |
| An agent paid 1 XLM for a document check, through x402 | [Transaction](https://stellar.expert/explorer/testnet/tx/18f7b3dad610ff561589c9b0a28a23874584d3ceaeffc5fd722a8d29fb79c169) |
| The buyer approved, and the escrow paid the supplier 700 XLM | [Transaction](https://stellar.expert/explorer/testnet/tx/f364522db1032b6449473272b295caa4ef39842f89916200f976c20658900552) |
| We skipped our own checks and tried to overspend. In the network's simulation, the agent's contract refused | [Recorded run](deployments/e2e-testnet.json), vault error #8 |

Every step of that run, including a dispute and a refund, is listed under [Deployment](#deployment).

## How to run

You need Node.js 22.12 or later. Nothing else: no keys, no database, no wallet.

```bash
npm install && npm start
```

Open <http://localhost:4020>, choose **Use demo accounts**, then **Start guided demo**. The contracts
are already on Testnet, so every payment you make is a real Testnet transaction.

## The problem

A business in Lagos ordering $2,000 of solar equipment abroad has to pay before it can be sure,
or persuade the supplier to ship before being paid. AI agents could do much of the checking, but
giving an agent a wallet means trusting its prompt with your money.

## What Stellar Trust does

It keeps two kinds of money apart:

- **Trade money** sits in an escrow contract that no agent can touch. The buyer signs for the exact
  evidence they reviewed. If the supplier swaps the document, the payment fails.
- **The agent's money** sits in its own small vault. **A contract, not a prompt, enforces its limits**
  on each payment, in total, and on who it may pay.

![A milestone ready for review: the seller's certificate, the agent's report saying all 7 checks passed, and the buyer's Approve and pay button](docs/images/evidence-review.png)

It is for small importers and their suppliers, and for anyone who wants an agent to buy things
without handing over a wallet.

## How it's different

Escrow and agent budgets both exist on Stellar already. Stellar Trust joins them in one purchase.

| | What it does well | What Stellar Trust adds |
|---|---|---|
| [Trustless Work](https://docs.trustlesswork.com/) | Milestone escrow with approvals and disputes | Approval tied to the hash of the exact evidence reviewed, and an agent with its own budget to check it |
| [Cards402](https://github.com/CTX-com/Cards402) | Visa cards for agents, with spending limits in its server | Limits checked by a contract as well as the server, and escrow for the supplier's money |
| [CleverCon](https://dorahacks.io/build/42656) | Agents hire other agents, with on-chain budgets | Escrow between a buyer and a supplier, which no agent can release |

This compares what each project's public pages described in December 2026. All three do things that
Stellar Trust doesn't, and Cards402 runs on mainnet.

## How it works

| Step | What happens | Where |
|---|---|---|
| Agree | Milestones, amounts and deadlines; the hash of the terms goes on-chain | Escrow contract |
| Authorize | One signature creates and funds an agent's vault with its limits | Agent vault contract |
| Verify | The agent buys a document check and attaches the signed report | x402 |
| Settle | The buyer signs for the exact evidence reviewed; the supplier is paid | Escrow contract |

## Why Stellar

- **Contract accounts.** An agent's wallet can be a contract that checks every payment.
- **x402 with sponsored fees.** The agent pays in the asset it holds and needs no gas token.
- **Low fees.** A 1 XLM purchase is practical. In the recorded run the network fee was about 0.001 XLM.
- **Built-in assets.** The same contracts work with XLM and Circle's USDC.

## Architecture

| Path | What it is |
|---|---|
| `contracts/escrow` | Milestone escrow (Rust, Soroban) |
| `contracts/agent-vault` | Contract account holding one agent's budget |
| `apps/api` | HTTP API, assistant, transaction handling (Hono, Drizzle) |
| `apps/agent` | The agent's x402 buyer client |
| `apps/paid-service` | The x402 document-verification service |
| `apps/web` | React app |
| `packages/shared` | Spending policy, schemas, hashing |

Diagram and data flow: [docs/architecture.md](docs/architecture.md).

## Escrow

- Up to 10 milestones, each `pending → submitted → released`, or refunded or disputed.
- Only the buyer can release, and only for the exact evidence hash they reviewed. If the supplier
  swaps the evidence, the payment fails.
- A disputed milestone cannot be released normally. The named arbiter splits it. If the arbiter
  never answers, either side can split it evenly after 30 days.
- There is no admin, no upgrade function and no way to send funds to anyone but the two parties.

## Agent spending controls

Limits are checked twice:

1. **Before signing**, `packages/shared/src/policy.ts` runs 11 deterministic checks on the exact
   terms the service returned.
2. **On-chain**, the vault's `__check_auth` checks the asset, recipient, per-payment limit, total
   budget, expiry and freeze switch again.

`npm run e2e` proves the second layer. It skips all server checks, signs an over-limit payment with
the agent's real key, and reads the refusal from the network's simulation: vault error #8,
`OverPaymentLimit`. A refused payment never reaches the ledger, so it has no transaction hash.

![An agent's page: 19 of 20 XLM left, a 5 XLM limit per payment, and the freeze button](docs/images/agent-budget.png)

## x402

The agent requests the service, gets `402 Payment Required`, passes policy, signs one transfer from
its vault, and retries. The public facilitator at `x402.org` settles it on Testnet and pays the fee.
The facilitator is a third party, so agent purchases depend on it being up.

**The document-verification service is a demo service that we run.** Its payments and checks are
real: line arithmetic, dates, and ISO 6346, IBAN, LEI and GTIN check digits. It does not look
anything up in an outside registry.

## Evidence and verification

Document text stays in the database; its SHA-256 hash goes on-chain. A hash proves a document has
not changed, not that it is true. **No document, photo or AI review proves physical delivery.** The
report and the assistant help a person decide; they never decide.

## Stellar Trust AI

Drafts agreements, reviews evidence and answers questions. It has nine tools, and none can approve,
release, sign or change a limit.

| Set in `.env` | What answers |
|---|---|
| `GEMINI_API_KEY` | Google Gemini. It has a free plan |
| `ANTHROPIC_API_KEY` | Claude, if no Gemini key is set |
| Neither | Built-in answers and checks. They are not AI, and the app says so |

If the AI service fails or runs out of quota, the built-in answers take over. They only read. If the
AI had already done something, such as asking for a payment, nothing is run again.

On Gemini's free plan, Google may use what is sent to improve its products and people may review it,
so use demo data only. Google requires the paid plan for apps offered to people in the EEA, UK or
Switzerland. Requests ask Google not to store them (`store: false`).

## Profile email

Optional. Set `SMTP_USER` and `SMTP_PASS` in `.env` to let people add an email to their profile. The
app emails a 6-digit code, and only a verified address is saved to the profile and shown to people in
the same agreement. It is not a way to sign in. For Gmail, use an app password.

## Security

Who can do what, what is enforced where, and how keys are handled: [docs/security.md](docs/security.md).

## Tests

```bash
npm test                 # policy, x402 service, API, permissions
npm run test:contracts   # escrow and vault (needs Rust)
npm run typecheck
npm run e2e              # full journey on Testnet; needs `npm start` running
```

The first `npm run test:contracts` compiles the Soroban SDK and can take 10 minutes or more. Later runs
take seconds. You don't need it to run the app.

`npm test` replaces the network with a stand-in. `npm run e2e` uses the real one. GitHub runs the
typecheck, `npm test`, the web build and the contract tests on every push to `main`.

## Demo

A two-minute walkthrough is in [docs/demo.md](docs/demo.md).

## Deployment

<!-- deployment:start -->

| | |
|---|---|
| Network | Stellar Testnet |
| Escrow contract | [`CBL4ZIS7BQYZCYVXNM5YMFQDL3LE7YUQAZ7TL4NSKAAGFN6QTM5MVYU2`](https://stellar.expert/explorer/testnet/contract/CBL4ZIS7BQYZCYVXNM5YMFQDL3LE7YUQAZ7TL4NSKAAGFN6QTM5MVYU2) |
| Example agent vault | [`CBAQ2C4FSNFIME4J4K5OSD7B5OHN2WYSQSR2JA34DHJEFU6C5SEM7FXH`](https://stellar.expert/explorer/testnet/contract/CBAQ2C4FSNFIME4J4K5OSD7B5OHN2WYSQSR2JA34DHJEFU6C5SEM7FXH) |
| Escrow Wasm hash | `10a026c3a7cac9ba324db64075ed9e3963fcf087e2afdc116c4a3eefb09d2cb8` |
| Vault Wasm hash | `71ec9244692b0fe6c65ff1134f2ca67246bea125bf6d2671f241d8c6c45cb225` |
| Escrow deployment | [`70fa3df3…8df0c4`](https://stellar.expert/explorer/testnet/tx/70fa3df3925d506cbec65c846535bce95f7ce69b29f2b22464f0b282b28df0c4) |

Every step of the recorded run (2026-12-23), from `deployments/e2e-testnet.json`:

| Step | Result | Transaction |
|---|---|---|
| Buyer, supplier and arbiter signed in |  | No transaction |
| Agreement created |  | [`00276b80…e9187a`](https://stellar.expert/explorer/testnet/tx/00276b805cb4eb5565609a13a1fa101cf44f732de6f09547b6d0d17296e9187a) |
| Escrow funded with 2,000 XLM |  | [`cfb4ce45…ee1a9b`](https://stellar.expert/explorer/testnet/tx/cfb4ce451a10ea9112a68b8e09ecd9b20822b49780dbfe18a17c092aaeee1a9b) |
| Agent vault deployed with a 20 XLM budget |  | [`51962965…df639c`](https://stellar.expert/explorer/testnet/tx/5196296531481515f0074b6f1bf2a42ba72063d2d3c938328afb1e5b51df639c) |
| Supplier submitted evidence for milestone 2 |  | [`d01fab9c…d33ba4`](https://stellar.expert/explorer/testnet/tx/d01fab9c2c0e6b23331eb616cb9913c2e486828b67dcc323cb937a502cd33ba4) |
| Agent paid the verification service through x402 | 1 XLM, verdict consistent | [`18f7b3da…79c169`](https://stellar.expert/explorer/testnet/tx/18f7b3dad610ff561589c9b0a28a23874584d3ceaeffc5fd722a8d29fb79c169) |
| Duplicate purchase refused by policy | not_duplicate | No transaction |
| With all server checks skipped, the vault contract refused an over-limit payment | vault error #8, OverPaymentLimit | No transaction |
| Buyer approved milestone 2 and escrow released 700 XLM |  | [`f364522d…900552`](https://stellar.expert/explorer/testnet/tx/f364522db1032b6449473272b295caa4ef39842f89916200f976c20658900552) |
| Second release of the same milestone refused |  | No transaction |
| Buyer disputed milestone 3 |  | [`fc017a9a…122550`](https://stellar.expert/explorer/testnet/tx/fc017a9a700e3127e1b70e75248e162a660c8528a5dc02305e62207bef122550) |
| Arbiter split milestone 3: 300 to the supplier, 500 to the buyer |  | [`b458a61c…d0a7eb`](https://stellar.expert/explorer/testnet/tx/b458a61cf6e1ca16d8cdfd4a6028310a59280c1e5fb808cc58d2bf7934d0a7eb) |
| Supplier refunded milestone 1 |  | [`2e251b44…d7429f`](https://stellar.expert/explorer/testnet/tx/2e251b44148c761d7ae25678133bf20bddd94a217b077fe2b1182a8c1fd7429f) |
| Agreement closed with every milestone settled |  | No transaction |

<!-- deployment:end -->

To deploy your own copy, install Rust with the `wasm32v1-none` target and the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli), then:

```bash
stellar contract build
npm run deploy:testnet
```

This rewrites `deployments/testnet.json`. Deployment keys stay in `.data`, which git ignores.

### The live site

[stellar-trust-beta.vercel.app](https://stellar-trust-beta.vercel.app) runs on Vercel, with a Neon PostgreSQL database. The API and the
demo paid service share one function, `apps/api/src/vercel.ts`. To put up your own:

```bash
npm run build:vercel
vercel deploy --prebuilt --prod
```

It needs `DATABASE_URL`, `AGENT_MASTER_SEED` (32 random bytes as hex) and `SERVICE_REPORT_SECRET`
(a Stellar secret key used only to sign reports). The live site has no AI key, so its assistant gives
the built-in answers.

## Status and known limitations

| | |
|---|---|
| **Works on Testnet** | Escrow, disputes, refunds, agent vaults, x402 purchases, demo accounts, Gemini answers, PostgreSQL |
| **Written, not yet tried live** | Claude answers, the Varial wallet extension, USDC payments |
| **Planned** | Independent paid services, file uploads beyond text, mainnet after an audit |

- The recorded demo uses Testnet XLM, because Circle's USDC faucet needs a person. The example
  "$2,000" order is 2,000 XLM.
- Demo accounts keep Testnet keys in browser storage. Never use them for real money.
- If a payment's outcome cannot be confirmed, that document stays locked so it is never paid for
  twice. Unlocking is manual.
- Payments wait their turn within one server process. On the live site two processes could check the same
  agent at once. The database still refuses a duplicate, and the vault contract still enforces the limits.
- Interface components are written in this repository with Tailwind, in the style of shadcn/ui.

## License

[MIT](LICENSE)
