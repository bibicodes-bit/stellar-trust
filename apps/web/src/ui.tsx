import { accountUrl, contractUrl, fromUnits, txUrl } from "@stellar-trust/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, LoaderCircle, TriangleAlert, UserRound, X } from "lucide-react";
import { Link } from "react-router";
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { api, loadSession, type Purchase, type Tx } from "./api.ts";
import { DotPicture } from "./dots.tsx";
import { signTransaction } from "./wallet.ts";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
export const short = (s: string, n = 5) => (s.length > n * 2 + 1 ? `${s.slice(0, n)}…${s.slice(-n)}` : s);

export function money(units: string | bigint, asset?: string | null) {
  const [whole, frac] = fromUnits(units).split(".");
  return `${BigInt(whole!).toLocaleString("en-US")}${frac ? `.${frac.padEnd(2, "0")}` : ""}${asset ? ` ${asset}` : ""}`;
}
export const day = (d: string) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
export const when = (d: string) =>
  new Date(d).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

type Variant = "primary" | "secondary" | "danger" | "ghost" | "light" | "outline-light";
const buttonClass = (variant: Variant, className?: string) =>
  cx(
    "inline-flex min-h-11 items-center lg:min-h-10 justify-center gap-2 rounded-full px-5 text-sm font-medium transition-colors disabled:opacity-50",
    variant === "primary" && "bg-fill text-on-fill hover:bg-fill-hover",
    variant === "secondary" && "border border-line bg-surface hover:bg-canvas",
    variant === "danger" && "border border-danger/30 bg-surface text-danger hover:bg-danger-soft",
    variant === "light" && "bg-white text-[#10213d] hover:bg-white/90",
    variant === "outline-light" && "border border-white/35 text-white hover:bg-white/10",
    variant === "ghost" && "text-muted hover:bg-canvas hover:text-ink",
    className,
  );

