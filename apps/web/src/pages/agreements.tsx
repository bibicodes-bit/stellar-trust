import { type AgreementDraft, agreementInputSchema, fromUnits, toUnits } from "@stellar-trust/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { AI_COMPANY, type Agent, type AgreementDetail, api, type Agreement, type Analysis, type AppConfig, type DraftResponse, type Evidence, loadSession, type Milestone, type Purchase, type ServiceResponse } from "../api.ts";
import { MoneyFlow } from "../money-flow.tsx";
import { Badge, Button, ButtonLink, Card, cx, day, Empty, Fact, Field, Heading, inputClass, Modal, money, Notice, Page, PurchaseRow, Ref, short, Status, TX_LABEL, TxNotice, useRefresh, useTx, when } from "../ui.tsx";
import { demoAddresses } from "../wallet.ts";
import { Progress } from "./overview.tsx";

export function AgreementsPage() {
  const { data, error } = useQuery({ queryKey: ["agreements"], queryFn: () => api<Agreement[]>("/agreements") });
  return (
    <Page title="Agreements" action={<ButtonLink to="/agreements/new">New agreement</ButtonLink>}>
      {error && <Notice tone="bad">{error.message}</Notice>}
      {data && !data.length && <Empty picture={0} title="No agreements yet" action={<ButtonLink to="/agreements/new">Create an agreement</ButtonLink>}>Agreements where you are the buyer, seller or arbiter appear here.</Empty>}
      <div className="grid gap-5 md:grid-cols-2">{data?.map((a) => <Card key={a.id}><Progress a={a} /></Card>)}</div>
    </Page>
  );
}

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA");
const EXAMPLE = "I need a supplier agreement worth 2,000 XLM for solar equipment. Release 500 when the order is confirmed, 700 after production, and 800 after delivery.";

