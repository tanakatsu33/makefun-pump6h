import { type Batch, BotState, type OrderInput } from './vendor/agentfun-bot.ts';

const SOL = 1_000_000_000;
type Tick = { slot: number; buy: number; sell: number; user: string; price: number };
type Signal = { confirmed: boolean; accelerating: boolean; projection: number; gross: number };
type Leg = 'scout' | 'main' | 'momentum' | 'probe';
type Entry = { leg: Leg; slot: number; high: number };

/** Three trailing, non-overlapping 50-slot windows, oldest first. */
export function confirmation(ticks: Tick[], slot: number, reserve: number): Signal {
  const windows = [0, 1, 2].map(() => ({ buy: 0, sell: 0, high: 0 }));
  const wallets = new Map<string, number>();
  for (const t of ticks) {
    const age = slot - t.slot;
    if (age < 0 || age >= 150) continue;
    const w = windows[2 - Math.floor(age / 50)];
    w.buy += t.buy;
    w.sell += t.sell;
    w.high = Math.max(w.high, t.price);
    if (t.buy > 0) wallets.set(t.user, (wallets.get(t.user) ?? 0) + t.buy);
  }
  const gross = windows.reduce((n, w) => n + w.buy, 0);
  const maxShare = gross ? Math.max(0, ...wallets.values()) / gross : 1;
  const net = windows.map(w => w.buy - w.sell);
  const confirmed = net.every(n => n >= 1.0) && wallets.size >= 12 && maxShare <= 0.20
    && windows[0].high < windows[1].high && windows[1].high < windows[2].high
    && windows[2].buy >= windows[1].buy * 0.90;
  return {
    confirmed,
    accelerating: net[2] > net[1] * 1.15,
    projection: net[2] > 0 ? Math.max(0, 85 - reserve) / (net[2] / 50) : Infinity,
    gross,
  };
}

/** Sparse fallback: at least eight round trips behind, never before an offensive fill. */
export function probeDue(elapsed: number, roundTrips: number, offensiveFills: number, sinceProbe: number): boolean {
  const target = Math.min(24, Math.floor(elapsed / 2250));
  return offensiveFills > 0 && target - roundTrips >= 8 && sinceProbe >= 4500;
}

