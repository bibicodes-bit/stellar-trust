import { useQuery } from "@tanstack/react-query";
import { AI_COMPANY, api, type AppConfig, loadSession } from "../api.ts";
import { StartGuide } from "../guide.tsx";
import { ThemeChoice } from "../theme.tsx";
import { Card, Fact, Heading, Notice, Page, Ref } from "../ui.tsx";

export function SettingsPage() {
  const cfg = useQuery({ queryKey: ["config"], queryFn: () => api<AppConfig>("/config"), staleTime: Infinity });
  const c = cfg.data;
  return (
    <Page title="Settings">
      <div className="grid gap-5 lg:grid-cols-2">
        {loadSession()!.account.kind === "demo" && (
          <Card className="lg:col-span-2">
            <Heading action={<StartGuide variant="secondary" />}>Guided demo</Heading>
            <p className="text-sm text-muted">Shows you the next step of one full purchase, from agreement to payment. You sign each step yourself, with Testnet money.</p>
          </Card>
        )}
        <Card className="lg:col-span-2">
          <Heading>Appearance</Heading>
          <ThemeChoice />
        </Card>
        <Card className="lg:col-span-2">
          <Heading>Stellar Trust AI</Heading>
          {c && (c.ai.provider === "rules" ? <Notice>Using built-in answers. For AI answers, add GEMINI_API_KEY to the server's .env file and restart.</Notice> : <Notice tone="good">Set up with {AI_COMPANY[c.ai.provider]} ({c.ai.model}). Built-in answers take over if it is not available.</Notice>)}
          <p className="mt-4 text-sm text-muted">The assistant can draft, read and ask. It cannot approve milestones, release escrow, change budgets or see a key.</p>
        </Card>
        {c && (
          <Card className="lg:col-span-2">
            <Heading>Contracts and services</Heading>
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Fact label="Escrow contract"><Ref kind="contract" id={c.escrowId} /></Fact>
              <Fact label="x402 facilitator">{new URL(c.facilitator).host}</Fact>
              {c.services.map((s) => <Fact key={s.id} label={`${s.name} (demo service)`}><Ref kind="account" id={s.payTo} /></Fact>)}
              <Fact label="Agent vault code hash"><span title={c.vaultWasmHash}>{c.vaultWasmHash.slice(0, 12)}…</span></Fact>
            </dl>
          </Card>
        )}
      </div>
    </Page>
  );
}
