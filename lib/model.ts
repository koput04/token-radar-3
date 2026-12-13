// Launch-readiness composite radar — model.
//
// Question answered: among protocols that record no token yet, which look
// *ready* to launch one, and what would that token plausibly be worth if the
// protocol's record stayed as it is? Readiness is a 0–100 composite of four
// snapshot-only signals; implied value is TVL scaled by a market-wide anchor
// multiple and then weighted by readiness, so a big but unready protocol is
// discounted and a mature, growing one is not.
//
// Components (weights sum to 100):
//   maturity   30  age since DefiLlama began tracking it (listed_at), square-root
//                  scaled, full marks at four years. A protocol that has run
//                  for years with no token has a record a launch can price.
//   scale      30  log TVL between the $10M board floor and $3B. Scale is
//                  what a launch distributes over; below $10M the record is
//                  too thin to rank, so those protocols are excluded.
//   growth     20  the snapshot carries only change_7d, so it is compounded
//                  to a 90-day-equivalent rate, capped to [-50%, +75%], and
//                  squashed with tanh. This is a momentum proxy, NOT a
//                  measured 90-day change; the dashboard says so.
//   propensity 20  share of same-category peers in the full snapshot that
//                  already record a token (Laplace-smoothed). Categories
//                  where peers routinely tokenize launch more readily than
//                  categories where almost nobody does.
//
// Implied value = TVL x anchor x (0.30 + 0.70 x readiness/100), where the
// anchor is the median mcap/TVL of tokenized protocols in the snapshot that
// report a market cap. It is one market-wide anchor, deliberately not a
// per-category multiple: category enters through propensity instead.
//
// Exclusions, applied in order and counted in the funnel the dashboard shows:
//   1. a token is already recorded (gecko_id or symbol present);
//   2. wrapper categories: Bridge, Canonical Bridge, Cross Chain Bridge,
//      Liquid Staking, Liquid Restaking, Restaked BTC, CEX — products of a
//      token that already trades, or custodians, not pre-token protocols;
//   3. name carries wrapped/staked/staking, begins with an exchange name, or
//      ends in a version marker (V2, 2.0, ...) — a version of a protocol
//      whose token may already exist under the base name;
//   4. TVL below the $10M board floor.
// Missing data is never invented: no listed_at scores a neutral 35% of the
// maturity weight and is flagged; no change_7d scores half the growth weight
// and is flagged; no category uses the market-wide tokenized share.
// Deterministic: same snapshot bytes in, same board out. No network.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Row {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  growth_90d_equiv_pct: number | null;
  age_days: number | null;
  listed_at: string | null;
  readiness: number;
  parts: { maturity: number; scale: number; growth: number; propensity: number };
  category_peers: number;
  category_tokenized: number;
  propensity_pct: number;
  watchlist: boolean;
  flags: string[];
}

const BOARD_FLOOR_USD = 10_000_000;
const WRAPPER_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking',
  'Liquid Restaking', 'Restaked BTC', 'CEX',
]);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const round2 = (x: number): number => Math.round(x * 100) / 100;

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols/watchlist arrays missing');
  }
  return raw;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Concrete, costed farm plan. Category sets the core action; chains and
 *  readiness set where and how hard to push. No step promises an airdrop. */
