// Pure payment rules, no database. Tested in payment-rules.test.ts.
import { onThisMachine } from "./local-only";

type Env = Record<string, string | undefined>;

/**
 * The mock payment provider approves orders with no money, so it takes all of this to be on: PAYMENT_MOCK=1, a
 * database on this machine, and in a production build an APP_URL that is this machine too. A real host has a database
 * elsewhere and its own APP_URL (emails use it), so the flag alone can't open free checkout there.
 */
export function mockPaymentsOn(env: Env = process.env): boolean {
  if (env.PAYMENT_MOCK !== "1" || !onThisMachine(env.DATABASE_URL)) return false;
  return env.NODE_ENV !== "production" || onThisMachine(env.APP_URL);
}

/** The online methods there are adapters (or mocks) for. COD waits on the decision about it. */
export const ONLINE_METHODS = ["vnpay", "momo"] as const;
export type OnlineMethod = (typeof ONLINE_METHODS)[number];
export const isOnlineMethod = (value: string): value is OnlineMethod => (ONLINE_METHODS as readonly string[]).includes(value);
