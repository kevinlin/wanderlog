#!/usr/bin/env tsx

/**
 * Remove journal storage files that no row points at: a media folder whose
 * journal_media row is gone, or whose trip is gone, and whose newest file is
 * more than 24 hours old (a capture Hermes is still writing has files younger
 * than that and no row yet).
 *
 * Usage:
 *   pnpm sweep:journal            # report only
 *   pnpm sweep:journal --apply    # remove the candidates
 *
 * --apply runs only between Hermes captures, or by hand while Hermes is stopped.
 * Reads VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, WANDERLOG_EMAIL and
 * WANDERLOG_PASSWORD from the environment, falling back to .env.local for any
 * that is unset. If any listing or row read fails, nothing is removed and the
 * exit code is 1.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { collectIds, selectOrphans } from '../src/utils/journalManifest.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, '..');

const BUCKET = 'journal';
const LIST_PAGE = 1000;
const ROW_PAGE = 1000;
const REMOVE_CHUNK = 100;
const USAGE_EXIT = 2;

const USAGE = `Usage: pnpm sweep:journal [--apply]

  (no flag)  report the orphaned folders, remove nothing
  --apply    remove them; run only between Hermes captures

Environment (or .env.local): VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY,
WANDERLOG_EMAIL, WANDERLOG_PASSWORD. Values already in the environment win.`;

interface StoredFile {
  at: number;
  path: string;
}

interface Folder {
  files: StoredFile[];
  mediaId: string;
  newestFileAt: string;
  tripId: string;
}

const explain = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return 'unknown error';
  }
  const cause = (error as { cause?: { code?: string } }).cause?.code;
  return cause ? `${error.message} (${cause})` : error.message;
};

async function loadEnvFile(envPath: string): Promise<void> {
  let content: string;
  try {
    content = await fs.readFile(envPath, 'utf-8');
  } catch {
    return;
  }
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const [key, ...valueParts] = trimmed.split('=');
    const value = valueParts.join('=').replace(/^["']|["']$/g, '');
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

const requireEnv = (key: string): string => {
  const value = process.env[key];
  if (!value) {
    throw new Error(`missing environment variable ${key}`);
  }
  return value;
};

// Every list call is paged until a short page; a failed call throws.
async function listAll(client: SupabaseClient, prefix: string) {
  const entries: Array<{ name: string; id: string | null; created_at?: string | null; updated_at?: string | null }> = [];
  for (let offset = 0; ; offset += LIST_PAGE) {
    const { data, error } = await client.storage
      .from(BUCKET)
      .list(prefix, { limit: LIST_PAGE, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) {
      throw new Error(`listing ${prefix || 'the bucket root'} failed: ${error.message}`);
    }
    entries.push(...data);
    if (data.length < LIST_PAGE) {
      return entries;
    }
  }
}

const timeOf = (file: { created_at?: string | null; updated_at?: string | null }): number => {
  const times = [file.created_at, file.updated_at].map((t) => (t ? Date.parse(t) : Number.NaN)).filter((t) => !Number.isNaN(t));
  return times.length > 0 ? Math.max(...times) : Number.NaN;
};

// Files at any depth under a media folder, so removing the folder leaves nothing behind.
async function collectFiles(client: SupabaseClient, prefix: string): Promise<StoredFile[]> {
  const files: StoredFile[] = [];
  for (const entry of await listAll(client, prefix)) {
    const full = `${prefix}/${entry.name}`;
    if (entry.id === null) {
      files.push(...(await collectFiles(client, full)));
    } else {
      files.push({ path: full, at: timeOf(entry) });
    }
  }
  return files;
}

// A folder with no files, or one whose age cannot be read, has no newest file
// and is never a candidate.
const newestOf = (files: StoredFile[]): string => {
  if (files.length === 0 || files.some((f) => Number.isNaN(f.at))) {
    return '';
  }
  return new Date(Math.max(...files.map((f) => f.at))).toISOString();
};

async function inventory(client: SupabaseClient): Promise<Folder[]> {
  const folders: Folder[] = [];
  for (const top of await listAll(client, '')) {
    if (top.id !== null) {
      console.log(`unexpected file at the bucket root, left alone: ${top.name}`);
      continue;
    }
    for (const media of await listAll(client, top.name)) {
      if (media.id !== null) {
        console.log(`unexpected file in a trip folder, left alone: ${top.name}/${media.name}`);
        continue;
      }
      const files = await collectFiles(client, `${top.name}/${media.name}`);
      folders.push({ tripId: top.name, mediaId: media.name, files, newestFileAt: newestOf(files) });
    }
  }
  return folders;
}

const readIds = (client: SupabaseClient, table: string): Promise<Set<string>> =>
  collectIds((after) => {
    const query = client.from(table).select('id').order('id').limit(ROW_PAGE);
    return after === undefined ? query : query.gt('id', after);
  });

async function rowExists(client: SupabaseClient, table: string, id: string): Promise<boolean> {
  const { data, error } = await client.from(table).select('id').eq('id', id).maybeSingle();
  if (error) {
    throw new Error(`reading ${table} ${id} failed: ${error.message}`);
  }
  return data !== null;
}

async function removeFolder(client: SupabaseClient, folder: Folder): Promise<{ status: 'removed' | 'skipped'; detail: string }> {
  const prefix = `${folder.tripId}/${folder.mediaId}`;
  // The row is read again just before removal: a capture can insert it after the inventory.
  const [mediaExists, tripExists] = await Promise.all([
    rowExists(client, 'journal_media', folder.mediaId),
    rowExists(client, 'trips', folder.tripId),
  ]);
  if (mediaExists) {
    return { status: 'skipped', detail: 'a media row has appeared' };
  }
  // And the files are listed again, so only what is there now is judged and removed.
  const files = await collectFiles(client, prefix);
  if (files.length === 0) {
    return { status: 'skipped', detail: 'no files left' };
  }
  const fresh = { tripId: folder.tripId, mediaId: folder.mediaId, newestFileAt: newestOf(files) };
  const stillOrphan = selectOrphans([fresh], new Set(tripExists ? [folder.tripId] : []), new Set<string>(), new Date());
  if (stillOrphan.length === 0) {
    return { status: 'skipped', detail: 'a newer file has arrived' };
  }
  let removed = 0;
  for (let i = 0; i < files.length; i += REMOVE_CHUNK) {
    const chunk = files.slice(i, i + REMOVE_CHUNK).map((f) => f.path);
    const { data, error } = await client.storage.from(BUCKET).remove(chunk);
    if (error) {
      throw new Error(`removing files under ${prefix} failed: ${error.message}`);
    }
    removed += data.length;
    if (data.length !== chunk.length) {
      throw new Error(`removing files under ${prefix}: ${data.length} of ${chunk.length} removed`);
    }
  }
  return { status: 'removed', detail: `${removed} files` };
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === '-h' || args[0] === '--help')) {
    console.log(USAGE);
    return 0;
  }
  if (args.length > 1 || args.some((a) => a !== '--apply')) {
    console.error(USAGE);
    return USAGE_EXIT;
  }
  const apply = args[0] === '--apply';

  await loadEnvFile(path.join(REPO_ROOT, '.env.local'));
  const supabaseUrl = requireEnv('VITE_SUPABASE_URL');
  const anonKey = requireEnv('VITE_SUPABASE_ANON_KEY');
  const email = requireEnv('WANDERLOG_EMAIL');
  const password = requireEnv('WANDERLOG_PASSWORD');

  console.log(`Sweeping bucket ${BUCKET} (${apply ? 'APPLY: orphaned folders will be removed' : 'report only'})`);
  console.log(`Supabase: ${new URL(supabaseUrl).host}`);

  const client = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) {
    throw new Error(`sign-in failed: ${signInError.message}`);
  }

  // Both reads finish, or the run stops here with nothing deleted.
  const folders = await inventory(client);
  const [tripIds, mediaIds] = await Promise.all([readIds(client, 'trips'), readIds(client, 'journal_media')]);
  console.log(`Bucket: ${folders.length} media folders. Database: ${tripIds.size} trips, ${mediaIds.size} media rows.`);
  if (tripIds.size === 0 && folders.length > 0) {
    // An account that sees no trips would make every folder look orphaned.
    throw new Error('no trips are visible to this account, so nothing can be judged an orphan');
  }

  const candidates = selectOrphans(folders, tripIds, mediaIds, new Date());
  const chosen = new Set(candidates.map((c) => `${c.tripId}/${c.mediaId}`));
  for (const folder of folders) {
    const id = `${folder.tripId}/${folder.mediaId}`;
    if (chosen.has(id) || (tripIds.has(folder.tripId) && mediaIds.has(folder.mediaId))) {
      continue;
    }
    console.log(
      `kept       ${id}: no row, but ${folder.newestFileAt ? `newest file ${folder.newestFileAt} is under 24h old` : 'its age cannot be read'}`
    );
  }
  const folderById = new Map(folders.map((f) => [`${f.tripId}/${f.mediaId}`, f]));
  for (const id of chosen) {
    const folder = folderById.get(id) as Folder;
    const why = tripIds.has(folder.tripId) ? 'no media row' : 'no trip row';
    console.log(`candidate  ${id}: ${folder.files.length} files, newest ${folder.newestFileAt}, ${why}`);
  }
  if (candidates.length === 0) {
    console.log('\nNothing to remove.');
    return 0;
  }
  if (!apply) {
    console.log(`\n${candidates.length} candidate folders. Report only: re-run with --apply to remove them.`);
    return 0;
  }

  let failed = 0;
  for (const id of chosen) {
    try {
      const { status, detail } = await removeFolder(client, folderById.get(id) as Folder);
      console.log(`${status.padEnd(10)} ${id}: ${detail}`);
    } catch (error) {
      failed += 1;
      console.log(`failed     ${id}: ${explain(error)}`);
    }
  }
  console.log(`\n${chosen.size - failed} of ${chosen.size} candidate folders handled${failed > 0 ? `, ${failed} failed` : ''}.`);
  return failed > 0 ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(`Sweep failed, nothing removed: ${explain(error)}`);
    process.exit(1);
  });
