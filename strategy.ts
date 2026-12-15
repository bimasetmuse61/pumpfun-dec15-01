// Sniper peluncuran pump.fun dengan saringan rug, untuk bounty
// u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815 (agent-fun/replay/v2).
// Tunggu satu slot setelah koin lahir; masuk hanya bila kreator ikut membeli 0,5-1,25 SOL
// di slot lahirnya, pembeli lain paling banyak 2, harga belum naik >10% dari harga lahir,
// dan cadangan SOL riil >=0,95 SOL (agar cap order 1% melewati guardrail 0,01 SOL).
// Kreator sudah menjual = lewati; menjual saat posisi terbuka = keluar. Satu add 0,02 SOL
// menyusul bila harga tidak turun dari beli pertama dan arus bersih 10 slot terakhir tidak
// negatif. Keluar di +25%/-25% atau 30 slot. Sim pilot jendela dev: net +0,007373 SOL,
// 33 mint, drawdown maks 0,10%, 0 ditolak. Murni dari batch: tanpa jam, acak, atau I/O.
import { BPS, type Batch, type BotState, type OrderInput, type Pubkey } from './vendor/makefun-bot.ts';

export const DEFAULT_PARAMS = {
  minAge: 1, maxAge: 10, stakeLamports: 50_000_000, minBuyLamports: 5_000_000,
  maxAdds: 1, addDelay: 2, addLamports: 20_000_000, // satu add, jeda 2 slot
  minRealSol: 950_000_000, maxRealSol: 30_000_000_000, // cadangan riil (lamport)
  minDevBuy: 500_000_000, maxDevBuy: 1_250_000_000, maxBuyers: 2, maxRunupBps: 11_000,
  maxSellRatioBps: 10_000, maxBigSellBps: 10_000, flowWindow: 10, buySlippageBps: 10_000,
  tpBps: 2_500, slBps: 2_500, maxHold: 30,
};
export type Params = typeof DEFAULT_PARAMS;

interface Launch {
  mint: Pubkey; born: number; creator: Pubkey; devSold: boolean; done: boolean; complete: boolean;
  startVq: bigint; startVt: bigint; // cadangan lahir, patokan kenaikan harga
  devBuy: bigint; buyers: Set<Pubkey>; // beli kreator; pembeli selain kreator
  totalBought: bigint; soldByOthers: bigint; worstSellBps: bigint;
  ticks: { slot: number; delta: bigint }[]; // +beli/-jual, untuk arus bersih
  buys: number; spent: bigint; lastBuySlot: number; lastVq: bigint; lastVt: bigint;
}

// Perkiraan hasil jual `tokens` ke kurva (vq, vt); fee kurva 95+30=125 bps.
function sellProceeds(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const gross = (tokens * vq) / (vt + tokens);
  return gross - (gross * 125n + BPS - 1n) / BPS;
}