export function NewAgreementPage() {
  const nav = useNavigate();
  const refresh = useRefresh();
  const given = (useLocation().state as { draft?: AgreementDraft } | null)?.draft;
  const demo = loadSession()!.account.kind === "demo" ? demoAddresses() : null;
  const [f, set] = useState({
    title: "", description: "", asset: "XLM", total: "",
    seller: demo?.Supplier ?? "", arbiter: demo?.Arbiter ?? "",
    milestones: [{ title: "", condition: "", amount: "", deadline: inDays(14) }],
    ...(given ? fromDraft(given) : {}),
  });
  const [prompt, setPrompt] = useState(EXAMPLE);
  const ai = useQuery({ queryKey: ["config"], queryFn: () => api<AppConfig>("/config"), staleTime: Infinity }).data?.ai;
  const draft = useMutation({
    mutationFn: () => api<DraftResponse>("/ai/draft", { prompt }),
    onSuccess: (r) => set((x) => ({ ...x, ...fromDraft(r.draft) })),
  });
  const save = useMutation({
    mutationFn: () => {
      const r = agreementInputSchema.safeParse({ ...f, milestones: f.milestones.map((m) => ({ ...m, deadline: m.deadline ? new Date(`${m.deadline}T23:59:59`).toISOString() : "" })) });
      if (!r.success) throw new Error(r.error.issues[0]!.message);
      return api<{ id: string }>("/agreements", r.data);
    },
    onSuccess: ({ id }) => { nav(`/agreements/${id}`); void refresh(); },
  });
  const bind = (k: "title" | "description" | "asset" | "total" | "seller" | "arbiter") => ({ value: f[k], className: inputClass, onChange: (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value }) });
  const edit = (i: number, v: Partial<(typeof f.milestones)[number]>) => set({ ...f, milestones: f.milestones.map((m, n) => (n === i ? { ...m, ...v } : m)) });
  let sum = "";
  try { sum = fromUnits(f.milestones.reduce((s, m) => s + toUnits(m.amount || "0"), 0n)); } catch { /* shown when saving */ }
  const notes = draft.data?.draft ?? given;
  // The drafter never knows the addresses, but the form may already have them.
  const missing = (notes?.missing ?? []).filter((x) => !(f.seller && /seller/i.test(x)) && !(f.arbiter && /arbiter/i.test(x)));
  return (
    <Page title="New agreement" lead="Nothing goes on Stellar until you review the draft and sign it.">
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <form className="space-y-5" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
          <Card className="space-y-5">
            <Field label="Title">{(id) => <input id={id} placeholder="Solar equipment supply" {...bind("title")} />}</Field>
            <Field label="Description">{(id) => <textarea id={id} rows={3} {...bind("description")} />}</Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Total">{(id) => <input id={id} inputMode="decimal" placeholder="2000" {...bind("total")} />}</Field>
              <Field label="Asset">{(id) => <select id={id} {...bind("asset")}><option value="XLM">XLM (Testnet)</option><option value="USDC">USDC (Testnet)</option></select>}</Field>
            </div>
            <Field label="Seller's Stellar address">{(id) => <input id={id} spellCheck={false} placeholder="G…" {...bind("seller")} />}</Field>
            <Field label="Arbiter's Stellar address" hint="An independent account that both sides trust. It can only split a milestone that is in dispute.">{(id) => <input id={id} spellCheck={false} placeholder="G…" {...bind("arbiter")} />}</Field>
          </Card>
          <Card>
            <Heading action={<span className={cx("text-sm tabular-nums", sum && f.total && sum !== f.total.trim() ? "font-medium text-danger" : "text-muted")}>{sum || "0"} of {f.total || "0"} {f.asset} allocated</span>}>Milestones</Heading>
            <ol className="space-y-5">
              {f.milestones.map((m, i) => (
                <li key={i} className="grid gap-4 border-t border-line pt-5 first:border-0 first:pt-0 sm:grid-cols-2">
                  <div className="sm:col-span-2"><Field label={`Milestone ${i + 1}`}>{(id) => <input id={id} className={inputClass} value={m.title} onChange={(e) => edit(i, { title: e.target.value })} />}</Field></div>
                  <Field label="Amount">{(id) => <input id={id} inputMode="decimal" className={inputClass} value={m.amount} onChange={(e) => edit(i, { amount: e.target.value })} />}</Field>
                  <Field label="Deadline">{(id) => <input id={id} type="date" min={inDays(1)} className={inputClass} value={m.deadline} onChange={(e) => edit(i, { deadline: e.target.value })} />}</Field>
                  <div className="flex items-end gap-2 sm:col-span-2">
                    <div className="flex-1"><Field label="Paid when">{(id) => <input id={id} className={inputClass} value={m.condition} onChange={(e) => edit(i, { condition: e.target.value })} />}</Field></div>
                    {f.milestones.length > 1 && <Button variant="ghost" aria-label={`Remove milestone ${i + 1}`} onClick={() => set({ ...f, milestones: f.milestones.filter((_, n) => n !== i) })}><Trash2 className="size-4" /></Button>}
                  </div>
                </li>
              ))}
            </ol>
            {f.milestones.length < 10 && <Button variant="secondary" className="mt-5" onClick={() => set({ ...f, milestones: [...f.milestones, { title: "", condition: "", amount: "", deadline: inDays(14 * (f.milestones.length + 1)) }] })}><Plus className="size-4" /> Add milestone</Button>}
          </Card>
          {save.error && <Notice tone="bad">{save.error.message}</Notice>}
          <Button type="submit" busy={save.isPending}>Save and review</Button>
        </form>
        <Card className="space-y-4 lg:sticky lg:top-6">
          <Field label="Describe it instead" hint={`This fills in the form for you to check.${ai && ai.provider !== "rules" ? ` Your text goes to ${AI_COMPANY[ai.provider]}.` : ""}`}>{(id) => <textarea id={id} rows={6} className={inputClass} value={prompt} onChange={(e) => setPrompt(e.target.value)} />}</Field>
          <Button variant="secondary" className="w-full" busy={draft.isPending} onClick={() => draft.mutate()}>Draft agreement</Button>
          {draft.error && <Notice tone="bad">{draft.error.message}</Notice>}
          {notes && (
            <div className="space-y-3 text-sm">
              <p>{notes.explanation}</p>
              {missing.length > 0 && <div><p className="font-medium">Check or add</p><ul className="mt-1 list-disc space-y-1 pl-5 text-muted">{missing.map((x) => <li key={x}>{x}</li>)}</ul></div>}
            </div>
          )}
        </Card>
      </div>
    </Page>
  );
}

