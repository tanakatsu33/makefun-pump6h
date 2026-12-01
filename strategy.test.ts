import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BotState, type Hello, type Batch, type TradeEventRecord } from './vendor/agentfun-bot.ts';
import { confirmation, createStrategy, probeDue } from './strategy.ts';

const mint = '11111111111111111111111111111111';
const ticks = () => Array.from({ length: 30 }, (_, i) => ({
  slot: 1 + Math.floor(i / 10) * 50 + i % 10,
  buy: [0.12, 0.15, 0.20][Math.floor(i / 10)], sell: 0,
  user: `wallet${i % 15}`, price: 1 + Math.floor(i / 10),
}));
const hello = {
  type: 'hello', protocol: 'agent-fun/replay/v2', seed: '1', capital: { lamports: '10000000000' },
  caps: { max_open_positions: 16, max_order_bps_of_real_reserve: 100, max_orders_per_batch: 16, shorts: false, leverage: false },
  latency_slots: 2, fees: { base_fee_lamports: '5000', priority_fee_lamports: '5000', failed_tx_bps: 0,
    protocol_bps_fallback: 95, creator_bps_fallback: 5 },
} as Hello;
function replay(reserve = 60, heldCost = 0, pendingCost = 0) {
  const state = new BotState(hello);
  const bot = createStrategy();
  const other = 'So11111111111111111111111111111111111111112';
  if (heldCost) state.account.positions.push({ mint: other, token_amount: '1', cost_lamports: String(heldCost) });
  if (pendingCost) state.recordOrders(state.toOrders([
    { side: 'buy', mint: other, quote_lamports: BigInt(pendingCost), max_slippage_bps: 500 },
  ]));
  const output = [];
  for (const [seq, t] of ticks().entries()) {
    const event = { event: 'TradeEvent', mint, slot: t.slot, user: t.user, is_buy: true,
      quote_amount: String(Math.round(t.buy * 1e9)), virtual_quote_reserves: String(t.price * 30e9),
      virtual_token_reserves: '1000000000', real_quote_reserves: String(reserve * 1e9), real_token_reserves: '1000000000',
    } as TradeEventRecord;
    const batch: Batch = { type: 'batch', seq, slot: t.slot, events: [event], marks: [], fills: [], account: state.account };
    state.applyBatch(batch);
    const orders = state.toOrders(bot.onBatch(state, batch));
    state.recordOrders(orders);
    output.push(orders);
  }
  return output;
}
test('three windows confirm an accelerating graduation main entry', () => {
  const signal = confirmation(ticks(), 149, 60);
  assert.equal(signal.confirmed, true);
  assert.equal(signal.accelerating, true);
  assert.ok(signal.projection < 750);
  assert.ok(replay().flat().some(o => o.side === 'buy' && o.quote_lamports === '200000000'));
});
test('a dominating buying wallet is rejected', () => {
  assert.equal(confirmation(ticks().map(t => ({ ...t, user: 'whale' })), 149, 60).confirmed, false);
});
test('repeatability: independent runs produce identical orders', () => {
  assert.deepEqual(replay(), replay());
});
test('stale windows cannot confirm', () => {
  assert.equal(confirmation(ticks(), 400, 60).confirmed, false);
});
test('weak flow, too few buyers, and over 20% wallet share are rejected', () => {
  assert.equal(confirmation(ticks().map(t => ({ ...t, buy: t.buy / 2 })), 149, 60).confirmed, false);
  assert.equal(confirmation(ticks().map((t, i) => ({ ...t, user: `wallet${i % 11}` })), 149, 60).confirmed, false);
  const concentrated = ticks().map((t, i) => ({ ...t, user: i % 10 < 3 ? 'whale' : t.user }));
  assert.equal(confirmation(concentrated, 149, 60).confirmed, false);
});
test('scout sizing remains 0.025 SOL and main sizing remains 0.20 SOL', () => {
  assert.ok(replay(45).flat().some(o => o.side === 'buy' && o.quote_lamports === '25000000'));
  assert.ok(replay(60).flat().some(o => o.side === 'buy' && o.quote_lamports === '200000000'));
});
test('held and pending exposure leave no room at the 0.85 SOL boundary including tx fee', () => {
  for (const orders of [replay(60, 650_000_000), replay(60, 0, 650_000_000)]) {
    assert.equal(orders.flat().filter(o => o.side === 'buy').length, 0);
  }
  assert.ok(replay(60, 649_980_000).flat().some(o => o.side === 'buy'));
});
test('probes require a large pacing deficit, offensive fills, and a long cooldown', () => {
  assert.equal(probeDue(17_999, 0, 1, Infinity), false);
  assert.equal(probeDue(18_000, 0, 1, 4500), true);
  assert.equal(probeDue(18_000, 1, 1, 4500), false);
  assert.equal(probeDue(18_000, 0, 0, Infinity), false);
  assert.equal(probeDue(18_000, 0, 1, 4499), false);
  assert.equal(probeDue(100_000, 17, 1, Infinity), false);
});
test('7% hard stop uses executable proceeds after impact and exit fees', () => {
  const state = new BotState(hello);
  const batch: Batch = { type: 'batch', seq: 0, slot: 1, events: [], fills: [],
    marks: [{ mint, slot: 1, virtual_token_reserves: '1000000000', virtual_quote_reserves: '94000000000',
      real_quote_reserves: '60000000000', real_token_reserves: '1000000000' }],
    account: { cash_lamports: '9900000000', positions: [{ mint, token_amount: '1000000', cost_lamports: '100000000' }] },
  };
  state.applyBatch(batch);
  // Spot value is 0.094 SOL, but liquidation after 1% fee and impact is below 0.093 SOL.
  const orders = createStrategy().onBatch(state, batch);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].side, 'sell');
});
