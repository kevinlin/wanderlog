#!/usr/bin/env tsx

/**
 * Export a trip's journal as an asset pack: manifest.json plus the original
 * photos and videos, for the workflow that builds the trip video.
 *
 * Usage:
 *   pnpm export:journal <tripId> [outDir]     # outDir defaults to local/exports/<tripId>
 *
 * Reads VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, WANDERLOG_EMAIL and
 * WANDERLOG_PASSWORD from the environment, falling back to .env.local for any
 * that is unset. Exit 0 means every file is verified and manifest.json is the
 * new one; exit 1 means failures were listed and no new manifest was written.
 */

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, type Dirent } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { fetchJournalRows } from '../src/services/journalRead.js';
import { TRIP_SELECT, type TripRowNested, toJournalEntry, toJournalMedia, toTripData } from '../src/services/supabaseMappers.js';
import { buildManifest, canReuse, type ExportState, type JournalManifest, type MediaRef } from '../src/utils/journalManifest.js';
import { buildJournalDays } from '../src/utils/journalUtils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, '..');

const BUCKET = 'journal';
const STATE_FILE = 'export-state.json';
const MANIFEST_FILE = 'manifest.json';
const PARALLEL_DOWNLOADS = 4;
const SIGNED_URL_SECONDS = 3600;
const IDLE_TIMEOUT_MS = 60_000;
const HEAD_TIMEOUT_MS = 30_000;
const USAGE_EXIT = 2;

const USAGE = `Usage: pnpm export:journal <tripId> [outDir]

  tripId   the trip to export
  outDir   where the pack goes (default: local/exports/<tripId>)

Environment (or .env.local): VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY,
WANDERLOG_EMAIL, WANDERLOG_PASSWORD. Values already in the environment win.`;

interface FileJob {
  abs: string;
  bytes: number | null;
  key: string;
  rel: string;
}

type Outcome = 'downloaded' | 'reused';

const explain = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return 'unknown error';
  }
  // Never the URL: a signed URL carries its token in the query string.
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

const insideOutDir = (outDir: string, rel: string): string => {
  const abs = path.resolve(outDir, rel);
  if (path.isAbsolute(rel) || !abs.startsWith(outDir + path.sep)) {
    throw new Error(`${rel} would land outside the output folder`);
  }
  return abs;
};

async function readJsonIfPresent(file: string): Promise<unknown> {
  let text: string;
  try {
    text = await fs.readFile(file, 'utf-8');
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      return;
    }
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${file} is not valid JSON, so this folder is not one of ours`);
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const sameUrl = (a: string, b: string): boolean => a.replace(/\/+$/, '') === b.replace(/\/+$/, '');

// An outDir that names another project, bucket or trip is refused before
// anything is written, so one trip's pack can never absorb another's files.
async function loadState(outDir: string, expected: Omit<ExportState, 'files'>): Promise<ExportState> {
  const state = await readJsonIfPresent(path.join(outDir, STATE_FILE));
  const manifest = await readJsonIfPresent(path.join(outDir, MANIFEST_FILE));
  if (manifest !== undefined) {
    const tripId = isRecord(manifest) && isRecord(manifest.trip) ? manifest.trip.id : undefined;
    if (tripId !== expected.tripId) {
      throw new Error(`refusing ${outDir}: its manifest.json names another trip`);
    }
  }
  if (state === undefined) {
    return { ...expected, files: {} };
  }
  if (!(isRecord(state) && isRecord(state.files) && typeof state.supabaseUrl === 'string')) {
    throw new Error(`refusing ${outDir}: ${STATE_FILE} is not in the expected shape`);
  }
  if (!sameUrl(state.supabaseUrl, expected.supabaseUrl)) {
    throw new Error(`refusing ${outDir}: it was exported from another Supabase project`);
  }
  if (state.bucket !== expected.bucket) {
    throw new Error(`refusing ${outDir}: it was exported from another bucket`);
  }
  if (state.tripId !== expected.tripId) {
    throw new Error(`refusing ${outDir}: it holds another trip's export`);
  }
  return { ...expected, files: state.files as ExportState['files'] };
}

async function writeJsonAtomic(file: string, body: string): Promise<void> {
  const temp = `${file}.tmp`;
  await fs.writeFile(temp, body);
  await fs.rename(temp, file);
}

async function listFiles(dir: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(full)));
    } else {
      files.push(full);
    }
  }
  return files;
}

