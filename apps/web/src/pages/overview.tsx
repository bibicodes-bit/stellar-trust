import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { api, loadSession, type Agent, type Agreement, type Overview } from "../api.ts";
import { Bar, Button, ButtonLink, Card, cx, day, Empty, Heading, money, Notice, Page, PurchaseRow, Ref, Status, TX_LABEL } from "../ui.tsx";

const LIVE = ["pending", "submitted", "disputed"];
const sum = (n: bigint[]) => n.reduce((a, b) => a + b, 0n);
/** Totals are never added across different assets. */
function byAsset<T extends { asset: string }>(rows: T[], value: (r: T) => bigint): string {
  const assets = [...new Set(rows.map((r) => r.asset))];
  return assets.map((a) => money(sum(rows.filter((r) => r.asset === a).map(value)), a)).join(" + ") || "0";
}
const held = (a: Agreement) => sum(a.milestones.filter((m) => LIVE.includes(m.status)).map((m) => BigInt(m.amount)));

export function OverviewPage() {
  const me = loadSession()!.account.address;
  const { data, error } = useQuery({ queryKey: ["overview"], queryFn: () => api<Overview>("/overview") });
  if (error) return <Page title="Overview"><Notice tone="bad">{error.message}</Notice></Page>;
  if (!data) return <Page title="Overview"><p className="text-muted">Loading…</p></Page>;

  const funded = data.agreements.filter((a) => a.status === "funded");
  const agents = data.agents.filter((a) => a.status !== "draft");
  const todo = attention(data, me);
  if (!data.agreements.length && !data.agents.length)
    return (
      <Page title="Overview">
        <Empty title="Start with an agreement" action={<ButtonLink to="/agreements/new">Create an agreement</ButtonLink>}>
          Set milestones with a supplier, fund the escrow, then authorize an agent to check their documents.
        </Empty>
      </Page>
    );
  const payments = data.transactions.filter((t) => t.amount && t.status === "confirmed").slice(0, 5);
  return (
    <Page title="Overview" action={<ButtonLink to="/agreements/new">New agreement</ButtonLink>}>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="border-navy bg-navy text-white lg:col-span-1">
          <p className="text-sm text-white/70">Held in escrow</p>
          <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{byAsset(funded, held)}</p>
          <p className="mt-4 text-sm text-white/70">{funded.length} active {funded.length === 1 ? "agreement" : "agreements"}</p>
          <dl className="mt-5 space-y-2 border-t border-white/15 pt-4 text-sm">
            <div className="flex justify-between gap-4"><dt className="text-white/70">Agent budgets</dt><dd className="tabular-nums">{byAsset(agents, (a) => BigInt(a.budget))}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-white/70">Spent by agents</dt><dd className="tabular-nums">{byAsset(agents, (a) => BigInt(a.spent))}</dd></div>
          </dl>
        </Card>
        <Card className="lg:col-span-2">
          <Heading>Needs your attention</Heading>
          {todo.length ? (
            <ul className="divide-y divide-line">
              {todo.map((t) => (
                <li key={t.to + t.text}>
                  <Link to={t.to} className="group flex min-h-12 items-center gap-3 py-2.5 text-[15px]">
                    <span className={cx("size-2 shrink-0 rounded-full", t.urgent ? "bg-danger" : "bg-brass")} />
                    <span className="min-w-0 flex-1">{t.text}</span>
                    <ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="text-[15px] text-muted">Nothing is waiting on you.</p>}
        </Card>
        <Card className="lg:col-span-2">
          <Heading action={<Link to="/agreements" className="text-sm text-muted hover:text-ink">All agreements</Link>}>Milestone progress</Heading>
          <div className="space-y-5">
            {data.agreements.slice(0, 4).map((a) => <Progress key={a.id} a={a} />)}
            {!data.agreements.length && <p className="text-[15px] text-muted">No agreements yet.</p>}
          </div>
        </Card>
        <Card>
          <Heading action={<Link to="/agents" className="text-sm text-muted hover:text-ink">All agents</Link>}>Agent budgets</Heading>
          <div className="space-y-5">
            {agents.slice(0, 4).map((a) => <Budget key={a.id} a={a} />)}
            {!agents.length && <p className="text-[15px] text-muted">No agent is authorized. <Link className="underline underline-offset-4" to="/agents/new">Create one</Link></p>}
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <Heading action={<Link to="/payments" className="text-sm text-muted hover:text-ink">All payments</Link>}>Recent escrow and vault payments</Heading>
          {payments.length ? (
            <ul className="divide-y divide-line text-sm">
              {payments.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                  <span className="min-w-0 flex-1 font-medium">{TX_LABEL[t.kind]}</span>
                  <span className="tabular-nums">{money(t.amount!, t.asset)}</span>
                  <Ref kind="tx" id={t.hash} />
                </li>
              ))}
            </ul>
          ) : <p className="text-[15px] text-muted">No confirmed payments yet.</p>}
        </Card>
        <Card>
          <Heading>Recent service purchases</Heading>
          {data.purchases.slice(0, 4).map((p) => <PurchaseRow key={p.request.id} p={p} />)}
          {!data.purchases.length && <p className="text-[15px] text-muted">Your agents have not bought anything.</p>}
        </Card>
      </div>
    </Page>
  );
}

export function Progress({ a }: { a: Agreement }) {
  return (
    <Link to={`/agreements/${a.id}`} className="block">
      <span className="flex flex-wrap items-baseline justify-between gap-x-4 text-[15px]">
        <span className="min-w-0 truncate font-medium">{a.title}</span>
        <span className="text-sm text-muted tabular-nums">{money(a.total, a.asset)}</span>
      </span>
      <span className="mt-2 flex gap-1" aria-hidden>
        {a.milestones.map((m) => (
          <span key={m.index} style={{ flexGrow: Number(BigInt(m.amount) / 10_000n) || 1 }} className={cx("h-2 basis-0 rounded-full", { released: "bg-settled", submitted: "bg-brass", disputed: "bg-danger", resolved: "bg-muted", refunded: "bg-muted" }[m.status as string] ?? "bg-line")} />
        ))}
      </span>
      <span className="mt-1.5 block text-sm text-muted">
        {a.status === "funded" ? `${a.milestones.filter((m) => !LIVE.includes(m.status)).length} of ${a.milestones.length} milestones settled` : <Status value={a.status} />}
      </span>
    </Link>
  );
}

export const Budget = ({ a }: { a: Agent }) => (
  <Link to={`/agents/${a.id}`} className="block">
    <span className="flex items-baseline justify-between gap-3 text-[15px]"><span className="min-w-0 truncate font-medium">{a.name}</span><Status value={a.status} /></span>
    <span className="mt-2 block"><Bar value={BigInt(a.spent)} max={BigInt(a.budget)} tone="bg-agent" label={`${a.name} budget used`} /></span>
    <span className="mt-1.5 block text-sm text-muted tabular-nums">{money(a.spent)} of {money(a.budget, a.asset)} spent, until {day(a.expiresAt)}</span>
  </Link>
);

function attention(d: Overview, me: string) {
  const out: { text: string; to: string; urgent?: boolean }[] = [];
  for (const a of d.agreements) {
    const to = `/agreements/${a.id}`;
    if (a.buyer === me && a.status === "draft") out.push({ to, text: `Review and create “${a.title}” on Stellar` });
    if (a.buyer === me && a.status === "created") out.push({ to, text: `Fund “${a.title}” with ${money(a.total, a.asset)}` });
    if (a.status !== "funded") continue;
    for (const m of a.milestones) {
      if (m.status === "submitted" && a.buyer === me) out.push({ to, text: `Review evidence for “${m.title}” (${money(m.amount, a.asset)})` });
      if (m.status === "disputed") out.push({ to, urgent: true, text: a.arbiter === me ? `Rule on the dispute over “${m.title}”` : `“${m.title}” is in dispute` });
    }
    const next = a.milestones.find((m) => m.status === "pending");
    if (next && a.seller === me) out.push({ to, text: `Submit evidence for “${next.title}” by ${day(next.deadline)}` });
  }
  for (const g of d.agents) if (g.status === "draft") out.push({ to: `/agents/${g.id}`, text: `Authorize the agent “${g.name}”` });
  return out;
}
