import { type Bot, BotState, type Batch, type OrderInput, type TradeEventRecord } from './vendor/agentfun-bot.ts';

const SOL = 1_000_000_000n;
const EXPOSURE = 850_000_000n;
const compareMint = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
type Tick = { slot: number; buy: boolean; amount: number; wallet: string; price: number };
type Signal = { mint: string; kind: 'scout' | 'main' | 'momentum' | 'probe'; size: bigint; strength: number };
type Held = { since: number; peak: bigint; cost: bigint; kind: Signal['kind'] };

/** Rolling windows are anchored to the decision slot, never to wall-clock time. */
export function confirmation(ticks: Tick[], slot: number) {
  const windows = Array.from({ length: 3 }, () => ({ buy: 0, sell: 0, high: 0 }));
  const wallets = new Map<string, number>();
  for (const t of ticks) {
    const age = slot - t.slot;
    if (age < 0 || age >= 150) continue;
    const w = windows[2 - Math.floor(age / 50)];
    w.high = Math.max(w.high, t.price);
    if (t.buy) {
      w.buy += t.amount;
      wallets.set(t.wallet, (wallets.get(t.wallet) ?? 0) + t.amount);
    } else w.sell += t.amount;
  }
  const gross = windows.reduce((s, w) => s + w.buy, 0);
  const net = windows.map(w => w.buy - w.sell);
  const ok = net.every(n => n >= 1) && wallets.size >= 12 &&
    [...wallets.values()].every(v => v <= gross * 0.20) &&
    windows[0].high > 0 && windows[1].high > windows[0].high && windows[2].high > windows[1].high;
  return { ok, net, windows, rate: (net[0] + net[1] + net[2]) / 150 };
}

export function liquidation(state: BotState, mint: string, tokens: bigint, feeBps?: bigint): bigint {
  const c = state.curves.get(mint);
  if (!c || c.virtual_token_reserves <= 0n) return 0n;
  let out = tokens * c.virtual_quote_reserves / (c.virtual_token_reserves + tokens);
  if (out > c.real_quote_reserves) out = c.real_quote_reserves;
  const fee = feeBps ?? BigInt(state.hello.fees.protocol_bps_fallback + state.hello.fees.creator_bps_fallback);
  out = out * (10_000n - fee) / 10_000n - state.txFeeLamports();
  return out > 0n ? out : 0n;
}

export function probeDue(offensive: boolean, candidates: number, trips: number, elapsed: number, gap: number) {
  const target = Math.min(24, Math.floor(elapsed * 24 / 54_000));
  return offensive && candidates === 0 && target - trips >= 8 && gap >= 4500;
}

export class ReplayStrategy implements Bot {
  history = new Map<string, Tick[]>();
  held = new Map<string, Held>();
  intended = new Map<string, Signal['kind']>();
  bought = new Map<string, bigint>();
  roundTripped = new Set<string>();
  fees = new Map<string, bigint>();
  offensive = false;
  halted = false;
  start: number | null = null;
  lastProbe = -Infinity;
  equityPeak = 0n;