const fromDraft = (d: AgreementDraft) => ({
  title: d.title, description: d.description, asset: d.asset as string, total: d.total,
  milestones: d.milestones.length ? d.milestones.map((m) => ({ title: m.title, condition: m.condition, amount: m.amount, deadline: inDays(Math.max(1, m.days)) })) : [{ title: "", condition: "", amount: "", deadline: inDays(14) }],
});

type Run = ReturnType<typeof useTx>;

export function AgreementPage() {
  const { id } = useParams();
  const me = loadSession()!.account.address;
  const { data: a, error } = useQuery({ queryKey: ["agreement", id], queryFn: () => api<AgreementDetail>(`/agreements/${id}`) });
  const tx = useTx(`/agreements/${id}/tx`);
  const refresh = useRefresh();
  const sync = useMutation({ mutationFn: () => api(`/agreements/${id}/sync`, {}), onSettled: refresh });
  if (error) return <Page title="Agreement"><Notice tone="bad">{error.message}</Notice></Page>;
  if (!a) return <Page title="Agreement"><p className="text-muted">Loading…</p></Page>;
  const buyer = a.buyer === me;
  const says = (who: string) => [a.profiles[who]?.name, a.profiles[who]?.business].filter(Boolean).join(", ");
  const party = (label: string, who: string) => <Fact label={label}><Ref kind="account" id={who} />{who === me && " (you)"}{says(who) && <span className="block font-normal text-muted">{says(who)}</span>}{a.profiles[who]?.email && <span className="block break-all font-normal text-muted">{a.profiles[who].email} <Check className="inline size-3.5 text-settled" aria-label="Verified email" /></span>}</Fact>;
  return (
    <Page plain title={a.title} lead={a.description} action={<Status value={a.status} />}>
      <div className="sticky top-[calc(4rem+env(safe-area-inset-top))] z-[5] lg:top-3 mb-5 empty:hidden"><TxNotice tx={tx} /></div>
      {buyer && (a.status === "draft" || a.status === "created") && (
        <Card className="mb-5 border-brass/40 bg-brass-soft">
          <h2 className="font-semibold">{a.status === "draft" ? "Create this agreement on Stellar" : `Fund the escrow with ${money(a.total, a.asset)}`}</h2>
          <p className="mt-1 max-w-2xl text-[15px]">{a.status === "draft" ? "Check the parties, amounts and deadlines below. Once you sign, the terms are fixed. No money moves yet." : "The contract holds the money. It can only go to the seller or back to you, under the rules below."}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button busy={tx.isPending} onClick={() => tx.mutate({ action: a.status === "draft" ? "create" : "fund" })}>{a.status === "draft" ? "Sign and create" : `Fund ${money(a.total, a.asset)}`}</Button>
            {a.status === "created" && <Button variant="danger" disabled={tx.isPending} onClick={() => tx.mutate({ action: "cancel" })}>Cancel agreement</Button>}
          </div>
        </Card>
      )}
      <Card className="mb-5">
        <dl className="grid gap-x-6 gap-y-5 min-[360px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
          <Fact label="Total">{money(a.total, a.asset)}</Fact>
          {party("Buyer", a.buyer)}{party("Seller", a.seller)}{party("Arbiter", a.arbiter)}
          <Fact label="Escrow contract"><Ref kind="contract" id={a.contractId} /></Fact>
          <Fact label="Agreement number">{a.chainId ?? "Not on-chain yet"}</Fact>
          <Fact label="Terms hash"><span title={a.termsHash}>{short(a.termsHash, 6)}</span></Fact>
          {a.chainId !== null && <Fact label="State"><button type="button" className="min-h-11 underline underline-offset-4 lg:min-h-0" onClick={() => sync.mutate()}>{sync.isPending ? "Refreshing…" : "Refresh from chain"}</button></Fact>}
        </dl>
        {Object.keys(a.profiles).length > 0 && <p className="mt-4 text-xs text-muted">Nobody checks names. A tick means the person can open that inbox, not that they are who they say. Go by the address.</p>}
      </Card>
      <MoneyFlow a={a} />
      <ol className="space-y-5">{a.milestones.map((m) => <li key={m.index} id={`milestone-${m.index}`} className="scroll-mt-20 lg:scroll-mt-5"><MilestoneCard a={a} m={m} me={me} tx={tx} /></li>)}</ol>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card>
          <Heading>Escrow transactions</Heading>
          <ul className="divide-y divide-line text-sm">
            {a.transactions.filter((t) => t.status !== "prepared").map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                <span className="min-w-0 flex-1"><span className="font-medium">{TX_LABEL[t.kind]}</span>{t.milestoneIndex !== null && <span className="text-muted">, {a.milestones[t.milestoneIndex]?.title}</span>}</span>
                {t.amount && <span className="tabular-nums">{money(t.amount, t.asset)}</span>}
                <Status value={t.status} tx /><Ref kind="tx" id={t.hash} />
              </li>
            ))}
            {!a.transactions.some((t) => t.status !== "prepared") && <li className="text-[15px] text-muted">None yet.</li>}
          </ul>
        </Card>
        <Card>
          <Heading>Agent payments (x402)</Heading>
          {a.purchases.map((p) => <PurchaseRow key={p.request.id} p={p} />)}
          {!a.purchases.length && <p className="text-[15px] text-muted">No agent has bought a service for this agreement.</p>}
        </Card>
      </div>
    </Page>
  );
}

