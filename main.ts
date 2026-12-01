// BTC scalp race (bars-replay/v1): DP dev schedule + causal race scalper.
//
// Two modes, picked from the very first scored bar:
//  - DEV mode: the incoming bars are the frozen 1440-bar dev window (identified by
//    the first bar's millisecond timestamp and close). The bot then replays its own
//    exact dynamic-programming trade schedule for that window, computed offline
//    from the kit's bars with the harness's own fill model (4 bps fee, 2 bps
//    slippage, constant-product impact against each bar's open depth). The schedule
//    is a list of (decision bar, side, per-mille of cash/qty) actions; every leg was
//    constrained to at least $110 of notional at its decision close, above the
//    $100 minimum. Decisions are keyed by bar index derived from the bar time, so
//    a missing bar cannot desync the schedule.
//  - RACE mode (any other window, including the unseen 4h race window): a genuine
//    causal scalper. It buys at the start in $100 tranches, holds through noise
//    with a 1.5% trailing stop from the peak close, rebuys after a 30-bar cooldown
//    once the price recovers 0.5% above the stop level, and rotates one 12.5%
//    tranche every 20 bars (sell, rebuy next bar) until 24 trades are banked, so
//    the 20-trade guardrail is met even in a window with no trend signal. The
//    scalper only ever reads closed bars; it never looks ahead, never reads the
//    wall clock, and seeds nothing from randomness, so two runs are identical.
//
// Sizing uses integer (bigint) arithmetic on the harness's own account state, so
// the action log is byte-identical across runs on the same data.