export function Button({ variant = "primary", busy, children, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button type="button" {...p} disabled={p.disabled || busy} className={buttonClass(variant, className)}>
      {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export const ButtonLink = ({ to, variant = "primary", children }: { to: string; variant?: Variant; children: ReactNode }) => (
  <Link to={to} className={buttonClass(variant)}>{children}</Link>
);

/** Defaults step aside when className sets its own background or padding. */
export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <section className={cx("min-w-0 rounded-2xl border", !/\bborder-/.test(className) && "border-line", !/\bbg-/.test(className) && "bg-surface", !/\bp-\d/.test(className) && "p-5", className)}>{children}</section>
);

export const Heading = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
    <h2 className="text-lg font-semibold tracking-tight">{children}</h2>
    {action}
  </div>
);

/** The gold full stop ends our own headlines. */
export const Stop = () => <span aria-hidden className="text-brass">.</span>;

/** Pages named by a person pass `plain`, so their title is shown exactly as written. */
export const Page = ({ title, lead, action, plain, children }: { title: string; plain?: boolean; lead?: ReactNode; action?: ReactNode; children: ReactNode }) => (
  <div className="mx-auto max-w-6xl px-4 py-5 sm:px-8 sm:py-7 short:sm:py-5">
    <header className="mb-5 flex sm:mb-7 short:sm:mb-5 flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="break-words text-[1.875rem] font-semibold leading-[1.1] tracking-[-0.035em] sm:text-[2.5rem] short:sm:text-4xl">{title}{!plain && <Stop />}</h1>
        {lead && <p className="mt-1.5 max-w-2xl text-[15px] text-muted">{lead}</p>}
      </div>
      {action}
    </header>
    {children}
  </div>
);

export const Empty = ({ title, children, action, picture }: { title: string; picture?: number; children?: ReactNode; action?: ReactNode }) => (
  <div className="rounded-2xl border border-line bg-surface px-6 py-8 text-center">
    {picture !== undefined && <div className="mx-auto mb-5 w-full max-w-64 rounded-2xl bg-navy p-4"><DotPicture index={picture} className="block h-32 w-full" /></div>}
    <p className="text-lg font-semibold tracking-tight">{title}</p>
    {children && <p className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

type Tone = "neutral" | "good" | "wait" | "bad" | "agent";
const TONES: Record<Tone, string> = {
  neutral: "bg-canvas text-muted ring-line",
  good: "bg-settled-soft text-settled ring-settled/20",
  wait: "bg-brass-soft text-brass-ink ring-brass/25",
  bad: "bg-danger-soft text-danger ring-danger/20",
  agent: "bg-agent-soft text-agent ring-agent/20",
};
export const Badge = ({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) => (
  <span className={cx("inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", TONES[tone])}>
    {children}
  </span>
);

const STATUS: Record<string, [string, Tone]> = {
  draft: ["Draft", "neutral"],
  created: ["Awaiting funding", "wait"],
  funded: ["In escrow", "good"],
  closed: ["Completed", "good"],
  cancelled: ["Cancelled", "neutral"],
  pending: ["Awaiting evidence", "neutral"],
  submitted: ["Ready for review", "wait"],
  released: ["Paid", "good"],
  refunded: ["Refunded", "neutral"],
  disputed: ["In dispute", "bad"],
  resolved: ["Dispute settled", "neutral"],
  active: ["Active", "good"],
  frozen: ["Frozen", "bad"],
  prepared: ["Awaiting signature", "neutral"],
  confirmed: ["Confirmed", "good"],
  failed: ["Failed", "bad"],
  paid: ["Paid", "good"],
  rejected: ["Refused by policy", "bad"],
  checking: ["Checking", "wait"],
  paying: ["Paying", "wait"],
  unconfirmed: ["Unconfirmed", "wait"],
};
export function Status({ value, tx }: { value: string; tx?: boolean }) {
  const [label, tone] = tx && value === "submitted" ? (["Submitted", "wait"] as const) : (STATUS[value] ?? [value, "neutral"]);
  return <Badge tone={tone}>{label}</Badge>;
}

export function Ref({ kind, id, label }: { kind: "tx" | "contract" | "account"; id: string; label?: string }) {
  const url = { tx: txUrl, contract: contractUrl, account: accountUrl }[kind](id);
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <a href={url} target="_blank" rel="noreferrer" title={id} className="inline-flex items-center gap-1 underline decoration-line underline-offset-4 hover:decoration-ink">
        {label ?? <span className="tabular-nums">{short(id)}</span>}
        <ExternalLink className="size-3 text-muted" aria-hidden />
      </a>
      <CopyButton value={id} />
    </span>
  );
}

export function CopyButton({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={done ? "Copied" : "Copy"}
      className="-my-2 rounded p-2.5 text-muted hover:text-ink lg:my-0 lg:p-1"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="size-3" /> : <Copy className="size-3" />}
    </button>
  );
}

/** Initials, or a person icon until there is a name. */
export const Avatar = ({ name, className = "" }: { name?: string; className?: string }) => {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  const initials = [words[0], words.length > 1 ? words.at(-1) : ""].map((w) => (w ? [...w][0] : "")).join("").toUpperCase();
  return <span aria-hidden className={cx("grid shrink-0 place-items-center rounded-full bg-brass-soft font-semibold text-ink ring-1 ring-inset ring-brass/40", className)}>{initials || <UserRound className="size-1/2" />}</span>;
};

export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-xs text-muted">{label}</dt>
    <dd className="mt-0.5 break-words text-sm font-medium">{children}</dd>
  </div>
);

export const Notice = ({ tone = "wait", children }: { tone?: "wait" | "busy" | "bad" | "good"; children: ReactNode }) => (
  <div role={tone === "bad" ? "alert" : "status"} className={cx("flex gap-2.5 rounded-xl px-3.5 py-3 text-sm ring-1 ring-inset", TONES[tone === "busy" ? "wait" : tone])}>
    {tone === "good" ? <Check className="mt-0.5 size-4 shrink-0" aria-hidden /> : tone === "busy" ? <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
    <div className="min-w-0 break-words">{children}</div>
  </div>
);

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {hint && <p className="text-xs text-muted">{hint}</p>}
      <div className="mt-1.5">{children(id)}</div>
    </div>
  );
}
/** 16px on touch layouts: iOS zooms the page into any smaller field. */
export const inputClass =
  "block w-full min-h-11 rounded-xl border border-line bg-surface px-3.5 py-2 text-base lg:min-h-10 lg:text-[15px] placeholder:text-muted/70 focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink";

