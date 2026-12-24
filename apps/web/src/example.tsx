/** Example screens for the opening page, built from the app's own components and always labelled as an example. */
import { toUnits } from "@stellar-trust/shared";
import type { ReactNode } from "react";
import type { Milestone } from "./api.ts";
import { Badge, Bar, Card, Heading, money, Status } from "./ui.tsx";

const ASSET = "XLM";
const PARTS = [["Order confirmed", "500"], ["Production", "700"], ["Delivery", "800"]] as const;
const milestones = (...status: Milestone["status"][]): Milestone[] =>
  PARTS.map(([title, amount], index) => ({
    index, title, amount: toUnits(amount).toString(), status: status[index]!,
    condition: "", deadline: "", evidenceHash: null, approvalRequestedAt: null,
  }));
const TOTAL = PARTS.reduce((n, [, amount]) => n + toUnits(amount), 0n).toString();

const Rows = ({ children }: { children: ReactNode }) => (
  <Card className="overflow-hidden p-0"><ul className="divide-y divide-line text-sm">{children}</ul></Card>
);
const Row = ({ title, detail, children }: { title: string; detail?: string; children: ReactNode }) => (
  <li className="flex min-h-17 flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3">
    <div className="min-w-0 flex-1 basis-64">
      <p className="break-words font-medium">{title}</p>
      {detail && <p className="mt-0.5 break-words text-muted">{detail}</p>}
    </div>
    {children}
  </li>
);
const MilestoneRows = ({ list, plain }: { list: Milestone[]; plain?: boolean }) => (
  <Rows>
    {list.map((m) => (
      <li key={m.index} className="flex min-h-13 flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 sm:flex-nowrap">
        <span aria-hidden className="text-xs font-medium text-brass tabular-nums">0{m.index + 1}</span>
        <span className="min-w-0 flex-1 font-medium">{m.title}</span>
        {!plain && <span className="order-last w-full pl-7 sm:order-none sm:w-auto sm:pl-0"><Status value={m.status} /></span>}
        <span className="w-18 shrink-0 text-right font-medium tabular-nums">{money(m.amount, ASSET)}</span>
      </li>
    ))}
  </Rows>
);

const SCREENS: ReactNode[] = [
  <MilestoneRows plain list={milestones("pending", "pending", "pending")} />,
  <Card>
    <Heading action={<Status value="funded" />}>Escrow contract</Heading>
    <p className="text-sm text-muted">Holding</p>
    <p className="text-3xl font-semibold tracking-tight tabular-nums">{money(TOTAL, ASSET)}</p>
    <p className="mt-4 border-t border-line pt-4 text-sm text-muted">It can only go to the seller or back to you.</p>
  </Card>,
  <Rows>
    <Row title="Production certificate"><Badge>From seller</Badge></Row>
    <Row title="Document Verification" detail="All checks passed."><Badge tone="agent">Agent report</Badge></Row>
    <li className="px-5 py-4">
      <p className="mb-2 flex justify-between gap-3"><span className="font-medium">Agent budget</span><span className="text-muted tabular-nums">1 of 20 {ASSET} spent</span></p>
      <Bar value={1n} max={20n} tone="bg-agent" label="Example agent budget used" />
    </li>
  </Rows>,
  <MilestoneRows list={milestones("released", "submitted", "pending")} />,
];

/** The screen behind each step of "How a payment works". */
export const StepScreen = ({ index }: { index: number }) => (
  <figure className="w-full min-w-0 max-w-md">
    {SCREENS[index]}
    <figcaption className="mt-3 text-center text-xs text-white/65">Example from the app</figcaption>
  </figure>
);