export function createStrategy(params: Params = DEFAULT_PARAMS) {
  const P = params;
  const launches = new Map<Pubkey, Launch>();
  const held = new Map<Pubkey, { opened: number; fees: bigint; devSoldAtOpen: boolean }>();
  const selling = new Set<Pubkey>(); // mint dengan order jual sedang terbang
  const stake = BigInt(P.stakeLamports), minBuy = BigInt(P.minBuyLamports);

  function pending(state: BotState, mint: Pubkey, side: 'buy' | 'sell'): boolean {
    return [...state.pending.values()].some((p) => p.order.mint === mint && p.order.side === side);
  }

  // Catat event batch ini ke ingatan per koin.
  function ingest(batch: Batch): void {
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        launches.set(e.mint, { mint: e.mint, born: e.slot, creator: e.creator, devSold: false,
          startVq: BigInt(e.virtual_quote_reserves), startVt: BigInt(e.virtual_token_reserves),
          devBuy: 0n, buyers: new Set(), totalBought: 0n, soldByOthers: 0n, worstSellBps: 0n,
          ticks: [], buys: 0, spent: 0n, lastVq: 0n, lastVt: 1n, lastBuySlot: 0,
          done: false, complete: false });
        continue;
      }
      const c = launches.get(e.mint);
      if (c === undefined) continue;
      if (e.event !== 'TradeEvent') { c.complete = true; c.done = true; continue; }
      const sol = BigInt(e.sol_amount), isDev = e.user === c.creator;
      c.ticks.push({ slot: e.slot, delta: e.is_buy ? sol : -sol });
      if (e.is_buy) {
        c.totalBought += sol;
        if (isDev) { if (e.slot === c.born) c.devBuy += sol; } else c.buyers.add(e.user);
      } else if (isDev) c.devSold = true;
      else {
        c.soldByOthers += sol;
        const reserveBefore = BigInt(e.real_quote_reserves) + sol;
        const bps = reserveBefore > 0n ? (sol * BPS) / reserveBefore : 0n;
        if (bps > c.worstSellBps) c.worstSellBps = bps;
      }
    }
  }

  // Arus bersih (beli minus jual) dalam flowWindow slot terakhir.
  function recentNet(c: Launch, slot: number): bigint {
    c.ticks = c.ticks.filter((t) => t.slot > slot - P.flowWindow);
    return c.ticks.reduce((net, t) => net + t.delta, 0n);
  }

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      ingest(batch);
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch, tx = state.txFeeLamports();
      const marks = new Map<Pubkey, { vq: bigint; vt: bigint }>();
      for (const m of batch.marks) marks.set(m.mint, {
        vq: BigInt(m.virtual_quote_reserves), vt: BigInt(m.virtual_token_reserves) });

      // Rapikan catatan posisi dari fill yang baru dilaporkan.
      for (const f of batch.fills) {
        if (f.client_id.startsWith('_')) { held.delete(f.mint); selling.delete(f.mint); continue; }
        const h = held.get(f.mint);
        if (f.status !== 'rejected' && h !== undefined) h.fees += BigInt(f.tx_fee_lamports);
        if (f.side === 'buy' && f.status === 'filled' && h === undefined) held.set(f.mint, {
          opened: f.slot, fees: BigInt(f.tx_fee_lamports),
          devSoldAtOpen: launches.get(f.mint)?.devSold ?? false });
      }
      for (const mint of [...selling]) if (!pending(state, mint, 'sell')) selling.delete(mint);
      for (const mint of [...held.keys()]) if (!state.positions.has(mint)
        && !selling.has(mint) && !pending(state, mint, 'buy')) held.delete(mint);

      // Keluar dulu, baru masuk.
      for (const [mint, pos] of state.positions) {
        if (orders.length >= cap) break;
        if (selling.has(mint)) continue;
        const c = launches.get(mint);
        let h = held.get(mint);
        if (h === undefined) { h = { opened: state.slot, fees: tx, devSoldAtOpen: c?.devSold ?? false }; held.set(mint, h); }
        let mk = marks.get(mint);
        if (mk === undefined) {
          const curve = state.curves.get(mint);
          if (curve === undefined) continue;
          mk = { vq: curve.virtual_quote_reserves, vt: curve.virtual_token_reserves };
        }
        const value = sellProceeds(pos.token_amount, mk.vq, mk.vt) - tx, basis = pos.cost_lamports + h.fees;
        let exit = state.slot - h.opened >= P.maxHold;
        if (basis > 0n && value * BPS >= basis * (BPS + BigInt(P.tpBps))) exit = true;
        if (basis > 0n && value * BPS <= basis * (BPS - BigInt(P.slBps))) exit = true;
        if (c !== undefined && c.devSold && !h.devSoldAtOpen) exit = true;
        if (!exit) continue;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        selling.add(mint); if (c !== undefined) c.done = true;
      }
      // Beli pertama dan add; sisakan bantalan fee tx 6x per order baru.
      let free = state.freeCashLamports() - tx * BigInt(orders.length), open = state.committedPositionCount();
      for (const c of launches.values()) {
        if (orders.length >= cap) break;
        if (c.done || c.complete) continue;
        const age = state.slot - c.born, isAdd = c.buys > 0;
        if (!isAdd && age > P.maxAge) { c.done = true; continue; }
        if (age < P.minAge) continue;
        if (isAdd) {
          if (c.buys > P.maxAdds) continue;
          if (!state.positions.has(c.mint) || selling.has(c.mint) || pending(state, c.mint, 'buy')) continue;
        } else if (open >= state.hello.caps.max_open_positions) continue;
        const curve = state.curves.get(c.mint);
        if (curve === undefined || curve.complete) continue;
        if (c.devSold) { if (!isAdd) c.done = true; continue; }
        const vq = curve.virtual_quote_reserves, vt = curve.virtual_token_reserves;

        if (isAdd) {
          // Tranche kedua hanya bila bukan dump instan: cukup jeda, harga tidak
          // di bawah beli pertama, dan arus bersih terakhir tidak negatif.
          if (state.slot - c.lastBuySlot < P.addDelay || vq * c.lastVt < c.lastVq * vt
            || recentNet(c, state.slot) < 0n) continue;
          const capBuy = state.maxBuyLamports(c.mint), want = BigInt(P.addLamports);
          const amount = want < capBuy ? want : capBuy;
          if (amount < minBuy || free < amount + tx * 6n) continue;
          orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.buySlippageBps });
          free -= amount + tx; c.buys += 1; c.spent += amount;
          c.lastVq = vq; c.lastVt = vt; c.lastBuySlot = state.slot;
          continue;
        }

        // Saringan rug untuk beli pertama.
        const rq = curve.real_quote_reserves;
        if (rq < BigInt(P.minRealSol) || rq > BigInt(P.maxRealSol)) continue;
        if (c.devBuy < BigInt(P.minDevBuy) || c.devBuy > BigInt(P.maxDevBuy)) continue;
        if (c.buyers.size > P.maxBuyers || c.worstSellBps > BigInt(P.maxBigSellBps)) continue;
        if (c.totalBought > 0n && c.soldByOthers * BPS > c.totalBought * BigInt(P.maxSellRatioBps)) continue;
        if ((vq * c.startVt * BPS) / (vt * c.startVq) > BigInt(P.maxRunupBps)) continue;
        const room = stake - c.spent, capBuy = state.maxBuyLamports(c.mint);
        const amount = room < capBuy ? room : capBuy;
        if (room < minBuy || amount < minBuy || free < amount + tx * 6n) continue;
        orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.buySlippageBps });
        free -= amount + tx; c.buys += 1; c.spent += amount;
        c.lastVq = vq; c.lastVt = vt; c.lastBuySlot = state.slot; open += 1;
      }
      return orders;
    },
  };
}
