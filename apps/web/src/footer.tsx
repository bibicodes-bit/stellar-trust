import { contractUrl } from "@stellar-trust/shared";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { api, type AppConfig } from "./api.ts";
import { Wordmark } from "./app.tsx";
import { DISCLAIMER } from "./pages/connect.tsx";
import { cx } from "./ui.tsx";

const REPO = "https://github.com/bibicodes-bit/stellar-trust";
const link = "inline-flex min-h-11 items-center gap-2.5 hover:underline underline-offset-4 lg:min-h-8";

const Column = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="min-w-0">
    <h2 className="mb-1.5 text-sm font-semibold">{title}</h2>
    <ul className="text-sm text-muted">{children}</ul>
  </div>
);
const To = ({ to, children }: { to: string; children: ReactNode }) => <li><Link to={to} className={link}>{children}</Link></li>;
const Out = ({ href, dot, children }: { href: string; dot?: string; children: ReactNode }) => (
  <li><a href={href} target="_blank" rel="noreferrer" className={link}>{dot && <span className={cx("size-2 shrink-0 rounded-full", dot)} aria-hidden />}{children}</a></li>
);

export function Footer() {
  const { data } = useQuery({ queryKey: ["config"], queryFn: () => api<AppConfig>("/config"), staleTime: Infinity });
  return (
    <footer className="mt-4 border-t border-line bg-surface">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
        <div className="grid grid-cols-2 gap-x-6 gap-y-7 md:grid-cols-4 xl:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
          <div className="col-span-full xl:col-span-1">
            <Wordmark />
            <p className="mt-3 max-w-sm text-sm text-muted">Agree. Authorize. Verify. Settle. Milestone escrow and agent budgets, settled on Stellar.</p>
          </div>
          <Column title="Trade">
            <To to="/agreements/new">New agreement</To>
            <To to="/agreements">Agreements</To>
            <To to="/evidence">Evidence</To>
          </Column>
          <Column title="Agents">
            <To to="/agents/new">New agent</To>
            <To to="/agents">Budgets</To>
            <To to="/payments">Payments</To>
          </Column>
          <Column title="Learn">
            <Out href={`${REPO}/blob/main/docs/architecture.md`}>How it works</Out>
            <Out href={`${REPO}/blob/main/docs/security.md`}>Security</Out>
            <Out href="https://developers.stellar.org/docs">Stellar docs</Out>
          </Column>
          <Column title="Network">
            <Out href="https://stellar.expert/explorer/testnet" dot="bg-settled">Stellar Testnet</Out>
            {data && <Out href={contractUrl(data.escrowId)} dot="bg-brass">Soroban escrow</Out>}
            <Out href="https://www.x402.org" dot="bg-agent">x402 payments</Out>
          </Column>
        </div>
        <p className="mt-7 border-t border-line pt-5 text-xs text-muted">{DISCLAIMER}</p>
      </div>
    </footer>
  );
}
