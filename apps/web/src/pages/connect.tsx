import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Wordmark } from "../app.tsx";
import { StepScreen } from "../example.tsx";
import { ThemeToggle } from "../theme.tsx";
import { Button, cx, Notice, Stop } from "../ui.tsx";
import { Wave } from "../wave.tsx";
import { type Account, connectExtension, setUpDemo } from "../wallet.ts";
import { STEPS } from "./overview.tsx";

export const DISCLAIMER = "Independent project on Stellar Testnet. Not affiliated with the Stellar Development Foundation.";

export function ConnectPage({ onConnect }: { onConnect: (a: Account) => Promise<void> }) {
  const [busy, setBusy] = useState<"demo" | "extension" | null>(null);
  const [error, setError] = useState("");
  async function go(kind: "demo" | "extension") {
    setBusy(kind);
    setError("");
    try {
      await onConnect(kind === "demo" ? { kind, role: "Buyer", address: (await setUpDemo()).Buyer } : await connectExtension());
      scrollTo(0, 0);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }
  const demo = busy === "demo" ? "Creating three Testnet accounts" : "Use demo accounts";
  const pill = "min-h-13 px-7 text-base font-semibold max-sm:w-full";
  return (
    <main className="bg-surface">
      <section>
        <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-6 pt-[calc(1.25rem+env(safe-area-inset-top))]">
          <Wordmark />
          <div className="flex items-center gap-2">
            <a href="#how" className="grid min-h-11 place-items-center text-sm font-medium underline-offset-4 hover:underline">How it works</a>
            <ThemeToggle className="-mr-3 grid size-11 place-items-center rounded-full hover:bg-canvas" />
          </div>
        </header>
        <div className="relative z-[1] mx-auto w-full max-w-6xl px-6 pt-[clamp(1.5rem,7vh,5rem)] text-center">
          <h1 className="text-[clamp(2.125rem,min(6.4vw,11.5vh),5.25rem)] font-semibold leading-[1.02] tracking-[-0.045em]">
            <span className="block">Let AI agents spend<Stop /></span> <span className="block">Keep control of the money<Stop /></span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-base text-muted sm:text-lg short:mt-4">Agents get a budget they can’t exceed. Suppliers get paid when you approve the evidence.</p>
          <div className="mt-7 flex flex-wrap justify-center gap-3 short:mt-5">
            <Button className={pill} busy={busy === "demo"} disabled={!!busy} onClick={() => go("demo")}>{demo}</Button>
            <Button variant="secondary" className={pill} busy={busy === "extension"} disabled={!!busy} onClick={() => go("extension")}>Connect a wallet</Button>
          </div>
          {error && <div className="mx-auto mt-4 max-w-md text-left"><Notice tone="bad">{error}</Notice></div>}
          <p className="mx-auto mt-4 max-w-xl text-sm text-muted">Runs on Stellar Testnet, so no real money. Demo accounts let you play buyer, supplier and arbiter. Wallets: Varial, formerly Freighter.</p>
        </div>
        <Wave className="-mb-1 mt-8 block h-28 w-full sm:h-36 lg:h-44 short:mt-5" />
      </section>

      {/* Carries on the wave's navy, so the wave is this section's top edge. */}
      <section id="how" className="relative bg-navy text-white">
        <div className="mx-auto max-w-6xl px-6 pb-16 pt-6 sm:pb-24 sm:pt-10">
          <h2 className={TITLE}>How a payment works<span aria-hidden className="text-[#e0a63a]">.</span></h2>
          <Steps />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16 sm:py-24">
        <h2 className={TITLE}>Two ways to pay<Stop /> <span className="block text-muted">Both under your control<Stop /></span></h2>
        <div className="mt-8 rounded-2xl bg-navy px-5 pb-8 pt-2 sm:mt-10 sm:px-10 sm:py-10">
          <div className="mx-auto max-w-sm sm:hidden"><PhoneDiagram /></div>
          <div className="mx-auto hidden max-w-3xl sm:block"><Diagram /></div>
        </div>
      </section>

      <footer className="bg-navy text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-4 px-6 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-8">
          <Wordmark light />
          <p className="max-w-lg text-sm text-white/65">{DISCLAIMER}</p>
        </div>
      </footer>
    </main>
  );
}

const TITLE = "text-[clamp(1.875rem,4.6vw,3.5rem)] font-semibold leading-[1.05] tracking-[-0.04em]";

/** Numbered steps beside the screen for the open one. */
function Steps() {
  const [open, setOpen] = useState(0);
  return (
    <div className="mt-8 grid gap-6 sm:mt-10 lg:grid-cols-2 lg:gap-12">
      <div className="grid min-h-84 place-items-center rounded-2xl bg-navy p-4 text-ink ring-1 ring-inset ring-white/15 sm:p-8 lg:order-2 lg:min-h-96">
        <StepScreen index={open} />
      </div>
      <ol className="border-t border-white/15">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="border-b border-white/15">
            <h3>
              <button type="button" aria-expanded={open === i} aria-controls={`step-${i}`} onClick={() => setOpen(i)} className={cx("flex min-h-16 w-full items-center gap-5 text-left text-xl font-medium tracking-tight sm:text-2xl", open === i ? "text-white" : "text-white/70 hover:text-white")}>
                <span className={cx("w-6 shrink-0 text-xs tabular-nums", open === i && "text-[#e0a63a]")}>0{i + 1}</span>
                <span className="flex-1">{title}</span>
                <ArrowRight className={cx("size-5 shrink-0 transition-transform", open === i && "rotate-90 text-[#e0a63a]")} aria-hidden />
              </button>
            </h3>
            <p id={`step-${i}`} hidden={open !== i} className="pb-5 pl-11 pr-4 text-[15px] leading-relaxed text-white/75">{text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

const DIAGRAM_LABEL = "You fund an agent vault, which pays services through x402 within its limits, and an escrow, which pays the supplier when you approve.";

/** Drawn at phone size, so its text stays readable instead of being scaled down. */
const PhoneDiagram = () => (
  <svg viewBox="0 0 327 160" className="mt-6 w-full" role="img" aria-label={DIAGRAM_LABEL}>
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
  <svg viewBox="0 0 560 210" className="w-full" role="img" aria-label={DIAGRAM_LABEL}>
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
