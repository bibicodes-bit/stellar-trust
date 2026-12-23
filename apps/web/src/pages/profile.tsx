import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api, loadSession, type Profile } from "../api.ts";
import { Avatar, Button, Card, day, Fact, Field, Heading, inputClass, money, Notice, Page, Ref, short } from "../ui.tsx";

export type MyProfile = Profile & { joinedAt: string | null };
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
            <Details saved={data} />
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
