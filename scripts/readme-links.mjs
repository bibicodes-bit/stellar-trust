// Rewrites the "Deployment" block of README.md from the recorded Testnet runs,
// so hashes in the docs are never typed by hand.
import { readFileSync, writeFileSync } from "node:fs";
const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));
const d = read("deployments/testnet.json");
const e = read("deployments/e2e-testnet.json");
const X = "https://stellar.expert/explorer/testnet";
const tx = (h) => `[\`${h.slice(0, 8)}…${h.slice(-6)}\`](${X}/tx/${h})`;
const block = `
| | |
|---|---|
| Network | Stellar Testnet |
| Escrow contract | [\`${d.escrowContractId}\`](${X}/contract/${d.escrowContractId}) |
| Example agent vault | [\`${e.agentVault}\`](${X}/contract/${e.agentVault}) |
| Escrow Wasm hash | \`${d.escrowWasmHash}\` |
| Vault Wasm hash | \`${d.vaultWasmHash}\` |
| Escrow deployment | ${tx(d.transactions.escrowDeploy)} |

Every step of the recorded run (${e.ranAt.slice(0, 10)}), from \`deployments/e2e-testnet.json\`:

| Step | Result | Transaction |
|---|---|---|
${e.steps.map((s) => `| ${s.step} | ${s.result ?? ""} | ${s.hash ? tx(s.hash) : "No transaction"} |`).join("\n")}
`;
const file = new URL("../README.md", import.meta.url);
const md = readFileSync(file, "utf8");
writeFileSync(file, md.replace(/(<!-- deployment:start -->)[\s\S]*(<!-- deployment:end -->)/, (_, a, b) => `${a}\n${block}\n${b}`));
