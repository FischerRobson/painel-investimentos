// Heat map and performance by asset, both over the last 30 days. Stock and FII quotes are the ones the page already fetched
// (no extra brapi call); /api/benchmarks brings crypto, fx, CDI and IPCA. The fetch (useComparison) lives on the Portfolio
// page, which waits for the result before showing everything.
import type { Comparison } from "../../lib/comparison";
import { HeatMap } from "./HeatMap";
import { Performance } from "./Performance";

export function RecentDays({ d, error, version }: { d: Comparison | null; error: string | null; version: string }) {
  return <>
    <HeatMap d={d} error={error} />
    <Performance d={d} error={error} version={version} />
  </>;
}