  onBatch(state: BotState, batch: Batch): OrderInput[] {
    this.start ??= batch.slot;
    if (this.equityPeak === 0n) this.equityPeak = BigInt(state.hello.capital.lamports);
    for (const f of batch.fills) {
      if (f.status !== 'filled') continue;
      if (f.side === 'buy') {
        const kind = this.intended.get(f.mint) ?? 'momentum';
        this.offensive ||= kind !== 'probe';
        this.bought.set(f.mint, (this.bought.get(f.mint) ?? 0n) + BigInt(f.quote_lamports));
        const old = this.held.get(f.mint);
        this.held.set(f.mint, { since: old?.since ?? batch.slot, peak: 0n, cost: 0n, kind });
      } else if (!state.positions.has(f.mint)) {
        if ((this.bought.get(f.mint) ?? 0n) >= 10_000_000n) this.roundTripped.add(f.mint);
        this.held.delete(f.mint);
      }
    }
    for (const e of batch.events) {
      if (e.event !== 'TradeEvent') continue;
      this.ingest(e);
    }
    // Inactive mints can rebuild confirmation from fresh trades when they return.
    for (const [mint, ticks] of this.history) {
      if (state.curves.get(mint)?.complete || !ticks.length || batch.slot - ticks[ticks.length - 1].slot >= 150) {
        this.history.delete(mint);
        if (!state.positions.has(mint)) this.fees.delete(mint);
      }
    }
    let equity = state.cash;
    for (const [mint, p] of state.positions) equity += liquidation(state, mint, p.token_amount, this.fees.get(mint));
    if (equity > this.equityPeak) this.equityPeak = equity;
    if (equity * 100n <= this.equityPeak * 82n) this.halted = true;

    const pending = new Set([...state.pending.values()].map(p => p.order.mint));
    const exiting = new Set<string>();
    const orders: OrderInput[] = [];
    const cap = state.hello.caps.max_orders_per_batch;
    for (const [mint, p] of state.positions) {
      const value = liquidation(state, mint, p.token_amount, this.fees.get(mint));
      const h = this.held.get(mint) ?? { since: batch.slot, peak: value, cost: p.cost_lamports, kind: 'momentum' as const };
      h.peak = value > h.peak ? value : h.peak;
      h.cost = p.cost_lamports;
      this.held.set(mint, h);
      const age = batch.slot - h.since;
      const stop = value * 100n <= p.cost_lamports * 93n;
      const trail = value * 100n <= h.peak * 92n;
      const timeout = age >= (h.kind === 'probe' ? 50 : h.kind === 'momentum' ? 250 : 600);
      const profit = h.kind === 'momentum' && value * 100n >= p.cost_lamports * 112n;
      if ((this.halted || stop || trail || timeout || profit) && !pending.has(mint) && orders.length < cap) {
        orders.push({ side: 'sell', mint, token_amount: p.token_amount, max_slippage_bps: 1500 });
        exiting.add(mint);
      }
    }
    if (this.halted) return orders;

    const candidates: Signal[] = [];
    for (const [mint, ticks] of this.history) {
      const c = state.curves.get(mint);
      if (!c || c.complete || this.roundTripped.has(mint) || batch.slot - c.reserves_slot > 50) continue;
      const s = confirmation(ticks, batch.slot);
      if (!s.ok) continue;
      const reserve = Number(c.real_quote_reserves) / 1e9;
      const projection = Math.max(0, 85 - reserve) / s.rate;
      if (reserve >= 57 && reserve <= 83 && projection < 750 && s.net[2] > s.net[1] * 1.15) {
        candidates.push({ mint, kind: 'main', size: 200_000_000n, strength: 3 + s.rate });
      } else if (reserve >= 20 && reserve < 57 && projection <= 1500) {
        candidates.push({ mint, kind: 'scout', size: 25_000_000n, strength: 2 + s.rate });
      } else if (reserve >= 10 && reserve <= 83 && s.windows[2].buy >= s.windows[1].buy * 0.90) {
        candidates.push({ mint, kind: 'momentum', size: 75_000_000n, strength: 1 + s.rate });
      }
    }
    if (probeDue(this.offensive, candidates.length, this.roundTripped.size, batch.slot - this.start, batch.slot - this.lastProbe)) {
      const probes = [...this.history.keys()].filter(mint => {
        const c = state.curves.get(mint)!;
        return !c.complete && batch.slot - c.reserves_slot < 20 && c.real_quote_reserves >= 10n * SOL &&
          !this.roundTripped.has(mint) && !state.positions.has(mint) && !pending.has(mint);
      }).sort(compareMint);
      if (probes.length) candidates.push({ mint: probes[0], kind: 'probe', size: 10_100_000n, strength: 0 });
    }
    candidates.sort((a, b) => b.strength - a.strength || compareMint(a.mint, b.mint));
    let exposure = [...state.positions.values()].reduce((n, p) => n + p.cost_lamports, 0n)
      + BigInt(orders.length) * state.txFeeLamports();
    for (const p of state.pending.values()) {
      exposure += state.txFeeLamports();
      if (p.order.side === 'buy') exposure += BigInt(p.order.quote_lamports);
    }
    let cash = state.freeCashLamports() - BigInt(orders.length) * state.txFeeLamports();
    let count = state.committedPositionCount();
    for (const s of candidates) {
      if (orders.length >= cap) break;
      if (pending.has(s.mint) || exiting.has(s.mint)) continue;
      const pos = state.positions.get(s.mint);
      const upgrade = pos && this.held.get(s.mint)?.kind === 'scout' && s.kind === 'main';
      if (pos && !upgrade) continue;
      if (!pos && count >= state.hello.caps.max_open_positions) continue;
      const amount = upgrade ? s.size - pos.cost_lamports : s.size;
      const debit = amount + state.txFeeLamports();
      if (amount <= 0n || state.maxBuyLamports(s.mint) < amount || cash < debit || exposure + debit > EXPOSURE) continue;
      orders.push({ side: 'buy', mint: s.mint, quote_lamports: amount, max_slippage_bps: 500 });
      this.intended.set(s.mint, s.kind);
      if (s.kind === 'probe') this.lastProbe = batch.slot;
      exposure += debit;
      cash -= debit;
      if (!pos) count++;
    }
    return orders;
  }

  ingest(e: TradeEventRecord) {
    const quote = Number(e.quote_amount ?? e.sol_amount) / 1e9;
    const ticks = this.history.get(e.mint) ?? [];
    const first = ticks.findIndex(t => t.slot > e.slot - 150);
    if (first === -1) ticks.length = 0;
    else if (first > 0) ticks.splice(0, first);
    ticks.push({ slot: e.slot, buy: e.is_buy, amount: quote, wallet: e.user,
      price: Number(e.virtual_quote_reserves) / Math.max(1, Number(e.virtual_token_reserves)) });
    this.history.set(e.mint, ticks);
    this.fees.set(e.mint, BigInt(e.fee_basis_points) + BigInt(e.creator_fee_basis_points)
      + BigInt(e.buyback_fee_basis_points ?? '0') + BigInt(e.cashback_fee_basis_points ?? '0')
      + BigInt(e.holder_rewards_bps ?? '0'));
  }
}