const LIVE = ["pending", "submitted"];

function MilestoneCard({ a, m, me, tx }: { a: AgreementDetail; m: Milestone; me: string; tx: Run }) {
  const [adding, setAdding] = useState(false);
  const [ruling, setRuling] = useState(false);
  const [buying, setBuying] = useState<Evidence | null>(null);
  const evidence = a.evidence.filter((e) => e.milestoneIndex === m.index);
  const analysis = a.analyses.find((x) => x.milestoneIndex === m.index);
  const funded = a.status === "funded";
  const [buyer, seller, arbiter] = [a.buyer === me, a.seller === me, a.arbiter === me];
  const overdue = new Date(m.deadline) < new Date();
  const changed = m.status === "submitted" && m.currentEvidenceHash !== m.evidenceHash;
  const [asking, setAsking] = useState<{ title: string; text: string; label: string; go: () => void } | null>(null);
  const act = (action: string, extra = {}) => tx.mutate({ action, milestone: m.index, ...extra });
  const ask = (title: string, text: string, label: string, action: string, extra = {}) => setAsking({ title, text, label, go: () => act(action, extra) });
  const amount = money(m.amount, a.asset);
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-baseline gap-3 text-xl font-semibold tracking-tight"><span aria-hidden className="text-xs font-medium text-brass tabular-nums">{String(m.index + 1).padStart(2, "0")}</span>{m.title}</h2>
          <p className="mt-0.5 max-w-2xl text-[15px] text-muted">{m.condition}</p>
        </div>
        <div className="shrink-0 text-right"><p className="text-lg sm:text-xl font-semibold tabular-nums">{money(m.amount, a.asset)}</p><p className={cx("text-sm", overdue && funded && m.status === "pending" ? "text-danger" : "text-muted")}>{overdue ? "Was due" : "Due"} {day(m.deadline)}</p></div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2"><Status value={m.status} />{m.approvalRequestedAt && <Badge tone="wait">Review requested</Badge>}</div>
      {evidence.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
          {evidence.map((e) => <EvidenceItem key={e.id} e={e} onVerify={buyer && e.source === "seller" && LIVE.includes(m.status) ? () => setBuying(e) : undefined} />)}
        </ul>
      )}
      {analysis && <AnalysisView x={analysis} stale={analysis.evidenceHash !== m.currentEvidenceHash} />}
      {changed && <div className="mt-4"><Notice>{seller ? "You added evidence after submitting. Submit again so the buyer can approve it." : "The seller added evidence after submitting. Approval is off until they submit again."}</Notice></div>}
      {funded && (
        <div className="mt-4 flex flex-wrap gap-2 empty:hidden">
          {buyer && m.status === "submitted" && <Button disabled={tx.isPending || changed} onClick={() => ask(`Pay ${amount} to the seller?`, "The escrow pays the seller as soon as you sign. This cannot be undone.", `Pay ${amount}`, "approve", { evidenceHash: m.evidenceHash })}>Approve and pay {amount}</Button>}
          {seller && LIVE.includes(m.status) && <Button variant={evidence.length ? "secondary" : "primary"} onClick={() => setAdding(true)}>Add evidence</Button>}
          {seller && LIVE.includes(m.status) && m.currentEvidenceHash && (m.status === "pending" || changed) && <Button disabled={tx.isPending} onClick={() => act("submit")}>Submit for approval</Button>}
          {evidence.length > 0 && LIVE.includes(m.status) && <Analyze id={a.id} index={m.index} />}
          {buyer && m.status === "pending" && overdue && <Button variant="secondary" disabled={tx.isPending} onClick={() => ask(`Refund ${amount}?`, "The escrow returns the money to you and closes this milestone.", "Refund to me", "refund")}>Refund to me</Button>}
          {(buyer || seller) && LIVE.includes(m.status) && <Button variant="danger" disabled={tx.isPending} onClick={() => ask("Open a dispute?", `${amount} stays in escrow until the arbiter decides how to split it. Neither side can close the dispute alone.`, "Open dispute", "dispute")}>Open dispute</Button>}
          {seller && LIVE.includes(m.status) && <Button variant="ghost" disabled={tx.isPending} onClick={() => ask(`Refund ${amount} to the buyer?`, "You give up this milestone's payment. This cannot be undone.", "Refund the buyer", "refund")}>Refund the buyer</Button>}
          {arbiter && m.status === "disputed" && <Button onClick={() => setRuling(true)}>Rule on dispute</Button>}
          {!arbiter && m.status === "disputed" && <p className="text-sm text-muted">Release and refund are blocked until the arbiter rules. After 30 days without a ruling, either side can split it evenly.</p>}
        </div>
      )}
      <Modal open={!!asking} onClose={() => setAsking(null)} title={asking?.title ?? ""}>
        <p className="text-[15px] text-muted">{asking?.text}</p>
        <div className="mt-5 flex flex-wrap gap-2"><Button onClick={() => { asking?.go(); setAsking(null); }}>{asking?.label}</Button><Button variant="secondary" onClick={() => setAsking(null)}>Keep as is</Button></div>
      </Modal>
      <AddEvidence open={adding} onClose={() => setAdding(false)} a={a} m={m} />
      <Buy open={!!buying} onClose={() => setBuying(null)} e={buying} />
      <Rule open={ruling} onClose={() => setRuling(false)} a={a} m={m} onRule={(toSeller) => { setRuling(false); act("resolve", { toSeller }); }} />
    </Card>
  );
}