function farmSteps(p: Protocol, readiness: number): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const second = p.chains[1];
  const cat = p.category ?? 'Uncategorized';
  const action: Record<string, string> = {
    'Dexs': `Swap a small pair on ${p.name} two or three times a week and add a modest liquidity position you can leave for 30+ days; budget $100–$500 of working capital plus a few dollars of gas.`,
    'Lending': `Supply a stablecoin or blue-chip asset on ${p.name}, then borrow a small amount against it and repay after a week; $100–$500 supplied for 30+ days builds the record, cost is gas plus borrow interest.`,
    'Derivatives': `Open a small, fully-collateralised position on ${p.name} and close it after a day or two, repeating weekly; keep notional under $200 so funding and fees stay in single dollars.`,
    'Yield': `Deposit into one of ${p.name}'s vaults or pools with $100–$500 and leave it for at least 30 days, claiming and re-depositing any rewards weekly so activity is continuous, not one-off.`,
    'Yield Aggregator': `Route a $100–$500 deposit through ${p.name} into its underlying strategy and hold 30+ days; check weekly that the position is still earning and not sitting idle after a strategy rotation.`,
    'RWA': `Complete any KYC ${p.name} requires first (often the real gate for RWA), then make the minimum purchase the product allows and hold it; expect $100+ minimums and a 30–90 day horizon.`,
    'CDP': `Mint a small amount of ${p.name}'s stablecoin against over-collateralised blue-chip collateral, keep the ratio conservative, and hold the debt for 30+ days; cost is gas plus a low stability fee.`,
    'Risk Curators': `Deposit $100–$500 into a vault curated by ${p.name} on ${chain} and stay for 30+ days; curators reward sticky deposits, so avoid hopping between their vaults every week.`,
    'Onchain Capital Allocator': `Allocate $100–$500 through ${p.name} and leave the position untouched for 30+ days, checking monthly; allocators typically snapshot duration-weighted balances, not trade count.`,
    'Basis Trading': `Deposit $100–$500 into ${p.name}'s basis or delta-neutral product and hold through at least one funding cycle (about 30 days); read the lockup and withdrawal-queue terms before depositing.`,
    'Prediction Market': `Trade small sizes ($10–$50 per market) on ${p.name} across several unrelated markets each week for a month; breadth of markets usually matters more than one large bet.`,
  };
  const core = action[cat] ??
    `Use ${p.name}'s core product on ${chain} with $100–$500 of working capital, repeat the main action weekly, and keep the position open for at least 30 days so the record shows duration, not a single visit.`;
  const pace = readiness >= 65
    ? `Readiness is high (${readiness.toFixed(0)}/100): start now and keep activity unbroken, because a launch snapshot can land any week and usually looks back months.`
    : readiness >= 45
      ? `Readiness is middling (${readiness.toFixed(0)}/100): seed a small position now, then top up only if TVL keeps growing; revisit this row monthly.`
      : `Readiness is low (${readiness.toFixed(0)}/100): treat this as an early seed only — minimum size, no lockups you cannot exit, and re-check before adding capital.`;
  return [
    `Verify ${p.name} from its official site and docs first (never a search-ad link), and confirm the ${chain} deployment address before connecting a wallet; this takes ten minutes and costs nothing.`,
    `Fund a fresh wallet on ${chain}${second ? ` (or ${second} if fees are lower there)` : ''} with gas plus your farming amount, keeping this protocol's funds separate so its record is easy to audit later.`,
    core,
    pace,
    `Track it monthly: note your deposit date, size and any points or tiers ${p.name} shows, and exit if TVL falls by half or the team announces a token with no user allocation — capital preservation beats points.`,
  ];
}

export interface Radar {
  meta: Record<string, unknown>;
  rows: Row[];
  funnel: { label: string; count: number }[];
  categories: { name: string; peers: number; tokenized: number; propensity_pct: number; on_board: number }[];
}

