import { agentInputSchema } from "@stellar-trust/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, type Agent, type AgentDetail, type AppConfig } from "../api.ts";
import { Bar, Button, ButtonLink, Card, day, Empty, Fact, Field, Heading, inputClass, Modal, money, Notice, Page, PurchaseRow, Ref, short, Status, TX_LABEL, TxNotice, useRefresh, useTx, when } from "../ui.tsx";
import { Budget } from "./overview.tsx";

export function AgentsPage() {
  const { data, error } = useQuery({ queryKey: ["agents"], queryFn: () => api<Agent[]>("/agents") });
  return (
    <Page title="Agents" lead="Each agent spends from its own vault contract, which refuses any payment outside the limits you sign." action={<ButtonLink to="/agents/new">New agent</ButtonLink>}>
      {error && <Notice tone="bad">{error.message}</Notice>}
      {data && !data.length && <Empty picture={1} title="No agents yet" action={<ButtonLink to="/agents/new">Create an agent</ButtonLink>}>Give one a budget, a per-payment limit and the services it may pay.</Empty>}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{data?.map((a) => <Card key={a.id}><Budget a={a} /></Card>)}</div>
    </Page>
  );
}

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA");
const endOfDay = (d: string) => new Date(`${d}T23:59:59`).toISOString();

export function NewAgentPage() {
  const nav = useNavigate();
  const refresh = useRefresh();
  const cfg = useQuery({ queryKey: ["config"], queryFn: () => api<AppConfig>("/config"), staleTime: Infinity });
  const [f, set] = useState({ name: "Procurement Assistant", purpose: "Checks supplier documents before I approve a milestone.", asset: "XLM", maxPerPayment: "5", budget: "20", expires: inDays(30) });
  const [services, setServices] = useState<string[] | null>(null);
  const chosen = services ?? cfg.data?.services.map((s) => s.id) ?? [];
  const m = useMutation({
    mutationFn: () => {
      const r = agentInputSchema.safeParse({ ...f, expiresAt: f.expires ? endOfDay(f.expires) : "", serviceIds: chosen });
      if (!r.success) throw new Error(r.error.issues[0]!.message);
      return api<{ id: string }>("/agents", r.data);
    },
    onSuccess: ({ id }) => { nav(`/agents/${id}`); void refresh(); },
  });
  const text = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value }), className: inputClass });
  return (
    <Page title="New agent" lead="You will review these limits and sign once. After that, only you can change them.">
      <form className="max-w-2xl space-y-5" onSubmit={(e: FormEvent) => { e.preventDefault(); m.mutate(); }}>
        <Card className="space-y-5">
          <Field label="Name">{(id) => <input id={id} {...text("name")} />}</Field>
          <Field label="Purpose">{(id) => <textarea id={id} rows={2} {...text("purpose")} />}</Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Total budget">{(id) => <input id={id} inputMode="decimal" {...text("budget")} />}</Field>
            <Field label="Limit per payment">{(id) => <input id={id} inputMode="decimal" {...text("maxPerPayment")} />}</Field>
            <Field label="Asset">{(id) => <select id={id} {...text("asset")}><option value="XLM">XLM (Testnet)</option><option value="USDC">USDC (Testnet)</option></select>}</Field>
            <Field label="Expires">{(id) => <input id={id} type="date" min={inDays(1)} {...text("expires")} />}</Field>
          </div>
          <fieldset>
            <legend className="text-sm font-medium">Services it may pay</legend>
            {cfg.data?.services.map((s) => (
              <label key={s.id} className="mt-2 flex gap-3 rounded-xl border border-line p-3 text-sm">
                <input type="checkbox" className="mt-0.5 size-4 accent-fill" checked={chosen.includes(s.id)} onChange={(e) => setServices(e.target.checked ? [...chosen, s.id] : chosen.filter((x) => x !== s.id))} />
                <span><span className="font-medium">{s.name}</span> <span className="text-muted">Demo service. {s.description}</span></span>
              </label>
            ))}
          </fieldset>
        </Card>
        {m.error && <Notice tone="bad">{m.error.message}</Notice>}
        <Button type="submit" busy={m.isPending}>Review agent</Button>
      </form>
    </Page>
  );
}