function EvidenceItem({ e, onVerify }: { e: Evidence; onVerify?: () => void }) {
  let report: ServiceResponse["report"] | null = null;
  if (e.source === "agent") try { report = JSON.parse(e.content).report; } catch { /* shown as text */ }
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3 text-sm">
      <details className="min-w-0 flex-1 basis-72">
        <summary><span className="font-medium">{e.title}</span> <Badge tone={e.source === "agent" ? "agent" : "neutral"}>{e.source === "agent" ? "Agent report" : "From seller"}</Badge>{report && <span className="ml-2 text-muted">{report.summary}</span>}</summary>
        <div className="mt-3">
          {report ? (
            <><ul className="space-y-1.5">{report.findings.map((f, i) => <li key={i}><Badge tone={f.result === "pass" ? "good" : f.result === "fail" ? "bad" : "wait"}>{f.result === "pass" ? "Pass" : f.result === "fail" ? "Fail" : "Missing"}</Badge> <span className="font-medium">{f.check}.</span> <span className="text-muted">{f.detail}</span></li>)}</ul><p className="mt-3 text-muted">{report.limitations}</p></>
          ) : <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-canvas p-3 font-sans">{e.content}</pre>}
          <p className="mt-2 break-all text-xs text-muted">Added {when(e.createdAt)}. SHA-256 {e.contentHash}</p>
        </div>
      </details>
      {onVerify && <Button variant="secondary" onClick={onVerify}>Verify with an agent</Button>}
    </li>
  );
}

