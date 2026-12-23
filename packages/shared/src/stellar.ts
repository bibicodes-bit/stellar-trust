/** Network and asset facts shared by every app. Testnet only by design. */
export const NETWORK = "stellar:testnet";
export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
export const EXPLORER = "https://stellar.expert/explorer/testnet";

export type AssetCode = "USDC" | "XLM";

/** Both assets are Stellar Asset Contracts with 7 decimals. */
export const ASSETS: Record<AssetCode, { contract: string; issuer?: string }> = {
  // Circle's Testnet USDC: https://developers.circle.com/stablecoins/usdc-contract-addresses
  USDC: {
    contract: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  },
  // The network's built-in contract for native XLM.
  XLM: { contract: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC" },
};

export function assetByContract(contract: string): AssetCode | undefined {
  return (Object.keys(ASSETS) as AssetCode[]).find((c) => ASSETS[c].contract === contract);
}

const DECIMALS = 7;
const UNIT = 10n ** BigInt(DECIMALS);

/** "12.5" -> 125000000n. Throws on anything that is not a plain decimal. */
export function toUnits(amount: string): bigint {
  const m = /^(\d{1,15})(?:\.(\d{1,7}))?$/.exec(amount.trim());
  if (!m) throw new Error(`Invalid amount: ${amount}`);
  return BigInt(m[1]!) * UNIT + BigInt((m[2] ?? "").padEnd(DECIMALS, "0"));
}

/** 125000000n -> "12.5" */
export function fromUnits(units: bigint | string): string {
  const v = BigInt(units);
  const abs = v < 0n ? -v : v;
  const frac = (abs % UNIT).toString().padStart(DECIMALS, "0").replace(/0+$/, "");
  return `${v < 0n ? "-" : ""}${abs / UNIT}${frac ? `.${frac}` : ""}`;
}

export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const contractUrl = (id: string) => `${EXPLORER}/contract/${id}`;
export const accountUrl = (id: string) => `${EXPLORER}/account/${id}`;
