import { hash } from "@stellar/stellar-sdk";

/** JSON with sorted keys, so equal data always hashes the same. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${canonicalJson(x)}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

export function sha256Hex(data: string): string {
  return Array.from(hash(new TextEncoder().encode(data)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The single hash the seller commits on-chain for a milestone's evidence. */
export const evidenceBundleHash = (contentHashes: string[]) => sha256Hex(canonicalJson([...contentHashes].sort()));