export function buildRadar(snapshot: Snapshot): Radar {
  const asOf = Date.parse(`${snapshot.as_of}T00:00:00Z`);
  const watch = new Set(snapshot.watchlist);

  // Category propensity from the whole snapshot, tokenized peers included.
  const catStats = new Map<string, { peers: number; tokenized: number }>();
  let tokenizedTotal = 0;
  for (const p of snapshot.protocols) {
    const key = p.category ?? 'Uncategorized';
    const s = catStats.get(key) ?? { peers: 0, tokenized: 0 };
    s.peers += 1;
    if (p.gecko_id !== null || p.symbol !== null) { s.tokenized += 1; tokenizedTotal += 1; }
    catStats.set(key, s);
  }
  const marketShare = tokenizedTotal / snapshot.protocols.length;

  // One market-wide anchor multiple from tokenized protocols reporting mcap.
  const multiples = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .map((p) => p.mcap_usd! / p.tvl_usd);
  const anchor = Math.round(median(multiples) * 10000) / 10000;

  const funnel = [
    { label: 'Protocols in snapshot', count: snapshot.protocols.length },
    { label: 'Token already recorded — excluded', count: 0 },
    { label: 'Wrapper / custodian category — excluded', count: 0 },
    { label: 'Wrapped, exchange or version name — excluded', count: 0 },
    { label: 'TVL below $10M board floor — excluded', count: 0 },
    { label: 'On the readiness board', count: 0 },
  ];

  const rows: Row[] = [];
  for (const p of snapshot.protocols) {
    if (p.gecko_id !== null || p.symbol !== null) { funnel[1]!.count += 1; continue; }
    if (p.category !== null && WRAPPER_CATEGORIES.has(p.category)) { funnel[2]!.count += 1; continue; }
    if (WRAPPED_WORD.test(p.name) || EXCHANGE_PREFIX.test(p.name) || VERSION_SUFFIX.test(p.name)) {
      funnel[3]!.count += 1; continue;
    }
    if (p.tvl_usd < BOARD_FLOOR_USD) { funnel[4]!.count += 1; continue; }

    const flags: string[] = [];
    let ageDays: number | null = null;
    let maturity: number;
    if (p.listed_at === null) {
      maturity = 30 * 0.35;
      flags.push('listing date unreported — maturity scored neutral');
    } else {
      ageDays = Math.max(0, Math.round((asOf - Date.parse(`${p.listed_at}T00:00:00Z`)) / 86_400_000));
      maturity = 30 * Math.sqrt(clamp01(ageDays / 1460));
    }

    const scale = 30 * clamp01((Math.log10(p.tvl_usd) - 7) / (Math.log10(3_000_000_000) - 7));

    let growth90: number | null = null;
    let growth: number;
    if (p.change_7d === null) {
      growth = 10;
      flags.push('7-day change unreported — growth scored neutral');
    } else {
      const raw = Math.pow(1 + p.change_7d / 100, 90 / 7) - 1;
      growth90 = Math.min(0.75, Math.max(-0.5, raw));
      growth = 20 * (0.5 + 0.5 * Math.tanh(growth90 / 0.6));
    }

    const cat = p.category ?? 'Uncategorized';
    const stats = catStats.get(cat) ?? { peers: 0, tokenized: 0 };
    const propensity = p.category === null
      ? marketShare
      : (stats.tokenized + 2) / (stats.peers + 4);
    if (p.category === null) flags.push('category unreported — market-wide propensity used');
    const propensityPts = 20 * propensity;

    const readiness = maturity + scale + growth + propensityPts;
    const implied = Math.max(1, Math.round(p.tvl_usd * anchor * (0.3 + 0.7 * (readiness / 100))));

    rows.push({
      slug: p.slug, name: p.name, rank: 0, implied_value_usd: implied,
      farm_steps: farmSteps(p, readiness),
      category: cat, chains: p.chains, tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      growth_90d_equiv_pct: growth90 === null ? null : round2(growth90 * 100),
      age_days: ageDays, listed_at: p.listed_at,
      readiness: round2(readiness),
      parts: {
        maturity: round2(maturity), scale: round2(scale),
        growth: round2(growth), propensity: round2(propensityPts),
      },
      category_peers: stats.peers, category_tokenized: stats.tokenized,
      propensity_pct: round2(propensity * 100),
      watchlist: watch.has(p.slug), flags,
    });
  }

  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || b.readiness - a.readiness || a.slug.localeCompare(b.slug));
  rows.forEach((r, i) => { r.rank = i + 1; });
  funnel[5]!.count = rows.length;

  const onBoard = new Map<string, number>();
  for (const r of rows) onBoard.set(r.category, (onBoard.get(r.category) ?? 0) + 1);
  const categories = [...onBoard.entries()].map(([name, count]) => {
    const s = catStats.get(name) ?? { peers: 0, tokenized: 0 };
    return {
      name, peers: s.peers, tokenized: s.tokenized,
      propensity_pct: round2(((s.tokenized + 2) / (s.peers + 4)) * 100),
      on_board: count,
    };
  }).sort((a, b) => b.propensity_pct - a.propensity_pct);

  return {
    meta: {
      title: 'Launch-readiness composite radar',
      as_of: snapshot.as_of, source: snapshot.source,
      floor_usd: snapshot.floor_usd, board_floor_usd: BOARD_FLOOR_USD,
      anchor_multiple: anchor, anchor_sample: multiples.length,
      watchlist_size: snapshot.watchlist.length,
      watchlist_covered: rows.filter((r) => r.watchlist).length,
      board_size: rows.length,
    },
    rows, funnel, categories,
  };
}

/** Gate-shape self-check; returns the first problem or null. */
export function boardIssue(radar: Radar, snapshot: Snapshot): string | null {
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  if (radar.rows.length < 100 || radar.rows.length > 4000) return `board holds ${radar.rows.length} rows`;
  const seen = new Set<string>();
  let prev = Number.POSITIVE_INFINITY;
  for (const [i, r] of radar.rows.entries()) {
    if (!slugs.has(r.slug)) return `invented slug ${r.slug}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (r.rank !== i + 1) return `rank gap at ${r.slug}`;
    if (!(r.implied_value_usd > 0) || r.implied_value_usd > prev) return `value rises at ${r.slug}`;
    prev = r.implied_value_usd;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `farm steps at ${r.slug}`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `farm step length at ${r.slug}`;
  }
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist slug missing: ${slug}`;
  return null;
}

export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