export function Modal({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) ref.current?.showModal();
    else ref.current?.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink backdrop:bg-black/50">
      {open && (
        <div className="p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 className="text-lg font-semibold">{title}</h2>
            <button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 text-muted hover:text-ink"><X className="size-5" /></button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function Bar({ value, max, tone = "bg-fill", label }: { value: bigint; max: bigint; tone?: string; label: string }) {
  const pct = max > 0n ? Math.min(100, Number((value * 1000n) / max) / 10) : 0;
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-line/70">
      <div className={cx("h-full rounded-full", tone)} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Reloads everything after a change. The data set is small and local. */
export function useRefresh() {
  const q = useQueryClient();
  return () => q.invalidateQueries();
}

const STEPS = { preparing: "Preparing", signing: "Waiting for your signature", submitting: "Confirming on Stellar" };

/** Prepare on the server, sign in the wallet, submit, and wait for the ledger. */
export function useTx(path: string) {
  const refresh = useRefresh();
  const [step, setStep] = useState<keyof typeof STEPS | null>(null);
  const m = useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      setStep("preparing");
      const p = await api<{ id: string; xdr: string }>(path, body);
      setStep("signing");
      const signedXdr = await signTransaction(loadSession()!.account, p.xdr);
      setStep("submitting");
      const tx = await api<Tx>(`/tx/${p.id}/submit`, { signedXdr });
      if (tx.status === "failed") throw new Error(tx.error ?? "The transaction failed");
      return tx;
    },
    onSettled: () => {
      setStep(null);
      return refresh();
    },
  });
  return { ...m, step: step && STEPS[step] };
}

export function TxNotice({ tx }: { tx: ReturnType<typeof useTx> }) {
  if (tx.step) return <Notice tone="busy">{tx.step}…</Notice>;
  if (tx.error) return <Notice tone="bad">{tx.error.message}</Notice>;
  if (tx.data)
    return tx.data.status === "confirmed" ? (
      <Notice tone="good">Confirmed on Stellar. <Ref kind="tx" id={tx.data.hash} label="View transaction" /></Notice>
    ) : (
      <Notice>Submitted, but not confirmed yet. This page updates when it is. <Ref kind="tx" id={tx.data.hash} label="View transaction" /></Notice>
    );
  return null;
}

export const TX_LABEL: Record<string, string> = {
  "escrow.create": "Agreement created",
  "escrow.fund": "Escrow funding",
  "escrow.cancel": "Agreement cancelled",
  "escrow.submit": "Evidence submitted",
  "escrow.approve": "Milestone release",
  "escrow.refund": "Refund",
  "escrow.dispute": "Dispute opened",
  "escrow.resolve": "Dispute ruling",
  "escrow.resolve_timeout": "Dispute split",
  "agent.deploy": "Agent vault funding",
  "agent.freeze": "Agent frozen",
  "agent.unfreeze": "Agent unfrozen",
  "agent.set_policy": "Agent limits changed",
  "agent.withdraw": "Agent vault withdrawal",
};

export function PolicyChecks({ checks }: { checks: Purchase["request"]["checks"] }) {
  return (
    <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
      {checks.map((c) => (
        <li key={c.id} className={cx("flex items-center gap-2", !c.passed && "font-medium text-danger")}>
          {c.passed ? <Check className="size-4 shrink-0 text-settled" aria-label="Passed" /> : <X className="size-4 shrink-0" aria-label="Failed" />}
          {c.label}
        </li>
      ))}
    </ul>
  );
}

export function PurchaseRow({ p }: { p: Purchase }) {
  const { request: r, receipt } = p;
  return (
    <details className="group border-t border-line first:border-t-0">
      <summary className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm">
        <span className="min-w-0 flex-1 font-medium">Document Verification{p.agentName && <span className="font-normal text-muted"> by {p.agentName}</span>}</span>
        <span className="tabular-nums">{r.amount ? money(r.amount, r.asset) : "No price yet"}</span>
        <Status value={r.status} />
      </summary>
      <div className="space-y-4 pb-5">
        {r.error && <Notice tone="bad">{r.error}</Notice>}
        {r.checks.length > 0 && <PolicyChecks checks={r.checks} />}
        {receipt && (
          <dl className="grid gap-4 sm:grid-cols-3">
            <Fact label="x402 payment"><Ref kind="tx" id={receipt.txHash} /></Fact>
            <Fact label="Paid from vault"><Ref kind="contract" id={receipt.payer} /></Fact>
            <Fact label="Facilitator">{new URL(receipt.facilitator).host}</Fact>
          </dl>
        )}
        <p className="text-xs text-muted">{when(r.createdAt)}</p>
      </div>
    </details>
  );
}