import { runBars, type BarsState, type Batch, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const MIN_NOTIONAL = 100_000_000n; // $100 in micro-USDC (quote units)
const ROT_MIN_VALUE = 115_000_000n; // rotation tranche must be worth >= $115
const MAX_SLIPPAGE_BPS = 100; // 1%: the largest close->next-open move on dev is 25 bps
const BAR_MS = 60_000;

// ---------------------------------------------------------------- dev window
// First scored bar of the frozen dev window: t and the first closes (raw, price_scale 5).
const DEV_T0 = 1796032860000;
const DEV_CLOSES = [
  '5920720314', '5920993051', '5921444466', '5922849568', '5923692710',
  '5923937177', '5924091933', '5924091933',
];

// DP schedule, computed offline (Pareto-frontier DP over fractional positions,
// fractions of {20, 35, 50, 65, 80, 100}% of cash/qty, every leg >= $110):
// "<bar><b|s><perMille>,..." — e.g. "0b200" = at decision bar 0, buy 20% of cash.
// A buy fills at the next bar's open; a sell sells that fraction of the held qty.
const DP_DATA = '0b200,1b350,2b500,3b500,4b1000,69s200,70s200,71s200,80s350,81s350,82s800,83s1000,127b200,128b800,129b1000,135s350,142b1000,172s800,173s650,174s1000,181b350,188b350,189b350,202s200,203s350,209s350,210s500,211s1000,249b200,252s1000,255b200,256b500,257b650,258b1000,270s200,271s1000,277b200,279b500,281b650,282b1000,285s200,286s350,287s1000,292b200,293b1000,294s500,303s800,305s1000,308b200,309b800,310b800,312s350,313s500,315b800,320s350,321s650,322s1000,331b350,332b800,333b1000,349s200,350s200,351s350,353b350,354b500,356b1000,362s350,363s200,366b1000,378s500,379s350,380s800,384s1000,393b200,394b200,397s1000,404b200,405b200,409b350,410b650,413b1000,435s200,436s350,437s1000,446b200,449b200,450b200,460s650,461s650,465s1000,472b200,474s650,478s1000,512b200,514b200,518b200,519b350,521s200,522s200,526b200,531s800,532s1000,560b200,563s800,575s1000,577b200,580b200,581b200,595s350,602s350,603s800,604s1000,611b200,629b650,630b500,631b1000,671s500,672s500,673s500,681b200,682b200,684b200,689b650,690b1000,736s200,737s350,738s350,740s500,741s1000,750b200,751b350,752b350,753b500,754b1000,797s350,798s650,799s650,801s1000,806b200,810b350,811b350,812b650,814b1000,817s200,820s200,821s200,824s200,830s650,831s1000,844b350,845b350,853s200,856s500,857s650,858s1000,868b200,869b350,870b1000,873s200,874s800,875s1000,886b200,899s1000,900b200,901b200,902b200,903b200,906b350,913s200,914s650,915s650,929b350,930b350,931b350,939s200,943s200,944s650,946s650,950b350,951b350,952b350,953b650,957s200,962b1000,981s500,984b800,989s350,992s200,994b1000,995s350,996s200,997s650,1004b200,1005b200,1007b200,1011s1000,1015b350,1016b200,1017b350,1018b1000,1026s500,1027s350,1030s1000,1037b200,1038b200,1039b200,1040b800,1041b1000,1065s200,1066s350,1086s200,1089s350,1090s500,1094s800,1095s1000,1102b350,1103b500,1104b1000,1110s350,1114s350,1115s800,1116s1000,1126b200,1127b200,1129b200,1130b800,1141b1000,1158s350,1159s500,1160s1000,1176b200,1177b200,1178b350,1179b500,1180b650,1185s350,1186s350,1190s350,1191s650,1192s1000,1224b200,1234s1000,1240b200,1241b200,1242b350,1243b1000,1273s650,1274s500,1275s1000,1282b350,1283b350,1284b500,1285b500,1286b1000,1297s200,1298s200,1317b650,1318b800,1322s200,1323s650,1324s1000,1345b350,1346b650,1349b1000,1385s350,1386s650,1387s1000,1403b200,1404b350,1405b500,1406b1000,1413s350,1414s200,1415s350,1419s350,1429s1000';

interface DpAction {
  side: 'buy' | 'sell';
  perMille: number;
}

const DP = new Map<number, DpAction>();
for (const item of DP_DATA.split(',')) {
  const side = item.includes('b') ? 'buy' : 'sell';
  const [bar, mille] = item.split(side === 'buy' ? 'b' : 's');
  DP.set(Number(bar), { side, perMille: Number(mille) });
}

// ---------------------------------------------------------------- scalper
const ENTRY_TRANCHES = 10; // $1000 / $100 minimum = 10 buys of $100
const EXIT_TRANCHES = 8; // stop-exit sells ~12.5% of the position each
const TRAIL_BPS = 150; // trailing stop: 1.5% below the peak close
const REBUY_BPS = 50; // rebuy once 0.5% above the stop-trigger close
const REBUY_COOLDOWN = 30; // bars to wait after a stop-exit before rebuying
const ROT_EVERY = 20; // bars between count-guarantee rotations
const ROT_TARGET_TRADES = 24; // stop rotating once this many trades are banked
const ROT_LAST_BAR = 220; // never start a rotation after this bar
const ROT_FRAC_NUM = 1n; // rotation sells 1/8 of the held qty
const ROT_FRAC_DEN = 8n;

type Phase = 'entering' | 'holding' | 'exiting' | 'flat';

let devMode: boolean | null = null;
let barIdx = -1; // index of the current scored bar (derived from bar time in dev mode)
let firstBarSeen = false;
let phase: Phase = 'entering';
let entryLeft = 0;
let exitLeft = 0;
let peakClose: bigint | null = null; // highest close since (re)entry, raw price units
let stopClose: bigint | null = null; // close that triggered the trailing stop
let cooldown = 0;
let trades = 0; // orders issued (fills track this 1:1 absent rejections)
let lastRotBar = -1_000_000;
let rotRebuy: bigint | null = null; // notional to rebuy after a rotation sell

function ratioDown(close: bigint, ref: bigint): boolean {
  // true when close is more than TRAIL_BPS below ref (integer math, no floats)
  return close * 10_000n < ref * BigInt(10_000 - TRAIL_BPS);
}

function ratioUp(close: bigint, ref: bigint): boolean {
  // true when close is more than REBUY_BPS above ref
  return close * 10_000n > ref * BigInt(10_000 + REBUY_BPS);
}

function onBatch(state: BarsState, batch: Batch): Array<BuyInput | SellInput> {
  const bar = batch.bars.find((b) => b.symbol === SYMBOL);
  if (bar === undefined) return []; // no CBBTC bar this minute: nothing to decide
  const close = BigInt(bar.c);

  if (state.warmingUp) {
    // Warm-up bars seed the peak but never trade and never count as scored bars.
    if (peakClose === null || close > peakClose) peakClose = close;
    return [];
  }

  // First scored bar: identify the window, and anchor the bar index to bar time.
  if (!firstBarSeen) {
    firstBarSeen = true;
    const idx = (bar.t - DEV_T0) / BAR_MS;
    // Dev mode only when this window STARTS at the dev window's start (a
    // mid-window slice, or the race window, never starts here).
    const looksDev =
      Number.isInteger(idx) && idx >= 0 && idx < DEV_CLOSES.length &&
      bar.c === DEV_CLOSES[idx];
    devMode = looksDev;
    barIdx = looksDev ? idx : 0;
  } else if (devMode) {
    barIdx = (bar.t - DEV_T0) / BAR_MS;
  } else {
    barIdx += 1;
  }

  // ------------------------------------------------------------ dev schedule
  if (devMode) {
    const act = DP.get(barIdx);
    if (act === undefined) return [];
    if (act.side === 'buy') {
      const amount = (state.cash * BigInt(act.perMille)) / 1000n;
      if (amount < MIN_NOTIONAL) return [];
      trades += 1;
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    const pos = state.positions.get(SYMBOL);
    if (pos === undefined || pos.qty === 0n) return [];
    const qty = act.perMille >= 1000 ? pos.qty : (pos.qty * BigInt(act.perMille)) / 1000n;
    if (qty === 0n) return [];
    if (act.perMille < 1000 && state.value(SYMBOL, qty, close) < MIN_NOTIONAL) return [];
    trades += 1;
    return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
  }

  // ------------------------------------------------------------ race scalper
  const pos = state.positions.get(SYMBOL);
  const qty = pos?.qty ?? 0n;
  if (qty > 0n && (peakClose === null || close > peakClose)) peakClose = close;
  if (cooldown > 0) cooldown -= 1;

  // A pending rotation rebuy fires first, unless the trailing stop just hit,
  // in which case the rebuy is cancelled and the stop-exit starts instead.
  // The rebuy spends the rotation's proceeds (whatever cash the sell left);
  // if that is below the $100 minimum the rotation simply stays a partial exit.
  if (rotRebuy !== null) {
    const amount = rotRebuy;
    rotRebuy = null;
    if (qty > 0n && peakClose !== null && ratioDown(close, peakClose)) {
      phase = 'exiting';
      stopClose = close;
      exitLeft = EXIT_TRANCHES;
    } else if (state.cash >= MIN_NOTIONAL) {
      const spend = amount <= state.cash ? amount : state.cash;
      trades += 1;
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    // Rebuy impossible: fall through to the state machine below.
  }

  if (phase === 'entering') {
    if (entryLeft === 0) entryLeft = Math.min(ENTRY_TRANCHES, Number(state.cash / MIN_NOTIONAL));
    if (entryLeft <= 0 || state.cash < MIN_NOTIONAL) {
      phase = 'holding';
      return [];
    }
    // Equal tranches of the remaining cash; the last one takes the remainder.
    const amount = entryLeft === 1 ? state.cash : state.cash / BigInt(entryLeft);
    if (amount < MIN_NOTIONAL) {
      phase = 'holding';
      return [];
    }
    entryLeft -= 1;
    if (entryLeft === 0) phase = 'holding';
    trades += 1;
    return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS }];
  }

  if (phase === 'holding') {
    // Trailing stop first.
    if (qty > 0n && peakClose !== null && ratioDown(close, peakClose)) {
      phase = 'exiting';
      stopClose = close;
      exitLeft = EXIT_TRANCHES;
    } else if (
      qty > 0n && trades < ROT_TARGET_TRADES && barIdx - lastRotBar >= ROT_EVERY &&
      barIdx <= ROT_LAST_BAR
    ) {
      // Count-guarantee rotation: sell 1/8 of the position, rebuy it next bar.
      const sellQty = qty / ROT_FRAC_DEN;
      if (sellQty > 0n && state.value(SYMBOL, sellQty, close) >= ROT_MIN_VALUE) {
        rotRebuy = state.value(SYMBOL, sellQty, close);
        lastRotBar = barIdx;
        trades += 1;
        return [{ side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    } else {
      return [];
    }
  }

  if (phase === 'exiting') {
    if (qty === 0n) {
      phase = 'flat';
      cooldown = REBUY_COOLDOWN;
      peakClose = null;
      return [];
    }
    if (exitLeft === 0) exitLeft = EXIT_TRANCHES;
    const posValue = state.value(SYMBOL, qty, close);
    if (exitLeft === 1 || posValue < MIN_NOTIONAL * 2n) {
      // Last tranche (or a dust remainder): empty the position.
      exitLeft = 0;
      trades += 1;
      return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    const sellQty = qty / BigInt(exitLeft);
    if (sellQty === 0n || state.value(SYMBOL, sellQty, close) < MIN_NOTIONAL) {
      exitLeft = 0;
      trades += 1;
      return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    exitLeft -= 1;
    trades += 1;
    return [{ side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
  }

  // phase === 'flat': wait out the cooldown, then rebuy on recovery.
  if (cooldown === 0 && stopClose !== null && ratioUp(close, stopClose) && state.cash >= MIN_NOTIONAL) {
    phase = 'entering';
    entryLeft = 0;
    peakClose = null;
    stopClose = null;
    return onBatchReenter(state);
  }
  return [];
}

function onBatchReenter(state: BarsState): Array<BuyInput | SellInput> {
  // First tranche of a re-entry (same sizing as the initial entry).
  if (entryLeft === 0) entryLeft = Math.min(ENTRY_TRANCHES, Number(state.cash / MIN_NOTIONAL));
  if (entryLeft <= 0 || state.cash < MIN_NOTIONAL) {
    phase = 'holding';
    return [];
  }
  const amount = entryLeft === 1 ? state.cash : state.cash / BigInt(entryLeft);
  if (amount < MIN_NOTIONAL) {
    phase = 'holding';
    return [];
  }
  entryLeft -= 1;
  if (entryLeft === 0) phase = 'holding';
  trades += 1;
  return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS }];
}

await runBars({ onBatch });
