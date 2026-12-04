/**
 * Glicko-2 (Glickman, 2012), the hidden skill rating behind matchmaking and
 * RR. Ratings are kept on the familiar 1500 scale and converted to the
 * algorithm's internal scale per update. One match is one rating period.
 */

export interface Rating { mmr: number; rd: number; vol: number }
export interface Opponent { mmr: number; rd: number; score: number }

const SCALE = 173.7178;
/** System constant: how much the volatility may move. Glickman suggests 0.3–1.2. */
const TAU = 0.5;
const EPS = 1e-6;
export const START: Rating = { mmr: 1500, rd: 350, vol: 0.06 };
/** RD floor, so a long-time player still moves a little; and ceiling, so idling never resets anyone fully. */
const RD_MIN = 45;
const RD_MAX = 350;

const g = (phi: number): number => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const E = (mu: number, muJ: number, phiJ: number): number => 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));

/** Win probability of `a` against `b`. */
export const expected = (a: Rating, b: Pick<Rating, 'mmr' | 'rd'>): number =>
  E((a.mmr - 1500) / SCALE, (b.mmr - 1500) / SCALE, Math.hypot(a.rd, b.rd) / SCALE);

/** One rating period against `games` (score 1 win, 0.5 draw, 0 loss). */
export const update = (r: Rating, games: Opponent[]): Rating => {
  const mu = (r.mmr - 1500) / SCALE;
  const phi = r.rd / SCALE;
  if (!games.length) {
    const phiStar = Math.sqrt(phi * phi + r.vol * r.vol);
    return { mmr: r.mmr, rd: Math.min(RD_MAX, phiStar * SCALE), vol: r.vol };
  }
  let vInv = 0;
  let deltaSum = 0;
  for (const o of games) {
    const muJ = (o.mmr - 1500) / SCALE;
    const phiJ = o.rd / SCALE;
    const e = E(mu, muJ, phiJ);
    vInv += g(phiJ) ** 2 * e * (1 - e);
    deltaSum += g(phiJ) * (o.score - e);
  }
  const v = 1 / vInv;
  const delta = v * deltaSum;

  // New volatility by the Illinois method (step 5 of the paper).
  const a = Math.log(r.vol * r.vol);
  const f = (x: number): number => {
    const ex = Math.exp(x);
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * (phi * phi + v + ex) ** 2) - (x - a) / (TAU * TAU);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else {
    let k = 1;
    while (f(a - k * TAU) < 0) k += 1;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  for (let n = 0; Math.abs(B - A) > EPS && n < 100; n++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else fA /= 2;
    B = C;
    fB = fC;
  }
  const vol = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + vol * vol);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * deltaSum;
  return {
    mmr: muNew * SCALE + 1500,
    rd: Math.max(RD_MIN, Math.min(RD_MAX, phiNew * SCALE)),
    vol,
  };
};

/**
 * A team game as one Glicko game: each player against the enemy side's average
 * rating, with the side's spread folded into the opponent RD. Bots count with a
 * fixed, confident rating.
 */
export const teamOpponent = (enemies: Pick<Rating, 'mmr' | 'rd'>[], score: number): Opponent => {
  const n = Math.max(1, enemies.length);
  const mmr = enemies.reduce((s, e) => s + e.mmr, 0) / n;
  const rd = Math.sqrt(enemies.reduce((s, e) => s + e.rd * e.rd, 0) / n);
  return { mmr, rd, score };
};

/** The rating a bot stands in with: a solid mid-ladder player the system is sure of. */
export const BOT_RATING: Pick<Rating, 'mmr' | 'rd'> = { mmr: 1500, rd: 60 };
