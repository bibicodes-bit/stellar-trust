/** Solid line pictures for navy panels. Decoration only: nearby text always carries the meaning. */
import type { ReactNode } from "react";

const GOLD = "#e0a63a";
const PICTURES: ReactNode[] = [
  // Signed terms
  <><path d="M14 3h13l6 6v18H14Z" /><path d="M27 3v6h6M18 13h11M18 17h7" /><path d="M18 23c2-4 3-4 3.5 0s2 1 3.5-1 2 1 4 .5" stroke={GOLD} /></>,
  // Locked funds
  <><rect x="12" y="13" width="22" height="14" rx="2.5" /><path d="M16.5 13V9.5a6.5 6.5 0 0 1 13 0V13" /><path d="M23 18v4" stroke={GOLD} strokeWidth="2.2" /></>,
  // Checked evidence
  <><circle cx="20.5" cy="13" r="9.5" /><path d="M27.5 20l7 7" strokeWidth="2.2" /><path d="M16.5 13l3 3 5.5-6.5" stroke={GOLD} /></>,
  // Payment released: a coin with our mark
  <><circle cx="23" cy="15" r="12.5" /><g transform="translate(9.4 1.4) scale(.85)" strokeWidth="2"><path d="M23 9H11.6a2.8 2.8 0 0 0-.78 5.49M9 23h11.4a2.8 2.8 0 0 0 .78-5.49" /><path d="M10.82 14.49L21.18 17.51" stroke={GOLD} /></g></>,
];

export const Picture = ({ index, className }: { index: number; className?: string }) => (
  <svg viewBox="0 0 46 30" className={className} fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{PICTURES[index]}</svg>
);
