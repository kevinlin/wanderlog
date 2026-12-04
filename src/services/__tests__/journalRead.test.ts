import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { fetchJournalRows, JOURNAL_PAGE_SIZE } from '../journalRead';

interface PageCall {
  after?: string;
  limit: number;
  size: number;
  table: string;
}

// A PostgREST stand-in: rows sorted by id, keyset `gt`, and a server-side cap
// on every page (max-rows) that is below or equal to the requested limit.
const fakeClient = (tables: Record<string, { id: string }[]>, cap = Number.POSITIVE_INFINITY, failOn?: string) => {
  const calls: PageCall[] = [];
  const client = {
    from: (table: string) => {
      let after: string | undefined;
      const builder = {
        select: () => builder,
        eq: () => builder,
        order: () => builder,
        gt: (_column: string, value: string) => {
          after = value;
          return builder;
        },
        limit: (limit: number) => {
          if (table === failOn) {
            calls.push({ table, after, limit, size: 0 });
            return Promise.resolve({ data: null, error: { message: `${table} boom` } });
          }
          const rows = (tables[table] ?? []).filter((r) => after === undefined || r.id > after);
          const page = rows.slice(0, Math.min(limit, cap));
          calls.push({ table, after, limit, size: page.length });
          return Promise.resolve({ data: page, error: null });
        },
      };
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
};

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${String(i).padStart(4, '0')}` }));

describe('fetchJournalRows', () => {
  it('pages media by keyset, 1000 then 3 then an empty page', async () => {
    const media = ids('m', 1003);
    const { client, calls } = fakeClient({ journal_entries: ids('e', 2), journal_media: media });

    const result = await fetchJournalRows(client, 't1');

    expect(result.media).toHaveLength(1003);
    expect(result.entries).toHaveLength(2);
    expect(calls.filter((c) => c.table === 'journal_media')).toEqual([
      { table: 'journal_media', after: undefined, limit: JOURNAL_PAGE_SIZE, size: 1000 },
      { table: 'journal_media', after: media[999].id, limit: JOURNAL_PAGE_SIZE, size: 3 },
      { table: 'journal_media', after: media[1002].id, limit: JOURNAL_PAGE_SIZE, size: 0 },
    ]);
    expect(calls.filter((c) => c.table === 'journal_entries').map((c) => c.size)).toEqual([2, 0]);
  });

  it('returns every row when the server caps each page at 500', async () => {
    const { client } = fakeClient({ journal_entries: ids('e', 2), journal_media: ids('m', 1003) }, 500);

    const result = await fetchJournalRows(client, 't1');

    expect(result.media).toHaveLength(1003);
    expect(new Set(result.media.map((r) => r.id)).size).toBe(1003);
    expect(result.entries).toHaveLength(2);
  });

  it('does not treat a short page as the end', async () => {
    const { client, calls } = fakeClient({ journal_media: ids('m', 10) }, 4);

    const result = await fetchJournalRows(client, 't1');

    expect(result.media).toHaveLength(10);
    // 4 + 4 + 2, then the empty page that ends the read.
    expect(calls.filter((c) => c.table === 'journal_media')).toHaveLength(4);
  });

  it('makes one call per table for an empty trip', async () => {
    const { client, calls } = fakeClient({});

    const result = await fetchJournalRows(client, 't1');

    expect(result).toEqual({ entries: [], media: [] });
    expect(calls.map((c) => c.table).sort()).toEqual(['journal_entries', 'journal_media']);
  });

  it('rejects when a page fails, rather than returning a half-read journal', async () => {
    const { client } = fakeClient({ journal_entries: ids('e', 2), journal_media: ids('m', 3) }, undefined, 'journal_media');

    await expect(fetchJournalRows(client, 't1')).rejects.toThrow('journal_media boom');
  });
});