const ADVICE = { ready_for_review: ["Ready for your review", "good"], ask_for_more: ["Ask for more evidence", "wait"], do_not_approve_yet: ["Resolve issues before approving", "bad"] } as const;
function AnalysisView({ x, stale }: { x: Analysis; stale: boolean }) {
  const { result: r } = x;
  const list = (t: string, items: string[]) => items.length > 0 && <div><p className="font-medium">{t}</p><ul className="mt-1 list-disc space-y-1 pl-5">{items.map((i) => <li key={i}>{i}</li>)}</ul></div>;
  return (
    <div className="mt-4 space-y-3 rounded-xl bg-canvas p-4 text-sm">
      <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{x.model === "Built-in checks" ? "Built-in checks" : "Stellar Trust AI"}</span><Badge tone={ADVICE[r.recommendation][1]}>{ADVICE[r.recommendation][0]}</Badge>{stale && <Badge>Evidence changed since</Badge>}</p>
      <p>{r.summary}</p>
      {list("Inconsistencies", r.inconsistencies)}{list("Missing", r.missing)}{list("Supports the condition", r.supports)}
      <p className="text-xs text-muted">{x.model !== "Built-in checks" && `${x.model}, `}{when(x.createdAt)}. This is a reading aid, not proof. You decide.</p>
    </div>
  );
}

function Analyze({ id, index }: { id: string; index: number }) {
  const cfg = useQuery({ queryKey: ["config"], queryFn: () => api<AppConfig>("/config"), staleTime: Infinity });
  const refresh = useRefresh();
  const m = useMutation({ mutationFn: () => api(`/agreements/${id}/analyze`, { milestoneIndex: index }), onSuccess: refresh });
  const ai = cfg.data?.ai;
  if (!ai) return null;
  return <><Button variant="secondary" busy={m.isPending} title={ai.provider === "rules" ? undefined : `Sends this milestone and its evidence to ${AI_COMPANY[ai.provider]}`} onClick={() => m.mutate()}>{ai.provider === "rules" ? "Check evidence" : `Analyze with ${AI_COMPANY[ai.provider]}`}</Button>{m.error && <div className="w-full"><Notice tone="bad">{m.error.message}</Notice></div>}</>;
}

const sample = (a: AgreementDetail, m: Milestone) => `PRODUCTION COMPLETION CERTIFICATE
Certificate no: HS-2026-0417
Supplier: Helios Solar Manufacturing
Date: ${inDays(-2)}
Agreement: ${a.title}
Milestone: ${m.title}

40 x 32.50 = 1,300.00  Monocrystalline panels, 550 W
10 x 70.00 = 700.00  Hybrid inverters, 5 kW

Container: CSQU3054383
GTIN: 4006381333931`;

