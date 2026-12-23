import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api, type AppConfig, loadSession, type Profile } from "../api.ts";
import { Avatar, Badge, Button, Card, day, Fact, Field, Heading, inputClass, money, Notice, Page, Ref, short } from "../ui.tsx";

export type MyProfile = Profile & { joinedAt: string | null; email: string | null; pendingEmail: string | null };
export const useProfile = () => useQuery({ queryKey: ["profile"], queryFn: () => api<MyProfile>("/profile") });

export function ProfilePage() {
  const { account } = loadSession()!;
  const { data, error } = useProfile();
  const bal = useQuery({ queryKey: ["balances"], queryFn: () => api<Record<string, string>>("/balances") });
  return (
    <Page title="Profile">
      {error && <Notice tone="bad">{error.message}</Notice>}
      {data && (
        <>
          <div className="mb-6 flex items-center gap-4">
            <Avatar name={data.name} className="size-16 text-xl" />
            <div className="min-w-0">
              <p className="break-words text-xl font-semibold tracking-tight">{data.name || short(account.address)}</p>
              <p className="break-words text-[15px] text-muted">{data.business || (data.name ? "No business added" : "Add your name so partners recognize you")}</p>
            </div>
          </div>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <div className="grid gap-5"><Details saved={data} /><Email saved={data} /></div>
            <Card>
              <Heading>Your account</Heading>
              <dl className="grid gap-4 min-[360px]:grid-cols-2">
                <Fact label="Address"><Ref kind="account" id={account.address} /></Fact>
                <Fact label="Signs with">{account.kind === "demo" ? "Demo key in this browser" : "Wallet extension"}</Fact>
                <Fact label="XLM balance">{bal.data ? money(bal.data.XLM!) : bal.error ? "Unavailable" : "…"}</Fact>
                <Fact label="USDC balance">{bal.data ? money(bal.data.USDC!) : bal.error ? "Unavailable" : "…"}</Fact>
                {data.joinedAt && <Fact label="First signed in">{day(data.joinedAt)}</Fact>}
              </dl>
              {account.kind === "demo" && <p className="mt-4 text-sm text-muted">Demo accounts hold Testnet XLM. To use USDC, connect a wallet with a USDC trustline and fund it from Circle's faucet.</p>}
            </Card>
          </div>
        </>
      )}
    </Page>
  );
}

function Details({ saved }: { saved: MyProfile }) {
  const q = useQueryClient();
  const [f, setF] = useState<Profile>({ name: saved.name, business: saved.business });
  const m = useMutation({
    mutationFn: () => api<MyProfile>("/profile", f),
    onSuccess: (p) => {
      q.setQueryData(["profile"], p);
      setF({ name: p.name, business: p.business });
      return q.invalidateQueries({ queryKey: ["agreement"] });
    },
  });
  const changed = f.name !== saved.name || f.business !== saved.business;
  const set = (k: keyof Profile) => (e: { target: { value: string } }) => {
    m.reset();
    setF({ ...f, [k]: e.target.value });
  };
  return (
    <Card>
      <Heading>Your details</Heading>
      <form className="space-y-5" onSubmit={(e: FormEvent) => { e.preventDefault(); m.mutate(); }}>
        <Field label="Name">{(id) => <input id={id} className={inputClass} maxLength={60} autoComplete="name" value={f.name} onChange={set("name")} />}</Field>
        <Field label="Business">{(id) => <input id={id} className={inputClass} maxLength={80} autoComplete="organization" value={f.business} onChange={set("business")} />}</Field>
        <p className="text-sm text-muted">Both are optional. People in your agreements can see them. Nobody checks them.</p>
        {m.error && <Notice tone="bad">{m.error.message}</Notice>}
        {m.isSuccess && !changed && <Notice tone="good">Profile saved.</Notice>}
        <Button type="submit" busy={m.isPending} disabled={!changed || m.isPending}>Save profile</Button>
      </form>
    </Card>
  );
}

function Email({ saved }: { saved: MyProfile }) {
  const q = useQueryClient();
  const cfg = useQuery({ queryKey: ["config"], queryFn: () => api<AppConfig>("/config"), staleTime: Infinity });
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [editing, setEditing] = useState(false);
  const m = useMutation({
    mutationFn: ({ path, body }: { path: string; body: object; note?: string }) => api<MyProfile>(`/profile/email${path}`, body),
    onSuccess: (p) => {
      q.setQueryData(["profile"], p);
      setCode("");
      setEditing(false);
      return q.invalidateQueries({ queryKey: ["agreement"] });
    },
  });
  const step = editing ? "enter" : saved.pendingEmail ? "code" : saved.email ? "done" : "enter";
  const send = (to: string, note: string) => m.mutate({ path: "", body: { email: to }, note });
  const open = (yes: boolean) => { m.reset(); setEditing(yes); setEmail(""); };
  // Without a mail account no code can be sent, so there is nothing to offer.
  if (step === "enter" && !cfg.data?.email.configured) return null;
  return (
    <Card>
      <Heading action={step === "done" && <Badge tone="good">Verified</Badge>}>Email</Heading>
      {step === "done" && (
        <>
          <p className="break-all text-[15px] font-medium">{saved.email}</p>
          <p className="mt-1 text-sm text-muted">People in your agreements can see it.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {cfg.data?.email.configured && <Button variant="secondary" disabled={m.isPending} onClick={() => open(true)}>Change email</Button>}
            <Button variant="danger" busy={m.isPending} disabled={m.isPending} onClick={() => m.mutate({ path: "/remove", body: {} })}>Remove</Button>
          </div>
        </>
      )}
      {step === "enter" && cfg.data?.email.configured && (
        <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); send(email, ""); }}>
          <Field label="Email address" hint="Optional. Gmail or any other. You still sign in with your wallet.">{(id) => <input id={id} type="email" required maxLength={254} autoComplete="email" className={inputClass} placeholder="you@gmail.com" value={email} onChange={(e) => { m.reset(); setEmail(e.target.value); }} />}</Field>
          <p className="text-sm text-muted">Once verified, people in your agreements can see it.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" busy={m.isPending} disabled={!email.trim() || m.isPending}>Send code</Button>
            {editing && <Button variant="secondary" disabled={m.isPending} onClick={() => open(false)}>Cancel</Button>}
          </div>
        </form>
      )}
      {step === "code" && (
        <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); m.mutate({ path: "/verify", body: { code } }); }}>
          <p className="text-[15px]">We sent a 6-digit code to <strong className="break-all font-medium">{saved.pendingEmail}</strong>. It works for 10 minutes. Check spam if you don't see it.</p>
          <Field label="Code">{(id) => <input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} className={`${inputClass} max-w-40 tracking-[0.3em] tabular-nums`} value={code} onChange={(e) => { m.reset(); setCode(e.target.value.replace(/\D/g, "")); }} />}</Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" busy={m.isPending} disabled={code.length !== 6 || m.isPending}>Verify email</Button>
            <Button variant="secondary" disabled={m.isPending} onClick={() => send(saved.pendingEmail!, "New code sent.")}>Send a new code</Button>
            <Button variant="ghost" disabled={m.isPending} onClick={() => open(true)}>Use another email</Button>
          </div>
        </form>
      )}
      {m.error && <div className="mt-4"><Notice tone="bad">{m.error.message}</Notice></div>}
      {m.isSuccess && m.variables.note && <div className="mt-4"><Notice tone="good">{m.variables.note}</Notice></div>}
    </Card>
  );
}
