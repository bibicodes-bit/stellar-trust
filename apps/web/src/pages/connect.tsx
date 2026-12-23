import { useState } from "react";
import { Wordmark } from "../app.tsx";
import { Button, Notice } from "../ui.tsx";
import { type Account, connectExtension, setUpDemo } from "../wallet.ts";

export function ConnectPage({ onConnect }: { onConnect: (a: Account) => Promise<void> }) {
  const [busy, setBusy] = useState<"demo" | "extension" | null>(null);
  const [error, setError] = useState("");
  async function go(kind: "demo" | "extension") {
    setBusy(kind);
    setError("");
    try {
      await onConnect(kind === "demo" ? { kind, role: "Buyer", address: (await setUpDemo()).Buyer } : await connectExtension());
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <section className="flex flex-col justify-between gap-12 bg-navy px-6 py-8 text-white sm:px-12 lg:py-12">
        <Wordmark light />
        <div className="max-w-xl">
          <h1 className="text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">Let AI agents spend. Keep control of the money.</h1>
          <p className="mt-5 max-w-lg text-lg text-white/75">
            Stellar Trust gives each agent a budget it cannot exceed, and holds supplier payments in escrow until you approve the evidence.
          </p>
          <Diagram />
        </div>
        <p className="text-sm text-white/55">Independent project on Stellar Testnet. Not affiliated with the Stellar Development Foundation.</p>
      </section>
      <section className="flex items-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <h2 className="text-2xl font-semibold tracking-tight">Open the app</h2>
          <p className="mt-2 text-[15px] text-muted">Everything runs on Testnet, so no real money is involved.</p>
          <div className="mt-7 space-y-3">
            <Button className="w-full min-h-12" busy={busy === "demo"} disabled={!!busy} onClick={() => go("demo")}>
              {busy === "demo" ? "Creating three Testnet accounts" : "Use demo accounts"}
            </Button>
            <p className="text-sm text-muted">Creates a buyer, a supplier and an arbiter in this browser, so you can play every side.</p>
            <Button variant="secondary" className="mt-3 w-full min-h-12" busy={busy === "extension"} disabled={!!busy} onClick={() => go("extension")}>
              Connect a wallet
            </Button>
            <p className="text-sm text-muted">Works with Varial, formerly Freighter, set to Testnet.</p>
            {error && <Notice tone="bad">{error}</Notice>}
          </div>
        </div>
      </section>
    </div>
  );
}

/** The two payment paths, which is the one idea a visitor must leave with. */
const Diagram = () => (
  <svg viewBox="0 0 560 210" className="mt-10 w-full" role="img" aria-label="You fund an agent vault, which pays services through x402 within its limits, and an escrow, which pays the supplier when you approve.">
    <g fill="none" strokeWidth="2">
      <path d="M96 105C150 105 140 45 200 45M96 105c54 0 44 60 104 60" stroke="#fff" strokeOpacity=".4" />
      <path d="M356 45h84" stroke="#b9aaf5" />
      <path d="M356 165h84" stroke="#e0a63a" />
      <rect x="1" y="80" width="95" height="50" rx="8" stroke="#fff" />
      <rect x="200" y="18" width="156" height="54" rx="8" stroke="#b9aaf5" />
      <rect x="200" y="138" width="156" height="54" rx="8" stroke="#e0a63a" />
    </g>
    <path d="M434 39l10 6-10 6z" fill="#b9aaf5" /><path d="M434 159l10 6-10 6z" fill="#e0a63a" />
    <g fill="#fff" fontSize="15" fontWeight="600">
      <text x="48" y="110" textAnchor="middle">You</text>
      <text x="278" y="42" textAnchor="middle">Agent vault</text><text x="278" y="162" textAnchor="middle">Escrow</text>
      <text x="456" y="50">Service</text><text x="456" y="170">Supplier</text>
    </g>
    <g fill="#fff" fillOpacity=".7" fontSize="13">
      <text x="278" y="61" textAnchor="middle">pays within limits</text><text x="278" y="181" textAnchor="middle">pays when you sign</text>
      <text x="398" y="34" textAnchor="middle">x402</text><text x="398" y="154" textAnchor="middle">Soroban</text>
    </g>
  </svg>
);