export function createStrategy() {
  const history = new Map<string, Tick[]>();
  const entries = new Map<string, Entry>();
  const feeBps = new Map<string, number>();
  const bought = new Set<string>();
  const sold = new Set<string>();
  const attempted = new Map<string, number>();
  let start = -1;
  let lastProbe = -Infinity;
  let offensiveFills = 0;
  let peakEquity = 0;
  let halted = false;

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      if (start < 0) start = batch.slot;
      for (const f of batch.fills) {
        if (f.status !== 'filled') continue;
        if (f.side === 'buy') {
          bought.add(f.mint);
          const e = entries.get(f.mint);
          if (e) {
            e.slot = f.slot;
            if (e.leg !== 'probe') offensiveFills++;
          }
        } else if (!state.positions.has(f.mint) && bought.has(f.mint)) {
          sold.add(f.mint);
          entries.delete(f.mint);
        }
      }
      for (const event of batch.events) {
        if (event.event !== 'TradeEvent') continue;
        feeBps.set(event.mint, Number(event.fee_basis_points ?? state.hello.fees.protocol_bps_fallback)
          + Number(event.creator_fee_basis_points ?? state.hello.fees.creator_bps_fallback));
        const ticks = history.get(event.mint) ?? [];
        ticks.push({ slot: event.slot, buy: event.is_buy ? Number(event.quote_amount) / SOL : 0,
          sell: event.is_buy ? 0 : Number(event.quote_amount) / SOL, user: event.user,
          price: Number(event.virtual_quote_reserves) / Number(event.virtual_token_reserves) });
        history.set(event.mint, ticks);
      }
      for (const [mint, ticks] of history) {
        const fresh = ticks.filter(t => t.slot > batch.slot - 150);
        if (fresh.length) history.set(mint, fresh);
        else history.delete(mint);
      }

      let equity = Number(state.cash) / SOL;
      let exposure = 0n;
      const values = new Map<string, number>();
      for (const [mint, p] of state.positions) {
        const c = state.curves.get(mint);
        const gross = c && c.virtual_token_reserves > 0n
          ? p.token_amount * c.virtual_quote_reserves / (c.virtual_token_reserves + p.token_amount) : 0n;
        const available = c && gross > c.real_quote_reserves ? c.real_quote_reserves : gross;
        const bps = feeBps.get(mint) ?? (state.hello.fees.protocol_bps_fallback + state.hello.fees.creator_bps_fallback);
        const value = Math.max(0, Number(available) * (1 - Math.min(10000, bps) / 10000)
          - Number(state.txFeeLamports())) / SOL;
        values.set(mint, value);
        equity += value;
        exposure += p.cost_lamports;
      }
      for (const p of state.pending.values()) {
        if (p.order.side === 'buy') exposure += BigInt(p.order.quote_lamports) + state.txFeeLamports();
      }
      peakEquity = Math.max(peakEquity, equity, Number(state.hello.capital.lamports) / SOL);
      if (equity <= peakEquity * 0.82) halted = true;
      const pending = new Set([...state.pending.values()].map(p => p.order.mint));
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      for (const [mint, p] of state.positions) {
        if (orders.length >= cap || pending.has(mint)) continue;
        const value = values.get(mint) ?? 0;
        const cost = Number(p.cost_lamports) / SOL;
        const e = entries.get(mint) ?? { leg: 'momentum' as Leg, slot: batch.slot, high: value };
        e.high = Math.max(e.high, value);
        entries.set(mint, e);
        const age = batch.slot - e.slot;
        if (halted || value <= cost * 0.93 || value <= e.high * 0.92
          || age >= (e.leg === 'probe' ? 20 : e.leg === 'momentum' ? 180 : 600)) {
          orders.push({ side: 'sell', mint, token_amount: p.token_amount, max_slippage_bps: 1500 });
        }
      }
      if (halted) return orders;
      let free = Number(state.freeCashLamports()) / SOL - orders.length * Number(state.txFeeLamports()) / SOL;
      let room = state.hello.caps.max_open_positions - state.committedPositionCount();
      const tx = Number(state.txFeeLamports()) / SOL;
      const candidates: { mint: string; leg: Leg; amount: number; rank: number }[] = [];
      for (const [mint, ticks] of history) {
        const c = state.curves.get(mint);
        if (!c || c.complete || pending.has(mint)) continue;
        const held = state.positions.has(mint);
        if (bought.has(mint) && !held) continue;
        if (batch.slot - (attempted.get(mint) ?? -Infinity) < 50) continue;
        const reserve = Number(c.real_quote_reserves) / SOL;
        const signal = confirmation(ticks, batch.slot, reserve);
        if (!signal.confirmed) continue;
        let leg: Leg;
        let amount: number;
        if (reserve >= 57 && reserve <= 83 && signal.projection < 750 && signal.accelerating) {
          leg = 'main'; amount = 0.20;
        } else if (reserve >= 20 && reserve < 57 && signal.projection <= 1500) {
          leg = 'scout'; amount = 0.025;
        } else if (reserve >= 8 && reserve <= 83) {
          leg = 'momentum'; amount = 0.08;
        } else continue;
        if (held && !(entries.get(mint)?.leg === 'scout' && leg === 'main')) continue;
        if (orders.some(o => o.mint === mint)) continue;
        candidates.push({ mint, leg, amount, rank: (leg === 'main' ? 1000 : 0) + signal.gross });
      }
      candidates.sort((a, b) => b.rank - a.rank || (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0));
      const buy = (mint: string, leg: Leg, amount: number): boolean => {
        const held = state.positions.has(mint);
        const lamports = BigInt(Math.round(amount * SOL));
        if (orders.length >= cap || (!held && room <= 0) || exposure + lamports + state.txFeeLamports() > 850_000_000n
          || free < amount + tx || Number(state.maxBuyLamports(mint)) / SOL < amount) return false;
        orders.push({ side: 'buy', mint, quote_lamports: lamports, max_slippage_bps: 500 });
        const old = entries.get(mint);
        // An add-on changes absolute liquidation value; do not reuse the scout peak.
        entries.set(mint, { leg, slot: old?.slot ?? batch.slot, high: 0 });
        attempted.set(mint, batch.slot);
        exposure += lamports + state.txFeeLamports(); free -= amount + tx;
        if (!held) room--;
        return true;
      };
      for (const c of candidates) buy(c.mint, c.leg, c.amount);
      if (!candidates.length && probeDue(batch.slot - start, sold.size, offensiveFills, batch.slot - lastProbe)) {
        for (const [mint, ticks] of history) {
          const c = state.curves.get(mint);
          if (!c || c.complete || bought.has(mint) || pending.has(mint)
            || orders.some(o => o.mint === mint) || batch.slot - ticks[ticks.length - 1].slot > 10) continue;
          if (Number(c.real_quote_reserves) / SOL < 5) continue;
          if (buy(mint, 'probe', 0.0101)) { lastProbe = batch.slot; break; }
        }
      }
      return orders;
    },
  };
}
