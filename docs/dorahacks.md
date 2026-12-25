# DoraHacks entry

Copy each part into the matching box on DoraHacks.

## Name

Stellar Trust

## Short description

Escrow for buying from suppliers you don't know yet. The supplier is paid only when you approve the evidence, and the AI agent that checks it has a budget a Stellar contract won't let it exceed.

## Links

- GitHub: https://github.com/bibicodes-bit/stellar-trust
- Website: https://stellar-trust-beta.vercel.app
- Video: https://youtu.be/WRcdl7GcpUg

## Full description

**Let AI agents spend. Keep control of the money.**

### The problem

A business in Lagos wants to order $2,000 of solar equipment from a supplier abroad. If it pays first, it may never see the goods. If the supplier ships first, they may never see the money.

An AI agent could do much of the checking. But giving an agent a wallet means trusting its prompt with your money.

### What Stellar Trust does

It keeps two kinds of money apart.

**Trade money sits in escrow.** The buyer and supplier agree on milestones, and the buyer funds a Soroban contract. The supplier is paid one milestone at a time, and only when the buyer signs for the exact document they reviewed. If the supplier swaps the document afterwards, the payment fails. No agent can touch this money.

**The agent has its own small vault.** The buyer sets a total budget, a limit per payment, who it may pay and an end date. The vault is a contract that checks every payment itself, and the buyer can freeze it at any time.

### What happens in a purchase

1. **Agree.** Both sides see the milestones, and a fingerprint of the terms goes on Stellar.
2. **Authorize.** The buyer signs once to create and fund the agent's vault.
3. **Verify.** The agent buys a document check through x402 and attaches the signed report.
4. **Settle.** The buyer reads it and approves. The escrow pays the supplier.

If they disagree, a named arbiter splits the milestone. If the arbiter never answers, either side can split it evenly after 30 days. There is no admin key that can take the money.

### What is different

Agent spending limits exist already, and so does milestone escrow. Stellar Trust joins them in one purchase:

- The buyer's approval is tied to the exact evidence they reviewed.
- The agent can pay for checks, but it can never release the trade money.
- The limits hold even if our server's checks are skipped. We tested that by signing an over-limit payment with the agent's real key. The network's simulation showed the vault refusing it.

### Check it yourself

All on Stellar Testnet:

- Escrow contract: https://stellar.expert/explorer/testnet/contract/CBL4ZIS7BQYZCYVXNM5YMFQDL3LE7YUQAZ7TL4NSKAAGFN6QTM5MVYU2
- Agent vault contract: https://stellar.expert/explorer/testnet/contract/CBAQ2C4FSNFIME4J4K5OSD7B5OHN2WYSQSR2JA34DHJEFU6C5SEM7FXH
- Escrow funded with 2,000 XLM: https://stellar.expert/explorer/testnet/tx/cfb4ce451a10ea9112a68b8e09ecd9b20822b49780dbfe18a17c092aaeee1a9b
- Agent paid 1 XLM through x402: https://stellar.expert/explorer/testnet/tx/18f7b3dad610ff561589c9b0a28a23874584d3ceaeffc5fd722a8d29fb79c169
- Escrow paid the supplier 700 XLM: https://stellar.expert/explorer/testnet/tx/f364522db1032b6449473272b295caa4ef39842f89916200f976c20658900552
- Dispute split by the arbiter: https://stellar.expert/explorer/testnet/tx/b458a61cf6e1ca16d8cdfd4a6028310a59280c1e5fb808cc58d2bf7934d0a7eb

### Try it

Open https://stellar-trust-beta.vercel.app and choose **Use demo accounts**. You need no wallet.

### Run it yourself

You need Node.js 22.12 or later. No keys, database or wallet.

```
git clone https://github.com/bibicodes-bit/stellar-trust
cd stellar-trust
npm install && npm start
```

Open http://localhost:4020, choose **Use demo accounts**, then **Start guided demo**. It walks you through one full purchase with real Testnet transactions.

### Who it is for

Small importers and their suppliers. It is also for anyone who wants an agent to buy things without handing over a wallet.

### Why Stellar

- An agent's wallet can be a contract that checks each payment.
- The x402 facilitator pays the network fee, so the agent needs only the asset it pays with.
- Fees are low enough to buy a single 1 XLM check.

### What is not finished

- It runs on Testnet only, and the contracts are not audited.
- The document-checking service is a demo that we run. Its payments and checks are real, but it doesn't look anything up in an outside registry.
- The recorded run uses Testnet XLM, so the "$2,000" order is 2,000 XLM. USDC and the Varial wallet are written but not yet tried live.
- No document or AI review proves that goods arrived. The buyer decides.

### Built with

Soroban (Rust), x402, Stellar SDK, TypeScript, React, Hono. The optional assistant uses Google Gemini or Claude, and it can't approve, release, sign or change a limit.

Stellar Trust is an independent project, not affiliated with or endorsed by the Stellar Development Foundation.
