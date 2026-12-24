import { useQueryClient } from "@tanstack/react-query";
import { Activity, Bot, ChevronDown, Ellipsis, FileCheck2, FileText, LayoutDashboard, type LucideIcon, MessageSquareText, ReceiptText, Settings as Cog, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router";
import { api, loadSession, saveSession, type Session } from "./api.ts";
import { Assistant } from "./assistant.tsx";
import { Guide } from "./guide.tsx";
import { ActivityPage } from "./pages/activity.tsx";
import { AgentPage, AgentsPage, NewAgentPage } from "./pages/agents.tsx";
import { AgreementPage, AgreementsPage, NewAgreementPage } from "./pages/agreements.tsx";
import { ConnectPage } from "./pages/connect.tsx";
import { EvidencePage } from "./pages/evidence.tsx";
import { OverviewPage } from "./pages/overview.tsx";
import { PaymentsPage } from "./pages/payments.tsx";
import { ProfilePage, useProfile } from "./pages/profile.tsx";
import { SettingsPage } from "./pages/settings.tsx";
import { ThemeToggle } from "./theme.tsx";
import { Avatar, cx, short } from "./ui.tsx";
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

/** On phones the first four sit in the tab bar and the rest under More. */
const TABS = 4;
const PROFILE: (typeof NAV)[number] = ["/profile", "Profile", UserRound];
const MORE = [PROFILE, ...NAV.slice(TABS)];

export const Wordmark = ({ light }: { light?: boolean }) => (
  <span className="inline-flex items-center gap-2.5">
    <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
      <rect width="32" height="32" rx="7" fill={light ? "#fff" : "var(--color-fill)"} />
      <path d="M23 9H11.6a2.8 2.8 0 0 0-.78 5.49M9 23h11.4a2.8 2.8 0 0 0 .78-5.49" fill="none" stroke={light ? "#10213d" : "var(--color-on-fill)"} strokeWidth="3" strokeLinecap="round" />
      <path d="M10.82 14.49L21.18 17.51" stroke="#e0a63a" strokeWidth="3" strokeLinecap="round" />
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
  const [menu, setMenu] = useState<"account" | "more" | null>(null);
  const q = useQueryClient();
  const { pathname } = useLocation();

  useEffect(() => setMenu(null), [pathname, session]);
  useEffect(() => {
    if (!menu) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [menu]);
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
      <header className="sticky top-0 z-20 border-b border-line bg-surface pt-[env(safe-area-inset-top)] lg:hidden">
        <div className="flex h-14 items-center gap-1 pl-4 pr-2">
          <span className="mr-auto"><Wordmark /></span>
          <button type="button" aria-expanded={menu === "account"} onClick={() => setMenu(menu === "account" ? null : "account")} className="flex min-h-11 items-center gap-1 rounded-md px-3 text-sm font-medium">
            <span className="sr-only">Account: </span>{session.account.role ?? "Wallet"}<ChevronDown className="size-4 text-muted" aria-hidden />
          </button>
          <button type="button" aria-label="Ask Stellar Trust AI" onClick={() => setChat(true)} className="grid size-11 place-items-center rounded-md"><MessageSquareText className="size-5" aria-hidden /></button>
        </div>
        {menu === "account" && <div className="absolute inset-x-0 top-full border-b border-line bg-surface shadow-xl"><AccountPanel session={session} onSwitch={enter} /></div>}
      </header>
      {menu && <div aria-hidden className="fixed inset-0 z-10 bg-black/40 lg:hidden" onClick={() => setMenu(null)} />}
      <aside className="hidden border-r border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="flex items-center justify-between pb-4 pl-5 pr-3 pt-5"><Wordmark /><ThemeToggle className="-my-1 grid size-9 place-items-center rounded-full text-muted hover:bg-canvas hover:text-ink" /></div>
        <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-1 short:gap-0.5 [scrollbar-width:thin]">
          {NAV.map(([to, label, Icon]) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                cx("flex min-h-10 shrink-0 items-center gap-3 rounded-full px-4 text-sm short:min-h-9", isActive ? "bg-fill font-medium text-on-fill" : "text-muted hover:bg-canvas hover:text-ink")
              }
            >
              <Icon className="size-4" aria-hidden />
              {label}
              <span aria-hidden className="ml-auto hidden size-1.5 rounded-full bg-[#e0a63a] in-aria-[current=page]:block" />
            </NavLink>
          ))}
        </nav>
        <div className="px-3 pb-2">
          <button type="button" onClick={() => setChat(true)} className="flex min-h-10 w-full items-center gap-3 rounded-full px-4 text-sm font-medium ring-1 ring-inset ring-line hover:bg-canvas">
            <MessageSquareText className="size-4" aria-hidden /> Ask Stellar Trust AI
          </button>
        </div>
        <AccountPanel session={session} onSwitch={enter} />
      </aside>
      <main key={session.account.address} className="flex min-h-[calc(100dvh-3.5rem)] min-w-0 flex-col pb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:min-h-0 lg:pb-0">
        <div className="flex-1 pb-6 lg:pb-0"><Routes>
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
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes></div>
        <Guide session={session} onSwitch={enter} />
      </main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {menu === "more" && (
          <div className="absolute inset-x-0 bottom-full border-t border-line bg-surface p-2 shadow-xl">
            {MORE.map(([to, label, Icon]) => (
              <NavLink key={to} to={to} className={({ isActive }) => cx("flex min-h-12 items-center gap-3 rounded-md px-3 text-[15px]", isActive && "bg-canvas font-medium")}>
                <Icon className="size-5" aria-hidden />{label}
              </NavLink>
            ))}
            <ThemeToggle label className="flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-[15px]" />
          </div>
        )}
        <div className="mx-auto grid max-w-xl grid-cols-5">
          {NAV.slice(0, TABS).map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => tab(isActive)}><Icon className="size-5" aria-hidden />{label}</NavLink>
          ))}
          <button type="button" aria-expanded={menu === "more"} onClick={() => setMenu(menu === "more" ? null : "more")} className={tab(MORE.some(([to]) => to === pathname))}>
            <Ellipsis className="size-5" aria-hidden />More
          </button>
        </div>
      </nav>
      <Assistant open={chat} onClose={() => setChat(false)} />
    </div>
  );
}

