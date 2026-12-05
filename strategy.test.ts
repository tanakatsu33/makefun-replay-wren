import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BotState, type Hello, type Batch } from './vendor/agentfun-bot.ts';
import { ReplayStrategy, confirmation, liquidation, probeDue } from './strategy.ts';

const mint = '11111111111111111111111111111111';
const hello: Hello = {
  type: 'hello', protocol: 'agent-fun/replay/v2', seed: '1',
  universe: { program: '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', quote: 'SOL', mayhem: 'excluded', exclude_cashback: true, sample: { hash: 'sha256', modulus: 1, residue: 0 } },
  capital: { lamports: '10000000000' }, caps: { max_open_positions: 5, max_order_bps_of_real_reserve: 100, max_orders_per_batch: 16, shorts: false, leverage: false },
  latency_slots: 2, fees: { protocol_bps_fallback: 95, creator_bps_fallback: 30, base_fee_lamports: '5000', priority_fee_lamports: '100000', failed_tx_bps: 200 },
};
function ticks(dominant = false) {
  return Array.from({ length: 36 }, (_, i) => ({ slot: Math.floor(i / 12) * 50 + i % 12,
    buy: true, amount: [0.10, 0.12, 0.20][Math.floor(i / 12)], wallet: dominant ? 'one' : `w${i % 12}`, price: 1 + Math.floor(i / 12) }));
}
function fixture(dominant = false) {
  const state = new BotState(hello);
  const strategy = new ReplayStrategy();
  strategy.history.set(mint, ticks(dominant));
  state.curves.set(mint, { mint, created_slot: 0, virtual_token_reserves: 1_000_000_000_000n,
    virtual_quote_reserves: 90_000_000_000n, real_token_reserves: 500_000_000_000n,
    real_quote_reserves: 60_000_000_000n, reserves_slot: 149, trades: 36, complete: false });
  const batch: Batch = { type: 'batch', seq: 0, slot: 149, events: [], marks: [], fills: [], account: state.account };
  state.applyBatch(batch);
  return { state, strategy, batch };
}

test('three-window confirmation enters offensive graduation main', () => {
  const { strategy, state, batch } = fixture();
  assert.equal(confirmation(ticks(), 149).ok, true);
  assert.deepEqual(strategy.onBatch(state, batch), [{ side: 'buy', mint, quote_lamports: 200_000_000n, max_slippage_bps: 500 }]);
});
test('dominant wallet and stale windows are rejected', () => {
  const { strategy, state, batch } = fixture(true);
  assert.deepEqual(strategy.onBatch(state, batch), []);
  assert.equal(confirmation(ticks(), 300).ok, false);
});
test('repeatability across independent strategy instances', () => {
  const a = fixture(), b = fixture();
  assert.deepEqual(a.strategy.onBatch(a.state, a.batch), b.strategy.onBatch(b.state, b.batch));
});
test('held and pending cost reserve the exposure ceiling', () => {
  const { strategy, state, batch } = fixture();
  state.positions.set('other', { token_amount: 1n, cost_lamports: 650_000_000n });
  assert.equal(strategy.onBatch(state, batch).filter(o => o.side === 'buy').length, 0);
  state.positions.clear();
  state.recordOrders([{ side: 'buy', client_id: 'pending', mint: 'other', quote_lamports: '650000000', max_slippage_bps: 500 }]);
  assert.equal(strategy.onBatch(state, batch).filter(o => o.side === 'buy').length, 0);
});
test('qualifying completed mints are not churned back into', () => {
  const { strategy, state, batch } = fixture();
  strategy.roundTripped.add(mint);
  assert.deepEqual(strategy.onBatch(state, batch), []);
});
test('inactive histories are pruned without permitting stale entries', () => {
  const { strategy, state, batch } = fixture();
  batch.slot = 400;
  assert.deepEqual(strategy.onBatch(state, batch), []);
  assert.equal(strategy.history.size, 0);
});
test('graduation scouts retain their smaller entry size', () => {
  const { strategy, state, batch } = fixture();
  state.curves.get(mint)!.real_quote_reserves = 40_000_000_000n;
  const orders = strategy.onBatch(state, batch);
  assert.equal(orders[0]?.side, 'buy');
  assert.equal((orders[0] as { quote_lamports: bigint }).quote_lamports, 25_000_000n);
});
test('liquidation includes curve impact and fees', () => {
  const { state } = fixture();
  assert.ok(liquidation(state, mint, 1_000_000_000n) < 90_000_000n);
});
test('probes cannot lead or bypass pacing', () => {
  assert.equal(probeDue(false, 0, 0, 54000, 9000), false);
  assert.equal(probeDue(true, 1, 0, 54000, 9000), false);
  assert.equal(probeDue(true, 0, 17, 54000, 9000), false);
  assert.equal(probeDue(true, 0, 16, 54000, 4499), false);
  assert.equal(probeDue(true, 0, 16, 54000, 4500), true);
});