async function sha256OfFile(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

const signedUrl = async (client: SupabaseClient, key: string): Promise<string> => {
  const { data, error } = await client.storage.from(BUCKET).createSignedUrl(key, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) {
    throw new Error(`could not sign ${key}: ${error?.message ?? 'no URL returned'}`);
  }
  return data.signedUrl;
};

// identity: with a compressed body Content-Length would no longer count the bytes we write.
const IDENTITY = { 'accept-encoding': 'identity' };

async function headRemote(url: string, key: string): Promise<{ key: string; etag: string; size: number } | undefined> {
  try {
    const res = await fetch(url, { method: 'HEAD', headers: IDENTITY, signal: AbortSignal.timeout(HEAD_TIMEOUT_MS) });
    const size = Number(res.headers.get('content-length'));
    const etag = res.headers.get('etag') ?? '';
    if (!(res.ok && etag) || res.headers.get('content-encoding') || !Number.isSafeInteger(size)) {
      return;
    }
    return { key, etag, size };
  } catch {
    return;
  }
}

async function download(url: string, job: FileJob): Promise<{ etag: string; size: number; sha256: string }> {
  const part = `${job.abs}.part`;
  await fs.mkdir(path.dirname(job.abs), { recursive: true });
  const controller = new AbortController();
  let idle = setTimeout(() => controller.abort(), IDLE_TIMEOUT_MS);
  const touch = () => {
    clearTimeout(idle);
    idle = setTimeout(() => controller.abort(), IDLE_TIMEOUT_MS);
  };
  try {
    const res = await fetch(url, { headers: IDENTITY, signal: controller.signal });
    if (res.status !== 200 || !res.body) {
      throw new Error(`download answered ${res.status}`);
    }
    if (res.headers.get('content-encoding')) {
      throw new Error('download came compressed, so its length cannot be checked');
    }
    const header = res.headers.get('content-length');
    const expected = header === null || header === '' ? Number.NaN : Number(header);
    if (!Number.isSafeInteger(expected)) {
      throw new Error('download has no Content-Length, so it cannot be verified');
    }
    if (job.bytes !== null && job.bytes !== expected) {
      throw new Error(`the row says ${job.bytes} bytes but storage holds ${expected}`);
    }
    const hash = createHash('sha256');
    let written = 0;
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk);
        written += chunk.length;
        touch();
        callback(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body as unknown as WebReadableStream), counter, createWriteStream(part), {
      signal: controller.signal,
    });
    if (written !== expected) {
      throw new Error(`received ${written} of ${expected} bytes`);
    }
    // Promoted only now, so the final name never holds a partial file.
    await fs.rename(part, job.abs);
    return { etag: res.headers.get('etag') ?? '', size: written, sha256: hash.digest('hex') };
  } catch (error) {
    await fs.rm(part, { force: true });
    if (controller.signal.aborted) {
      throw new Error(`no data for ${IDLE_TIMEOUT_MS / 1000}s, giving up`);
    }
    throw error;
  } finally {
    clearTimeout(idle);
  }
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === '-h' || args[0] === '--help')) {
    console.log(USAGE);
    return 0;
  }
  if (args.length < 1 || args.length > 2 || args.some((a) => a.startsWith('-') || a === '')) {
    console.error(USAGE);
    return USAGE_EXIT;
  }
  const tripId = args[0];
  if (!/^[\w.-]+$/.test(tripId) || tripId === '.' || tripId === '..') {
    console.error(`Unusable trip id.\n\n${USAGE}`);
    return USAGE_EXIT;
  }
  const outDir = path.resolve(args[1] ?? path.join(REPO_ROOT, 'local', 'exports', tripId));

  await loadEnvFile(path.join(REPO_ROOT, '.env.local'));
  const supabaseUrl = requireEnv('VITE_SUPABASE_URL');
  const anonKey = requireEnv('VITE_SUPABASE_ANON_KEY');
  const email = requireEnv('WANDERLOG_EMAIL');
  const password = requireEnv('WANDERLOG_PASSWORD');

  console.log(`Exporting trip ${tripId}`);
  console.log(`Supabase: ${new URL(supabaseUrl).host}`);
  console.log(`Output:   ${outDir}`);

  await fs.mkdir(outDir, { recursive: true });
  const state = await loadState(outDir, { supabaseUrl, bucket: BUCKET, tripId });

  const client = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) {
    throw new Error(`sign-in failed: ${signInError.message}`);
  }

  const { data: row, error: tripError } = await client.from('trips').select(TRIP_SELECT).eq('id', tripId).maybeSingle();
  if (tripError) {
    throw new Error(`reading the trip failed: ${tripError.message}`);
  }
  if (!row) {
    throw new Error(`trip ${tripId} not found, or not visible to this account`);
  }
  const journal = await fetchJournalRows(client, tripId);
  const trip = {
    ...toTripData(row as unknown as TripRowNested),
    journal_entries: journal.entries.map(toJournalEntry),
    journal_media: journal.media.map(toJournalMedia),
  };
  const manifest: JournalManifest = buildManifest(trip, buildJournalDays(trip, 'trip'), new Date().toISOString());

  const refs: MediaRef[] = manifest.days.flatMap((day) => [...day.events.flatMap((event) => event.media), ...day.day_media]);
  refs.push(...manifest.undated_events.flatMap((event) => event.media));
  const pathById = new Map((trip.journal_media ?? []).map((m) => [m.media_id, m.path]));
  const jobs: FileJob[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    const key = pathById.get(ref.id);
    if (!key || seen.has(ref.file)) {
      throw new Error(`media ${ref.id} has no unique file in the pack`);
    }
    seen.add(ref.file);
    jobs.push({ rel: ref.file, abs: insideOutDir(outDir, ref.file), key, bytes: ref.bytes });
  }
  console.log(`Journal: ${manifest.days.length} days, ${jobs.length} files`);

  // A killed run can leave a half-written .part or temp file behind. Only
  // ours: the folder may hold other things.
  for (const file of await listFiles(path.join(outDir, 'media'))) {
    if (file.endsWith('.part')) {
      await fs.rm(file, { force: true });
    }
  }
  await fs.rm(path.join(outDir, `${STATE_FILE}.tmp`), { force: true });
  await fs.rm(path.join(outDir, `${MANIFEST_FILE}.tmp`), { force: true });

  let stateWrites = Promise.resolve();
  const saveState = (): Promise<void> => {
    const body = `${JSON.stringify(state, null, 2)}\n`;
    stateWrites = stateWrites.then(() => writeJsonAtomic(path.join(outDir, STATE_FILE), body));
    return stateWrites;
  };
  await saveState();

  const handle = async (job: FileJob): Promise<Outcome> => {
    const recorded = state.files[job.rel];
    if (recorded) {
      const stat = await fs.stat(job.abs).catch(() => undefined);
      if (stat?.isFile()) {
        const remote = await headRemote(await signedUrl(client, job.key), job.key);
        if (remote) {
          // Hashing is skipped when the sizes already differ; canReuse says no either way.
          const sha256 = stat.size === remote.size ? await sha256OfFile(job.abs) : '';
          if (canReuse(recorded, { size: stat.size, sha256 }, remote) && (job.bytes === null || job.bytes === stat.size)) {
            return 'reused';
          }
        }
      }
    }
    const result = await download(await signedUrl(client, job.key), job);
    state.files[job.rel] = { key: job.key, ...result };
    await saveState();
    return 'downloaded';
  };

  const failures: Array<{ rel: string; reason: string }> = [];
  const counts = { downloaded: 0, reused: 0 };
  const queue = [...jobs];
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      try {
        const outcome = await handle(job);
        counts[outcome] += 1;
        console.log(`${outcome === 'reused' ? 'reused    ' : 'downloaded'} ${job.rel}`);
      } catch (error) {
        failures.push({ rel: job.rel, reason: explain(error) });
        console.log(`failed     ${job.rel}: ${explain(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_DOWNLOADS, jobs.length) }, worker));

  if (failures.length > 0) {
    console.error(`\n${failures.length} of ${jobs.length} files failed; no new ${MANIFEST_FILE} was written:`);
    for (const failure of failures) {
      console.error(`  ${failure.rel}: ${failure.reason}`);
    }
    console.error('Run the same command again: verified files are reused, the rest are fetched.');
    return 1;
  }

  // Every file in the manifest must be on disk at the verified size before it
  // is allowed to describe them.
  for (const job of jobs) {
    const stat = await fs.stat(job.abs).catch(() => undefined);
    if (!stat?.isFile() || stat.size !== state.files[job.rel]?.size) {
      throw new Error(`${job.rel} is not on disk at its verified size`);
    }
  }

  // A file this tool wrote earlier that the Journal no longer shows (deleted or
  // moved to another day) must not linger in the pack.
  for (const rel of Object.keys(state.files)) {
    if (!seen.has(rel)) {
      await fs.rm(insideOutDir(outDir, rel), { force: true });
      delete state.files[rel];
      console.log(`pruned     ${rel}`);
    }
  }
  await saveState();

  await writeJsonAtomic(path.join(outDir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`\nDone: ${counts.downloaded} downloaded, ${counts.reused} reused, 0 failed.`);
  console.log(`Wrote ${path.join(outDir, MANIFEST_FILE)}`);
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(`Export failed: ${explain(error)}`);
    process.exit(1);
  });