export function AgentPage() {
  const { id } = useParams();
  const { data: a, error } = useQuery({ queryKey: ["agent", id], queryFn: () => api<AgentDetail>(`/agents/${id}`) });
  const tx = useTx(`/agents/${id}/tx`);
  const [edit, setEdit] = useState(false);
  const refresh = useRefresh();
  const sync = useMutation({ mutationFn: () => api(`/agents/${id}/sync`, {}), onSettled: refresh });
  if (error) return <Page title="Agent"><Notice tone="bad">{error.message}</Notice></Page>;
  if (!a) return <Page title="Agent"><p className="text-muted">Loading…</p></Page>;
  const left = BigInt(a.budget) - BigInt(a.spent);
  const expired = new Date(a.expiresAt) < new Date();
  return (
    <Page plain title={a.name} lead={a.purpose} action={<div className="flex items-center gap-2"><Status value={a.status} />{expired && <Status value="Expired" />}</div>}>
      <div className="sticky top-[calc(4rem+env(safe-area-inset-top))] z-[5] lg:top-3 mb-5 empty:hidden"><TxNotice tx={tx} /></div>
      {a.status === "draft" && (
        <Card className="mb-5 border-brass/40 bg-brass-soft">
          <h2 className="font-semibold">Authorize this agent</h2>
          <p className="mt-1 max-w-2xl text-[15px]">
            You will sign one transaction. It creates a vault contract with the limits below and moves {money(a.budget, a.asset)} into it. The agent can spend only that, only on approved services, until {day(a.expiresAt)}. You can freeze it or withdraw at any time.
          </p>
          <Button className="mt-4" busy={tx.isPending} onClick={() => tx.mutate({ action: "deploy" })}>Authorize and fund {money(a.budget, a.asset)}</Button>
        </Card>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <Heading>Budget</Heading>
          <p className="text-3xl font-semibold tracking-tight tabular-nums">{money(left, a.asset)} <span className="text-base font-normal text-muted">left of {money(a.budget)}</span></p>
          <div className="mt-4"><Bar value={BigInt(a.spent)} max={BigInt(a.budget)} tone="bg-agent" label="Budget used" /></div>
          <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Fact label="Spent">{money(a.spent, a.asset)}</Fact>
            <Fact label="Limit per payment">{money(a.maxPerPayment, a.asset)}</Fact>
            <Fact label="In the vault">{money(a.vaultBalance, a.asset)}</Fact>
            <Fact label="Expires">{day(a.expiresAt)}</Fact>
          </dl>
        </Card>
        <Card>
          <Heading>Enforced on-chain</Heading>
          <dl className="space-y-3">
            <Fact label="Vault contract">{a.vaultId ? <Ref kind="contract" id={a.vaultId} /> : "Created when you authorize"}</Fact>
            <Fact label="Agent key"><span title={a.publicKey}>{short(a.publicKey)}</span></Fact>
            <Fact label="May pay">{a.recipients.map((r) => <Ref key={r} kind="account" id={r} />)}</Fact>
            <Fact label="Network">Stellar Testnet</Fact>
          </dl>
          {a.vaultId && (
            <div className="mt-5 flex flex-wrap gap-2">
              {a.status === "frozen"
                ? <Button variant="secondary" disabled={tx.isPending} onClick={() => tx.mutate({ action: "unfreeze" })}>Unfreeze</Button>
                : <Button variant="danger" disabled={tx.isPending} onClick={() => tx.mutate({ action: "freeze" })}>Freeze</Button>}
              <Button variant="secondary" disabled={tx.isPending} onClick={() => setEdit(true)}>Change limits</Button>
              <Button variant="secondary" disabled={tx.isPending || a.vaultBalance === "0"} onClick={() => tx.mutate({ action: "withdraw" })}>Withdraw all</Button>
              <Button variant="ghost" busy={sync.isPending} onClick={() => sync.mutate()}>Refresh from chain</Button>
            </div>
          )}
        </Card>
        <Card className="lg:col-span-2">
          <Heading>Service payments</Heading>
          {a.requests.length ? a.requests.map((p) => <PurchaseRow key={p.request.id} p={p} />) : <p className="text-[15px] text-muted">None yet. Ask this agent to verify a document from an agreement's milestone.</p>}
        </Card>
        <Card>
          <Heading>Owner actions</Heading>
          <ul className="space-y-3 text-sm">
            {a.transactions.filter((t) => t.status !== "prepared").map((t) => (
              <li key={t.id}><span className="flex justify-between gap-3"><span className="font-medium">{TX_LABEL[t.kind]}</span><Status value={t.status} tx /></span><span className="flex justify-between gap-3 text-muted">{when(t.createdAt)}<Ref kind="tx" id={t.hash} /></span></li>
            ))}
          </ul>
        </Card>
      </div>
      <Limits a={a} open={edit} onClose={() => setEdit(false)} onSave={(v) => { setEdit(false); tx.mutate({ action: "set_policy", ...v }); }} />
    </Page>
  );
}

function Limits({ a, open, onClose, onSave }: { a: AgentDetail; open: boolean; onClose: () => void; onSave: (v: { budget: string; maxPerPayment: string; expiresAt: string }) => void }) {
  const plain = (u: string) => money(u).replaceAll(",", "");
  const [f, set] = useState({ budget: plain(a.budget), maxPerPayment: plain(a.maxPerPayment), expires: new Date(a.expiresAt).toLocaleDateString("en-CA") });
  return (
    <Modal title="Change limits" open={open} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ budget: f.budget, maxPerPayment: f.maxPerPayment, expiresAt: endOfDay(f.expires) }); }}>
        <Field label={`Total budget (${a.asset})`} hint={`${money(a.spent)} is already spent. Raising the budget does not add funds to the vault.`}>{(id) => <input id={id} required inputMode="decimal" className={inputClass} value={f.budget} onChange={(e) => set({ ...f, budget: e.target.value })} />}</Field>
        <Field label={`Limit per payment (${a.asset})`}>{(id) => <input id={id} required inputMode="decimal" className={inputClass} value={f.maxPerPayment} onChange={(e) => set({ ...f, maxPerPayment: e.target.value })} />}</Field>
        <Field label="Expires">{(id) => <input id={id} required type="date" min={inDays(1)} className={inputClass} value={f.expires} onChange={(e) => set({ ...f, expires: e.target.value })} />}</Field>
        <Button type="submit">Sign new limits</Button>
      </form>
    </Modal>
  );
}
