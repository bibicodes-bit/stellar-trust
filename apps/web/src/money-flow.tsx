import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import type { Agreement } from "./api.ts";
import { moneyFlow } from "./flow.ts";
import { Card, cx, Heading, money } from "./ui.tsx";

export function MoneyFlow({ a }: { a: Agreement }) {
  const f = moneyFlow(a);
  const amount = (n: bigint) => money(n, a.asset);
  const note = a.status === "cancelled" ? "This agreement was cancelled before any money moved." : !f.funded ? "No money has moved yet." : "";
  return (
    <Card className="mb-5">
      <Heading>Where the money is</Heading>
      <ol className="grid items-stretch sm:grid-cols-[minmax(0,1fr)_minmax(5.5rem,0.6fr)_minmax(0,1fr)_minmax(5.5rem,0.6fr)_minmax(0,1fr)]">
        <Stop name="Buyer" tone="border-ink" label={f.funded ? "Paid in" : "To pay in"} value={amount(BigInt(a.total))} extra={f.returned > 0n && `${amount(f.returned)} returned`} />
        <Path label={f.funded ? "Funded" : "Buyer funds"} on={f.funded} tone="text-ink" back={f.returned > 0n} />
        <Stop name="Escrow contract" tone="border-brass" label="Holding" value={amount(f.held)} />
        <Path label={f.paid > 0n ? "Buyer approved" : "Buyer approves"} on={f.paid > 0n} tone="text-settled" />
        <Stop name="Seller" tone="border-settled" label="Received" value={amount(f.paid)} />
      </ol>
      {note && <p className="mt-4 text-sm text-muted">{note}</p>}
      {f.ruled > 0n && <p className="mt-4 text-sm text-muted">Not shown above: {amount(f.ruled)} that a dispute ruling divided between buyer and seller. Open that transaction below to see each share.</p>}
    </Card>
  );
}

const Stop = ({ name, tone, label, value, extra }: { name: string; tone: string; label: string; value: string; extra?: string | false }) => (
  <li className={cx("flex min-w-0 flex-col justify-center rounded-xl border-2 px-4 py-3 text-center", tone)}>
    <span className="text-sm font-semibold">{name}</span>
    <span className="mt-1 text-xs text-muted">{label}</span>
    <span className="break-words text-lg font-semibold tabular-nums">{value}</span>
    {extra && <span className="text-xs text-muted tabular-nums">{extra}</span>}
  </li>
);

/** Solid once money has moved that way, dashed until then. Runs down on phones and across on wider screens. */
const Path = ({ label, on, tone, back }: { label: string; on: boolean; tone: string; back?: boolean }) => (
  <li className={cx("flex items-center justify-center gap-2 py-1 sm:flex-col sm:gap-1 sm:px-1.5 sm:py-0", on ? tone : "text-muted")}>
    <span className="order-2 text-xs sm:order-none sm:text-center">{label}</span>
    <Line dashed={!on} />
    {back && <><Line back /><span className="order-3 text-xs sm:order-none">Refunded</span></>}
  </li>
);

const Line = ({ dashed, back }: { dashed?: boolean; back?: boolean }) => {
  const [Across, Down] = back ? [ArrowLeft, ArrowUp] : [ArrowRight, ArrowDown];
  return (
    <span aria-hidden className={cx("flex items-center sm:w-full", back ? "flex-col-reverse sm:flex-row-reverse" : "flex-col sm:flex-row")}>
      <span className={cx("h-5 border-l-2 sm:h-0 sm:flex-1 sm:border-l-0 sm:border-t-2", dashed && "border-dashed")} />
      <Across className={cx("hidden size-4 sm:block", back ? "-mr-1.5" : "-ml-1.5")} /><Down className={cx("size-4 sm:hidden", back ? "-mb-1.5" : "-mt-1.5")} />
    </span>
  );
};