const tab = (active: boolean) =>
  cx("flex min-h-14 flex-col items-center justify-center gap-1 border-t-2 text-[11px]", active ? "border-brass font-semibold text-ink" : "border-transparent text-muted");

function AccountPanel({ session, onSwitch }: { session: Session; onSwitch: (a: Account) => Promise<void> }) {
  const { account } = session;
  const demo = account.kind === "demo" ? demoAddresses() : null;
  const [error, setError] = useState("");
  const { data: profile } = useProfile();
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3 text-sm lg:block lg:space-y-3 lg:px-5 lg:py-5">
      {demo ? (
        <div className="w-full">
          <p className="mb-1.5 text-xs text-muted">Demo: acting as</p>
          <div role="group" aria-label="Switch demo account" className="grid grid-cols-3 gap-1 rounded-full bg-canvas p-1 ring-1 ring-inset ring-line">
            {DEMO_ROLES.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={account.role === r}
                onClick={() => onSwitch({ kind: "demo", role: r, address: demo[r] }).then(() => setError(""), (e) => setError(e.message))}
                className={cx("min-h-11 rounded-full px-1 text-sm lg:min-h-8 lg:text-xs", account.role === r ? "bg-fill font-medium text-on-fill" : "text-muted hover:text-ink")}
              >
                {r}
              </button>
            ))}
          </div>
          {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
        </div>
      ) : (
        <p className="w-full text-muted">Wallet connected</p>
      )}
      <div className="flex w-full items-center justify-between gap-3 text-xs text-muted">
        <NavLink to="/profile" title={account.address} className={({ isActive }) => cx("-ml-1 flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-full p-1 pr-3 text-ink hover:bg-canvas lg:min-h-0", isActive && "bg-canvas")}>
          <Avatar name={profile?.name} className="size-8 text-xs" />
          <span className="min-w-0"><span className="block truncate text-sm font-medium">{profile?.name || "Profile"}</span><span className="block truncate text-muted">{short(account.address)}</span></span>
        </NavLink>
        <button type="button" className="min-h-11 shrink-0 underline underline-offset-4 hover:text-ink lg:min-h-0" onClick={() => { saveSession(null); window.dispatchEvent(new Event("signed-out")); }}>
          Sign out
        </button>
      </div>
    </div>
  );
}
