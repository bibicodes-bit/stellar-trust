/** A bar that walks demo accounts through one real purchase. It points; it never signs, sends or pays. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "react-router";
import { api, type Agent, type Agreement, type AgreementDetail, type Session } from "./api.ts";
import { guidedAgreement, nextStep, STEP_COUNT } from "./guide-steps.ts";
import { Button, cx } from "./ui.tsx";
import { type Account, demoAddresses } from "./wallet.ts";

const KEY = "stellar-trust.guide";
const listeners = new Set<() => void>();
const read = () => localStorage.getItem(KEY);
function write(v: string | null) {
  if (v === null) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, v);
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** Agreements that existed when the guide started, or null when it is off. */
function useKnown(): string[] | null {
  const raw = useSyncExternalStore(subscribe, read);
  try {
    const v = JSON.parse(raw ?? "null");
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** Remembers what already exists, so the guide follows the next agreement and not an old one. */
export function useStartGuide() {
  const q = useQueryClient();
  return async () => {
    const all = await q.fetchQuery({ queryKey: ["agreements"], queryFn: () => api<Agreement[]>("/agreements"), staleTime: 0 });
    write(JSON.stringify(all.map((a) => a.id)));
  };
}

export function StartGuide({ variant = "primary" }: { variant?: "primary" | "secondary" | "outline-light" }) {
  const start = useStartGuide();
  const [error, setError] = useState("");
  if (useKnown()) return null;
  return (
    <>
      <Button variant={variant} onClick={() => start().catch((e) => setError(e.message))}>Start guided demo</Button>
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </>
  );
}

export function Guide({ session, onSwitch }: { session: Session; onSwitch: (a: Account) => Promise<void> }) {
  const known = useKnown();
  return known && session.account.kind === "demo" ? <Bar known={known} session={session} onSwitch={onSwitch} /> : null;
}

function Bar({ known, session, onSwitch }: { known: string[]; session: Session; onSwitch: (a: Account) => Promise<void> }) {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const start = useStartGuide();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const buyer = session.account.role === "Buyer";
  const list = useQuery({ queryKey: ["agreements"], queryFn: () => api<Agreement[]>("/agreements") });
  const id = list.data && guidedAgreement(list.data, known)?.id;
  const detail = useQuery({ queryKey: ["agreement", id], queryFn: () => api<AgreementDetail>(`/agreements/${id}`), enabled: !!id });
  // Agents are private to their owner, so only the buyer's own session can see them.
  const agents = useQuery({ queryKey: ["agents"], queryFn: () => api<Agent[]>("/agents"), enabled: buyer });
  if (!list.data || (id && !detail.data) || (buyer && !agents.data)) return null;

  const s = nextStep(detail.data, agents.data);
  const other = !s.state && session.account.role !== s.role;
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await f();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const move = () => run(async () => {
    if (!other) return nav(s.to);
    await onSwitch({ kind: "demo", role: s.role, address: demoAddresses()![s.role] });
    // The buyer can see their agents, which may change where the step happens.
    nav(s.role === "Buyer" ? nextStep(detail.data, await api<Agent[]>("/agents")).to : s.to);
  });
  const show = () => document.getElementById(`milestone-${s.milestone}`)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const here = !other && pathname === s.to;
  const again = () => run(async () => {
    await start();
    if (!buyer) await onSwitch({ kind: "demo", role: "Buyer", address: demoAddresses()!.Buyer });
    nav("/agreements/new");
  });
  return (
    <section aria-label="Guided demo" className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-[8] border-t-2 border-brass bg-surface shadow-[0_-6px_20px_rgb(16_33_61/0.1)] lg:-bottom-px">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2.5 px-4 py-3 sm:px-8">
        <div className="min-w-0 flex-1 basis-64" aria-live="polite">
          <p className="flex items-center gap-3 pr-10 text-xs text-muted sm:pr-0">
            <span className="shrink-0">{s.state ? "Guided demo" : `Step ${s.n} of ${STEP_COUNT}, as ${s.role}`}</span>
            <span className="flex max-w-40 flex-1 gap-1" aria-hidden>{Array.from({ length: STEP_COUNT }, (_, i) => <span key={i} className={cx("h-1 flex-1 rounded-full", i < s.n - 1 || s.state === "done" ? "bg-settled" : i === s.n - 1 && !s.state ? "bg-brass" : "bg-line")} />)}</span>
          </p>
          <p className="mt-1 text-[15px] font-semibold">{s.title}</p>
          <p className="text-sm text-muted">{s.text}</p>
          {error && <p role="alert" className="mt-1 text-sm text-danger">{error}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2 empty:hidden">
          {here && s.milestone !== undefined && <Button variant="secondary" onClick={show}>Show me where</Button>}
          {!here && <Button variant={s.state ? "secondary" : "primary"} busy={busy} onClick={move}>{other ? `Continue as ${s.role}` : s.state ? "See the agreement" : "Go to this step"}</Button>}
          {s.state && <Button variant="secondary" disabled={busy} onClick={again}>Start again</Button>}
        </div>
        <button type="button" aria-label="Close guided demo" onClick={() => write(null)} className="absolute right-1 top-1 grid size-11 place-items-center rounded-md text-muted hover:text-ink sm:static"><X className="size-5" aria-hidden /></button>
      </div>
    </section>
  );
}
