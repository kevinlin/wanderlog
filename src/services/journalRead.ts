import type { SupabaseClient } from '@supabase/supabase-js';
import type { JournalEntryRow, JournalMediaRow } from './supabaseMappers.js';

export const JOURNAL_PAGE_SIZE = 1000;

async function readAllPages<Row extends { id: string }>(client: SupabaseClient, table: string, tripId: string): Promise<Row[]> {
  const rows: Row[] = [];
  let last: string | undefined;
  for (;;) {
    const ordered = client.from(table).select('*').eq('trip_id', tripId).order('id');
    const { data, error } = await (last === undefined ? ordered : ordered.gt('id', last)).limit(JOURNAL_PAGE_SIZE);
    if (error) {
      throw new Error(error.message);
    }
    // Only an empty page ends the read: a hosted max-rows below the page size
    // makes every page short, and a short page is not proof of the last one.
    if (!data || data.length === 0) {
      return rows;
    }
    for (const row of data as Row[]) {
      rows.push(row);
    }
    last = rows.at(-1)?.id;
  }
}

// PostgREST max-rows caps every request, embedded or not, so a trip with
// thousands of photos is read in keyset pages (id > last never skips a row
// when another is deleted between pages, which an offset would).
export async function fetchJournalRows(
  client: SupabaseClient,
  tripId: string
): Promise<{ entries: JournalEntryRow[]; media: JournalMediaRow[] }> {
  const [entries, media] = await Promise.all([
    readAllPages<JournalEntryRow>(client, 'journal_entries', tripId),
    readAllPages<JournalMediaRow>(client, 'journal_media', tripId),
  ]);
  return { entries, media };
}
