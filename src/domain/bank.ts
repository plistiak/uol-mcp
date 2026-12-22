import type { RawBankBalance } from '../uol/client.js';
import { amount, money, refId, str } from '../uol/normalize.js';

/**
 * `/v1/bank_balances` holds opening-balance records, not live balances.
 * Depending on the bank integration, records can be dated outside month
 * boundaries or updated throughout the month for the next month start.
 * Keep the formal record date separate from its last update timestamp.
 */

export interface AccountBalance {
  bank_account_id: string;
  currency: string;
  balance: number;
  as_of: string;
  updated_at: string | null;
}

export interface CurrencyBalance {
  currency: string;
  total: number;
  accounts: number;
  /** Latest formal record date among the accounts, not the freshness of the total. */
  as_of: string;
  oldest_snapshot: string;
  /** Earliest record update, or null if any contributing account has no valid timestamp. */
  oldest_updated_at: string | null;
}

export function latestBalances(rows: RawBankBalance[]): AccountBalance[] {
  const newest = new Map<string, RawBankBalance>();
  for (const row of rows) {
    const id = str(row.bank_account_id);
    const date = str(row.date);
    if (!id || !date) continue;
    const seen = newest.get(id);
    if (!seen || (seen.date ?? '') < date) newest.set(id, row);
  }
  return [...newest.entries()]
    .map(([id, row]) => ({
      bank_account_id: id,
      currency: refId(row.currency, 'currency_id') ?? 'CZK',
      balance: amount(row.opening_balance) ?? 0,
      as_of: (row.date ?? '').slice(0, 10),
      updated_at: str(row.updated_at),
    }))
    .sort((a, b) => a.bank_account_id.localeCompare(b.bank_account_id));
}

export function balancesByCurrency(accounts: AccountBalance[]): CurrencyBalance[] {
  const groups = new Map<string, AccountBalance[]>();
  for (const a of accounts) groups.set(a.currency, [...(groups.get(a.currency) ?? []), a]);
  return [...groups.entries()]
    .map(([currency, list]) => {
      const dates = list.map((a) => a.as_of).sort();
      const updates = list.map((a) => (a.updated_at ? Date.parse(a.updated_at) : NaN));
      const oldestUpdate = updates.every(Number.isFinite)
        ? list[updates.indexOf(Math.min(...updates))]?.updated_at ?? null
        : null;
      return {
        currency,
        total: money(list.reduce((sum, a) => sum + a.balance, 0)),
        accounts: list.length,
        as_of: dates[dates.length - 1]!,
        oldest_snapshot: dates[0]!,
        oldest_updated_at: oldestUpdate,
      };
    })
    .sort((a, b) => b.accounts - a.accounts || a.currency.localeCompare(b.currency));
}
