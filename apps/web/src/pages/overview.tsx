import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { DotField } from "../dots.tsx";
import { Footer } from "../footer.tsx";
import { StartGuide } from "../guide.tsx";
import { api, loadSession, type Agent, type Agreement, type Overview } from "../api.ts";
import { Badge, Bar, ButtonLink, Card, cx, day, Heading, money, Notice, Page, Status, Stop } from "../ui.tsx";

const LIVE = ["pending", "submitted", "disputed"];
const sum = (n: bigint[]) => n.reduce((a, b) => a + b, 0n);
/** Totals are never added across different assets. */
function byAsset<T extends { asset: string }>(rows: T[], value: (r: T) => bigint): string {
  const assets = [...new Set(rows.map((r) => r.asset))];
  return assets.map((a) => money(sum(rows.filter((r) => r.asset === a).map(value)), a)).join(" + ") || "0";
}
const held = (a: Agreement) => sum(a.milestones.filter((m) => LIVE.includes(m.status)).map((m) => BigInt(m.amount)));

export const OverviewPage = () => (
  <div className="flex flex-col lg:min-h-screen">
    <div className="flex-1"><Content /></div>
    <Footer />
  </div>
);

function Content() {
  const { address: me, kind } = loadSession()!.account;
  const { data, error } = useQuery({ queryKey: ["overview"], queryFn: () => api<Overview>("/overview") });
  if (error) return <Page title="Overview"><Notice tone="bad">{error.message}</Notice></Page>;
  if (!data) return <Page title="Overview"><p className="text-muted">Loading…</p></Page>;

  const funded = data.agreements.filter((a) => a.status === "funded");
  const agents = data.agents.filter((a) => a.status !== "draft");
  const todo = attention(data, me);
  if (!data.agreements.length && !data.agents.length)
    return (
      <Page title="Overview">
        <section className="overflow-hidden rounded-2xl bg-navy text-white">
          <div className="px-6 pt-7 sm:px-8 short:pt-5">
            <h2 className="text-2xl font-semibold tracking-[-0.03em]">Start with an agreement<Stop /></h2>
            <p className="mt-1.5 max-w-xl text-[15px] text-white/75">Set milestones with a supplier, fund the escrow, then authorize an agent to check their documents.</p>
            <div className="mt-4 flex flex-wrap gap-2"><ButtonLink variant="light" to="/agreements/new">Create an agreement</ButtonLink>{kind === "demo" && <StartGuide variant="outline-light" />}</div>
          </div>
          <DotField onNavy className="mt-2 block h-20 w-full short:h-12" />
        </section>
        <div className="mt-5">
          <Card>
            <Heading>How a payment works</Heading>
            <ol className="grid gap-x-8 gap-y-5 md:grid-cols-2">
              {STEPS.map(([title, text], i) => (
                <li key={title} className="flex gap-4">
                  <span aria-hidden className="mt-1 shrink-0 text-xs font-medium text-brass tabular-nums">0{i + 1}</span>
                  <div className="min-w-0"><h3 className="text-[15px] font-medium">{title}</h3><p className="mt-0.5 text-sm text-muted">{text}</p></div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </Page>
    );
  return (
    <Page title="Overview" action={<ButtonLink to="/agreements/new">New agreement</ButtonLink>}>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="flex flex-col overflow-hidden border-navy bg-navy text-white lg:col-span-1">
          <p className="text-sm text-white/70">Held in escrow</p>
          <p className="mt-1 text-4xl font-semibold tracking-[-0.035em] tabular-nums">{byAsset(funded, held)}</p>
          <p className="mt-4 text-sm text-white/70">{funded.length} active {funded.length === 1 ? "agreement" : "agreements"}</p>
          <dl className="mt-5 space-y-2 border-t border-white/15 pt-4 text-sm">
            <div className="flex justify-between gap-4"><dt className="text-white/70">Agent budgets</dt><dd className="tabular-nums">{byAsset(agents, (a) => BigInt(a.budget))}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-white/70">Spent by agents</dt><dd className="tabular-nums">{byAsset(agents, (a) => BigInt(a.spent))}</dd></div>
          </dl>
          <DotField onNavy className="-mx-5 -mb-5 mt-auto block h-16 w-[calc(100%+2.5rem)] pt-3" />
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
        <EscrowMoney agreements={data.agreements} />
        <Deadlines agreements={data.agreements} />
      </div>
    </Page>
  );
}

export const STEPS = [
  ["Agree on milestones", "Set an amount, a condition and a deadline for each part of the order."],
  ["Fund the escrow", "The contract holds the money. The supplier cannot take it without your approval or a dispute ruling, and Stellar Trust cannot take it at all."],
  ["Check the evidence", "The supplier adds documents. An agent can buy a verification report within the budget you set."],
  ["Approve and pay", "You sign to release each milestone. If you disagree, open a dispute and the arbiter decides."],
];

const SPLIT = [
  { label: "Paid to suppliers", tone: "bg-settled", has: ["released"] },
  { label: "Still held", tone: "bg-fill", has: LIVE },
  { label: "Refunded to buyers", tone: "bg-muted", has: ["refunded"] },
  { label: "Settled by a dispute ruling", tone: "bg-brass", has: ["resolved"] },
];

function EscrowMoney({ agreements }: { agreements: Agreement[] }) {
  const funded = agreements.filter((a) => a.status === "funded" || a.status === "closed");
  return (
    <Card className="lg:col-span-2">
      <Heading>Where escrow money stands</Heading>
      {!funded.length && <p className="text-[15px] text-muted">No agreement has been funded yet.</p>}
      <div className="space-y-6">
        {[...new Set(funded.map((a) => a.asset))].map((asset) => {
          const all = funded.filter((a) => a.asset === asset).flatMap((a) => a.milestones);
          const parts = SPLIT.map((s) => {
            const ms = all.filter((m) => s.has.includes(m.status));
            return { ...s, count: ms.length, amount: sum(ms.map((m) => BigInt(m.amount))) };
          }).filter((p) => p.count);
          const total = sum(parts.map((p) => p.amount));
          return (
            <div key={asset}>
              <p className="text-sm text-muted"><span className="text-xl font-semibold text-ink tabular-nums">{money(total, asset)}</span> funded in total</p>
              <div className="mt-3 flex gap-1" aria-hidden>
                {parts.map((p) => <span key={p.label} style={{ flexGrow: Number((p.amount * 1000n) / (total || 1n)) || 1 }} className={cx("h-2.5 basis-0 rounded-full", p.tone)} />)}
              </div>
              <dl className="mt-3 divide-y divide-line text-sm">
                {parts.map((p) => (
                  <div key={p.label} className="flex items-center gap-3 py-2.5">
                    <dt className="flex min-w-0 flex-1 items-center gap-2.5"><span className={cx("size-2.5 shrink-0 rounded-full", p.tone)} aria-hidden />{p.label}</dt>
                    <dd className="shrink-0 text-right"><span className="font-medium tabular-nums">{money(p.amount, asset)}</span><span className="block text-xs text-muted">{p.count} {p.count === 1 ? "milestone" : "milestones"}</span></dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Deadlines({ agreements }: { agreements: Agreement[] }) {
  const next = agreements
    .filter((a) => a.status === "funded")
    .flatMap((a) => a.milestones.filter((m) => LIVE.includes(m.status)).map((m) => ({ a, m })))
    .sort((x, y) => Date.parse(x.m.deadline) - Date.parse(y.m.deadline))
    .slice(0, 5);
  return (
    <Card>
      <Heading>Next deadlines</Heading>
      {next.length ? (
        <ul className="divide-y divide-line text-sm">
          {next.map(({ a, m }) => (
            <li key={a.id + m.index}>
              <Link to={`/agreements/${a.id}`} className="block py-3">
                <span className="flex justify-between gap-3 font-medium"><span className="min-w-0 truncate">{m.title}</span><span className="shrink-0 tabular-nums">{money(m.amount, a.asset)}</span></span>
                <span className="mt-0.5 block truncate text-muted">{a.title}</span>
                <span className="mt-1.5 flex flex-wrap items-center gap-2"><Status value={m.status} />{Date.parse(m.deadline) < Date.now() ? <Badge tone="bad">Was due {day(m.deadline)}</Badge> : <span className="text-muted">Due {day(m.deadline)}</span>}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="text-[15px] text-muted">No open milestones.</p>}
    </Card>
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
