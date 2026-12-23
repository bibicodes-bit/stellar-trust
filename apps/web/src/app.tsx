import { useQueryClient } from "@tanstack/react-query";
import { Activity, Bot, FileCheck2, FileText, LayoutDashboard, type LucideIcon, MessageSquareText, ReceiptText, Settings as Cog } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router";
import { api, loadSession, saveSession, type Session } from "./api.ts";
import { Assistant } from "./assistant.tsx";
import { ActivityPage } from "./pages/activity.tsx";
import { AgentPage, AgentsPage, NewAgentPage } from "./pages/agents.tsx";
import { AgreementPage, AgreementsPage, NewAgreementPage } from "./pages/agreements.tsx";
import { ConnectPage } from "./pages/connect.tsx";
import { EvidencePage } from "./pages/evidence.tsx";
import { OverviewPage } from "./pages/overview.tsx";
import { PaymentsPage } from "./pages/payments.tsx";
import { SettingsPage } from "./pages/settings.tsx";
import { cx, short } from "./ui.tsx";
import { type Account, DEMO_ROLES, demoAddresses, signMessage } from "./wallet.ts";

const NAV: [string, string, LucideIcon][] = [
  ["/", "Overview", LayoutDashboard],
  ["/agreements", "Agreements", FileText],
  ["/agents", "Agents", Bot],
  ["/payments", "Payments", ReceiptText],
  ["/evidence", "Evidence", FileCheck2],
  ["/activity", "Activity", Activity],
  ["/settings", "Settings", Cog],
];

export const Wordmark = ({ light }: { light?: boolean }) => (
  <span className="inline-flex items-center gap-2.5">
    <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
      <rect width="32" height="32" rx="7" fill={light ? "#fff" : "#10213d"} />
      <path d="M8 11h16M8 21h16" stroke={light ? "#10213d" : "#fff"} strokeWidth="2.6" strokeLinecap="round" />
      <path d="M16 11v10" stroke="#e0a63a" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
    <span className="text-[17px] font-semibold tracking-tight">Stellar Trust</span>
  </span>
);

export async function signIn(account: Account): Promise<Session> {
  const c = await api<{ id: string; message: string }>("/auth/challenge", { address: account.address });
  const signature = await signMessage(account, c.message);
  const { token } = await api<{ token: string }>("/auth/session", { id: c.id, signature });
  const s = { token, account };
  saveSession(s);
  return s;
}

export function App() {
  const [session, setSession] = useState(loadSession);
  const [chat, setChat] = useState(false);
  const q = useQueryClient();

  useEffect(() => {
    const out = () => {
      q.clear();
      setSession(null);
    };
    window.addEventListener("signed-out", out);
    return () => window.removeEventListener("signed-out", out);
  }, [q]);

  async function enter(a: Account) {
    const s = await signIn(a);
    q.clear();
    setSession(s);
  }
  if (!session) return <ConnectPage onConnect={enter} />;

  return (
    <div className="lg:grid lg:min-h-screen lg:grid-cols-[232px_minmax(0,1fr)]">
      <aside className="bg-navy text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="flex items-center justify-between px-4 py-3.5 lg:px-5 lg:py-6"><Wordmark light /></div>
        <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-1 lg:flex-col lg:pb-0">
          {NAV.map(([to, label, Icon]) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                cx("flex min-h-10 shrink-0 items-center gap-3 rounded-md px-3 text-sm", isActive ? "bg-white/14 font-medium text-white" : "text-white/75 hover:bg-white/8 hover:text-white")
              }
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </NavLink>
          ))}
        </nav>
        <AccountPanel session={session} onSwitch={enter} />
      </aside>
      <main key={session.account.address} className="min-w-0 pb-20">
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/agreements" element={<AgreementsPage />} />
          <Route path="/agreements/new" element={<NewAgreementPage />} />
          <Route path="/agreements/:id" element={<AgreementPage />} />
          <Route path="/agents" element={<AgentsPage />} />
          <Route path="/agents/new" element={<NewAgentPage />} />
          <Route path="/agents/:id" element={<AgentPage />} />
          <Route path="/payments" element={<PaymentsPage />} />
          <Route path="/evidence" element={<EvidencePage />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <button
        type="button"
        onClick={() => setChat(true)}
        className="fixed bottom-5 right-5 z-10 inline-flex min-h-12 items-center gap-2 rounded-full bg-navy px-5 text-sm font-medium text-white shadow-lg ring-1 ring-white/20 hover:bg-[#1c3560]"
      >
        <MessageSquareText className="size-4" aria-hidden /> <span className="max-sm:sr-only">Ask Stellar Trust AI</span>
      </button>
      <Assistant open={chat} onClose={() => setChat(false)} />
    </div>
  );
}

function AccountPanel({ session, onSwitch }: { session: Session; onSwitch: (a: Account) => Promise<void> }) {
  const { account } = session;
  const demo = account.kind === "demo" ? demoAddresses() : null;
  const [error, setError] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-white/10 px-4 py-3 text-sm lg:block lg:space-y-3 lg:px-5 lg:py-5">
      {demo ? (
        <div className="w-full">
          <p className="mb-1.5 text-xs text-white/60">Demo: acting as</p>
          <div role="group" aria-label="Switch demo account" className="grid grid-cols-3 gap-1 rounded-md bg-white/8 p-1">
            {DEMO_ROLES.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={account.role === r}
                onClick={() => onSwitch({ kind: "demo", role: r, address: demo[r] }).then(() => setError(""), (e) => setError(e.message))}
                className={cx("min-h-8 rounded px-1 text-xs", account.role === r ? "bg-white font-medium text-navy" : "text-white/80 hover:bg-white/10")}
              >
                {r}
              </button>
            ))}
          </div>
          {error && <p role="alert" className="mt-1 text-xs text-[#ffb4ad]">{error}</p>}
        </div>
      ) : (
        <p className="flex-1 text-white/80">Wallet connected</p>
      )}
      <p className="flex w-full items-center justify-between gap-3 text-xs text-white/60">
        <span title={account.address}>{short(account.address)} on Testnet</span>
        <button type="button" className="underline underline-offset-4 hover:text-white" onClick={() => { saveSession(null); window.dispatchEvent(new Event("signed-out")); }}>
          Sign out
        </button>
      </p>
    </div>
  );
}