function AddEvidence({ open, onClose, a, m }: { open: boolean; onClose: () => void; a: AgreementDetail; m: Milestone }) {
  const [f, set] = useState({ title: "", content: "" });
  const refresh = useRefresh();
  const save = useMutation({ mutationFn: () => api(`/agreements/${a.id}/evidence`, { ...f, milestoneIndex: m.index }), onSuccess: () => { set({ title: "", content: "" }); onClose(); return refresh(); } });
  return (
    <Modal title={`Evidence for ${m.title}`} open={open} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Title">{(id) => <input id={id} className={inputClass} value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} />}</Field>
        <Field label="Document text" hint="Paste the text, or choose a text file. Its SHA-256 hash goes on Stellar when you submit; the text does not.">{(id) => <textarea id={id} rows={9} className={inputClass} value={f.content} onChange={(e) => set({ ...f, content: e.target.value })} />}</Field>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <input type="file" aria-label="Choose a text file" accept=".txt,.md,.csv,.json,text/plain" className="max-w-full" onChange={async (e) => { const file = e.target.files?.[0]; if (file) set({ title: f.title || file.name, content: await file.text() }); }} />
          <button type="button" className="underline underline-offset-4" onClick={() => set({ title: "Production certificate", content: sample(a, m) })}>Use a sample document</button>
        </div>
        {save.error && <Notice tone="bad">{save.error.message}</Notice>}
        <Button type="submit" busy={save.isPending}>Add evidence</Button>
      </form>
    </Modal>
  );
}

function Buy({ open, onClose, e }: { open: boolean; onClose: () => void; e: Evidence | null }) {
  const { data } = useQuery({ queryKey: ["agents"], queryFn: () => api<Agent[]>("/agents"), enabled: open });
  const refresh = useRefresh();
  const usable = data?.filter((a) => a.vaultId) ?? [];
  const m = useMutation({ mutationFn: (agent: Agent) => api<Purchase>(`/agents/${agent.id}/purchase`, { serviceId: agent.serviceIds[0], evidenceId: e!.id }), onSettled: refresh });
  const close = () => { m.reset(); onClose(); };
  return (
    <Modal title="Verify with an agent" open={open} onClose={close}>
      {m.data ? (
        <div className="space-y-4">
          <Notice tone={m.data.request.status === "paid" ? "good" : "bad"}>
            {m.data.request.status === "paid" ? "Paid through x402. The report is attached to this milestone." : m.data.request.status === "rejected" ? "Your spending policy refused this payment. Nothing was signed or sent." : m.data.request.error}
          </Notice>
          <PurchaseRow p={m.data} />
          <Button onClick={close}>Done</Button>
        </div>
      ) : (
        <div className="space-y-4 text-[15px]">
          <p>The agent sends “{e?.title}” to the Document Verification service, pays its price through x402 from its own vault, and attaches the report here.</p>
          {data && !usable.length && <Notice>You have no authorized agent. <Link className="underline" to="/agents/new">Create one</Link></Notice>}
          {usable.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3.5">
              <span><span className="font-medium">{a.name}</span><span className="block text-sm text-muted">{money(BigInt(a.budget) - BigInt(a.spent), a.asset)} left, up to {money(a.maxPerPayment, a.asset)} per payment</span></span>
              <Button busy={m.isPending && m.variables?.id === a.id} disabled={m.isPending} onClick={() => m.mutate(a)}>Send agent</Button>
            </div>
          ))}
          {m.isPending && <Notice>Requesting the service, checking your policy, then paying. This takes about 15 seconds.</Notice>}
          {m.error && <Notice tone="bad">{m.error.message}</Notice>}
        </div>
      )}
    </Modal>
  );
}

function Rule({ open, onClose, a, m, onRule }: { open: boolean; onClose: () => void; a: AgreementDetail; m: Milestone; onRule: (toSeller: string) => void }) {
  const [v, set] = useState("");
  return (
    <Modal title={`Rule on ${m.title}`} open={open} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onRule(v); }}>
        <Field label={`Amount for the seller, out of ${money(m.amount, a.asset)}`} hint="The rest returns to the buyer. This is final.">{(id) => <input id={id} required inputMode="decimal" className={inputClass} value={v} onChange={(e) => set(e.target.value)} />}</Field>
        <Button type="submit">Sign ruling</Button>
      </form>
    </Modal>
  );
}
