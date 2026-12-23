import { useState } from "react";
import { Wordmark } from "../app.tsx";
import { Button, Notice } from "../ui.tsx";
import { type Account, connectExtension, setUpDemo } from "../wallet.ts";

export const DISCLAIMER = "Independent project on Stellar Testnet. Not affiliated with the Stellar Development Foundation.";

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
  const demo = busy === "demo" ? "Creating three Testnet accounts" : "Use demo accounts";
  return (
    <>
      <main className="flex min-h-dvh flex-col bg-navy text-white lg:hidden">
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-6 pt-[calc(1.25rem+env(safe-area-inset-top))]">
          <Wordmark light />
          <div className="flex flex-1 flex-col justify-center py-7">
            <h1 className="text-[2.125rem] font-semibold leading-[1.08] tracking-[-0.03em] max-[370px]:text-[1.75rem]"><span className="block">Let AI agents spend.</span> <span className="block">Keep control of the money.</span></h1>
            <p className="mt-4 text-base leading-relaxed text-white/75">Agents get a budget they can’t exceed. Suppliers get paid when you approve.</p>
            <PhoneDiagram />
          </div>
        </div>
        <div className="sticky bottom-0 border-t border-white/12 bg-navy">
          <div className="mx-auto grid w-full max-w-md gap-3 px-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5 [@media(orientation:landscape)_and_(max-height:600px)]:grid-cols-2 [@media(orientation:landscape)_and_(max-height:600px)]:py-3">
            {error && <div className="col-span-full"><Notice tone="bad">{error}</Notice></div>}
            <Button variant="light" className="min-h-13 w-full text-base font-semibold" busy={busy === "demo"} disabled={!!busy} onClick={() => go("demo")}>{demo}</Button>
            <Button variant="outline-light" className="min-h-13 w-full text-base" busy={busy === "extension"} disabled={!!busy} onClick={() => go("extension")}>Connect a wallet</Button>
            <p className="col-span-full text-center text-[13px] text-white/65">Runs on Stellar Testnet. No real money.</p>
          </div>
        </div>
        <p className="mx-auto max-w-md px-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-center text-xs text-white/55">{DISCLAIMER}</p>
      </main>
      <main className="hidden min-h-dvh grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:grid">
        <section className="flex flex-col justify-between gap-12 bg-navy px-12 py-12 text-white">
          <Wordmark light />
          <div className="max-w-xl">
            <h1 className="text-5xl font-semibold leading-[1.08] tracking-tight">Let AI agents spend. Keep control of the money.</h1>
            <p className="mt-5 max-w-lg text-lg text-white/75">
              Stellar Trust gives each agent a budget it cannot exceed, and holds supplier payments in escrow until you approve the evidence.
            </p>
            <Diagram />
          </div>
          <p className="text-sm text-white/55">{DISCLAIMER}</p>
        </section>
        <section className="flex items-center px-12 py-12">
          <div className="mx-auto w-full max-w-sm">
            <h2 className="text-2xl font-semibold tracking-tight">Open the app</h2>
            <p className="mt-2 text-[15px] text-muted">Everything runs on Testnet, so no real money is involved.</p>
            <div className="mt-7 space-y-3">
              <Button className="w-full min-h-12" busy={busy === "demo"} disabled={!!busy} onClick={() => go("demo")}>{demo}</Button>
              <p className="text-sm text-muted">Creates a buyer, a supplier and an arbiter in this browser, so you can play every side.</p>
              <Button variant="secondary" className="mt-3 w-full min-h-12" busy={busy === "extension"} disabled={!!busy} onClick={() => go("extension")}>
                Connect a wallet
              </Button>
              <p className="text-sm text-muted">Works with Varial, formerly Freighter, set to Testnet.</p>
              {error && <Notice tone="bad">{error}</Notice>}
            </div>
          </div>
        </section>
      </main>
    </>
  );
}

const DIAGRAM_LABEL = "You fund an agent vault, which pays services through x402 within its limits, and an escrow, which pays the supplier when you approve.";

/** Drawn at phone size, so its text stays readable instead of being scaled down. */
const PhoneDiagram = () => (
  <svg viewBox="0 0 327 160" className="mt-8 w-full [@media(max-height:600px)]:hidden" role="img" aria-label={DIAGRAM_LABEL}>
    <g fill="none" strokeWidth="1.5">
      <path d="M51 80C78 80 62 32 90 32M51 80c27 0 11 48 39 48" stroke="#fff" strokeOpacity=".45" />
      <path d="M224 32h27" stroke="#b9aaf5" /><path d="M224 128h27" stroke="#e0a63a" />
      <rect x="1" y="59" width="50" height="42" rx="8" stroke="#fff" />
    </g>
    <rect x="90" y="4" width="134" height="56" rx="10" fill="#b9aaf5" /><rect x="90" y="100" width="134" height="56" rx="10" fill="#e0a63a" />
    <path d="M250 27l8 5-8 5z" fill="#b9aaf5" /><path d="M250 123l8 5-8 5z" fill="#e0a63a" />
    <g fill="#fff" fontSize="14" fontWeight="600"><text x="26" y="85" textAnchor="middle">You</text><text x="265" y="37">Service</text><text x="265" y="133">Supplier</text></g>
    <g fill="#10213d" textAnchor="middle">
      <g fontSize="15" fontWeight="600"><text x="157" y="29">Agent vault</text><text x="157" y="125">Escrow</text></g>
      <g fontSize="12.5"><text x="157" y="47">Pays within limits</text><text x="157" y="143">Pays when you sign</text></g>
    </g>
  </svg>
);

/** The two payment paths, which is the one idea a visitor must leave with. */
const Diagram = () => (
  <svg viewBox="0 0 560 210" className="mt-10 w-full" role="img" aria-label={DIAGRAM_LABEL}>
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
