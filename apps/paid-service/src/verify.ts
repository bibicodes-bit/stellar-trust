/**
 * Document checks that need no trust in the document's author: check digits
 * defined by public standards, arithmetic and dates. They catch typos and
 * crude fabrication. They cannot prove that goods exist or were delivered.
 */
export interface Finding {
  check: string;
  result: "pass" | "fail" | "missing";
  detail: string;
}

export interface Report {
  verdict: "consistent" | "inconsistent" | "incomplete";
  summary: string;
  findings: Finding[];
  limitations: string;
}

/** ISO 6346 freight container number, for example CSQU3054383. */
export function validContainer(id: string): boolean {
  if (!/^[A-Z]{3}[UJZ]\d{7}$/.test(id)) return false;
  const value = (c: string) => {
    if (/\d/.test(c)) return Number(c);
    const n = c.charCodeAt(0) - 55; // A = 10, skipping multiples of 11
    return n + Math.floor((n - 1) / 10);
  };
  const sum = [...id.slice(0, 10)].reduce((s, c, i) => s + value(c) * 2 ** i, 0);
  return (sum % 11) % 10 === Number(id[10]);
}

/** ISO 7064 mod 97-10, used by LEI codes (ISO 17442) and IBANs (ISO 13616). */
function mod97(s: string): number {
  let r = 0;
  for (const c of s) for (const d of parseInt(c, 36).toString()) r = (r * 10 + Number(d)) % 97;
  return r;
}
export const validLei = (s: string) => /^[A-Z0-9]{18}\d{2}$/.test(s) && mod97(s) === 1;
export const validIban = (s: string) =>
  /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s) && mod97(s.slice(4) + s.slice(0, 4)) === 1;

/** GS1 GTIN-8/12/13/14 check digit. */
export function validGtin(s: string): boolean {
  if (!/^(\d{8}|\d{12,14})$/.test(s)) return false;
  const d = [...s].map(Number);
  const last = d.pop()!;
  const sum = d.reverse().reduce((t, n, i) => t + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === last;
}

const field = (doc: string, ...names: string[]) =>
  new RegExp(`^[ \\t]*(?:${names.join("|")})[ \\t]*[:#][ \\t]*(.+)$`, "im").exec(doc)?.[1]?.trim();
const num = (s: string) => Number(s.replace(/,/g, ""));

export function verifyDocument(doc: string, now = new Date()): Report {
  const findings: Finding[] = [];
  const add = (check: string, ok: boolean, detail: string) =>
    findings.push({ check, result: ok ? "pass" : "fail", detail });
  const missing = (check: string, detail: string) => findings.push({ check, result: "missing", detail });

  const issuer = field(doc, "supplier", "issuer", "manufacturer");
  issuer ? add("Issuer named", true, issuer) : missing("Issuer named", "No supplier, issuer or manufacturer line");

  const ref = field(doc, "certificate no", "certificate", "document no", "invoice no", "reference");
  ref ? add("Document reference", true, ref) : missing("Document reference", "No certificate, invoice or reference number");

  const date = field(doc, "date", "issued", "issue date");
  const time = date ? Date.parse(date) : NaN;
  if (!date) missing("Issue date", "No date line");
  else if (Number.isNaN(time)) add("Issue date", false, `"${date}" is not a readable date`);
  else add("Issue date", time <= now.getTime(), time <= now.getTime() ? date : `${date} is in the future`);

  // Quantities: "120 x 5.50 = 660.00"
  for (const m of doc.matchAll(/([\d,]+(?:\.\d+)?)\s*[x×*]\s*([\d,]+(?:\.\d+)?)\s*=\s*([\d,]+(?:\.\d+)?)/g)) {
    const want = num(m[1]!) * num(m[2]!);
    const ok = Math.abs(want - num(m[3]!)) < 0.005;
    add("Line arithmetic", ok, ok ? m[0] : `${m[0]}, but the product is ${want}`);
  }

  const ids: [string, string | undefined, (s: string) => boolean, string][] = [
    ["Container number", field(doc, "container", "container no"), validContainer, "ISO 6346"],
    ["Legal entity identifier", field(doc, "lei"), validLei, "ISO 17442"],
    ["Bank account", field(doc, "iban"), validIban, "ISO 13616"],
    ["Product code", field(doc, "gtin"), validGtin, "GS1"],
  ];
  for (const [name, raw, valid, standard] of ids) {
    if (!raw) continue;
    const id = raw.toUpperCase().replace(/[\s-]/g, "");
    const ok = valid(id);
    add(name, ok, `${id} ${ok ? "passes" : "fails"} the ${standard} check digit`);
  }

  const count = (r: Finding["result"]) => findings.filter((f) => f.result === r).length;
  const failed = count("fail");
  const absent = count("missing");
  return {
    verdict: failed ? "inconsistent" : absent ? "incomplete" : "consistent",
    summary: failed
      ? `${failed} of ${findings.length} checks failed.`
      : absent
        ? `No check failed, but ${absent} expected ${absent === 1 ? "detail is" : "details are"} missing.`
        : `All ${findings.length} checks passed.`,
    findings,
    limitations:
      "Checks internal consistency and standard check digits only. It does not confirm that the issuer exists, that goods were made or that anything was delivered.",
  };
}
