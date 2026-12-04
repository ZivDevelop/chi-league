/** Tiny assertion helpers for the server checks. */
let failed = 0;
let passed = 0;

export const ok = (cond: unknown, label: string): void => {
  if (cond) { passed += 1; return; }
  failed += 1;
  console.error(`  FAIL ${label}`);
};

export const near = (a: number, b: number, eps: number, label: string): void => ok(Math.abs(a - b) <= eps, `${label} (got ${a}, want ${b} ±${eps})`);

export const rejects = async (p: Promise<unknown>, match: RegExp, label: string): Promise<void> => {
  try { await p; ok(false, `${label}: did not throw`); } catch (e) { ok(match.test(String((e as Error).message)), `${label}: ${(e as Error).message}`); }
};

export const done = (name: string): void => {
  console.log(`${name}: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
};
