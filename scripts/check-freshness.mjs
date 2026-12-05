/**
 * Warn before content goes stale: an old /now page, or a certification that
 * is about to expire (or already has).
 *
 * A to-do list, never a gate: it always exits 0, and exits 1 only when a file
 * it needs cannot be read or parsed. `--github` prints GitHub annotations
 * (`::warning file=…::…`), otherwise plain text.
 *
 * "Today" is the real date unless overridden, so the warnings can be tested:
 *   node scripts/check-freshness.mjs --today=2027-03-01
 *   FRESHNESS_TODAY=2027-03-01 node scripts/check-freshness.mjs
 */

import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const NOW_MAX_AGE_DAYS = 90;
const NOW_MAX_DRIFT_DAYS = 7;
const CERT_WARN_DAYS = 60;
const DAY = 86_400_000;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const github = args.includes('--github');
const todayArg =
  args.find((a) => a.startsWith('--today='))?.slice('--today='.length) ??
  process.env.FRESHNESS_TODAY;

function fail(message) {
  console.error(`check-freshness: ${message}`);
  process.exit(1);
}

/** Parse YYYY-MM-DD as a UTC midnight timestamp, or undefined. */
function parseDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!match) return undefined;
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(time) ? undefined : time;
}

const now = new Date();
const today = todayArg
  ? parseDay(todayArg)
  : Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
if (today === undefined) fail(`invalid date "${todayArg}", expected YYYY-MM-DD`);
const todayMonth = new Date(today).toISOString().slice(0, 7);

async function read(path) {
  try {
    return await readFile(join(root, path), 'utf8');
  } catch (error) {
    fail(`cannot read ${path}: ${error.message}`);
  }
}

/** The value of a top-level `key: value` line, quotes stripped. */
function field(text, key) {
  const match = new RegExp(`^${key}:[ \\t]*(.*)$`, 'm').exec(text);
  return (
    match?.[1]
      .replace(/\s+#.*$/, '')
      .replace(/^["']|["']$/g, '')
      .trim() || undefined
  );
}

const warnings = [];
const notes = [];
const warn = (file, message) => warnings.push({ file, message });

// /now: the page says "updated by hand, so the date is the honest one".
const nowDates = {};
for (const locale of ['en', 'it']) {
  const file = `src/content/now/${locale}/now.md`;
  const frontMatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(await read(file))?.[1];
  const updated = parseDay(field(frontMatter ?? '', 'updated'));
  if (updated === undefined) fail(`${file}: no "updated: YYYY-MM-DD" in the front matter`);
  nowDates[locale] = { file, updated };
  const age = Math.round((today - updated) / DAY);
  if (age > NOW_MAX_AGE_DAYS) {
    warn(
      file,
      `/now (${locale}) was last updated ${age} days ago; refresh it (limit ${NOW_MAX_AGE_DAYS})`,
    );
  }
}
const drift = Math.round(Math.abs(nowDates.en.updated - nowDates.it.updated) / DAY);
if (drift > NOW_MAX_DRIFT_DAYS) {
  const older = nowDates.en.updated < nowDates.it.updated ? nowDates.en : nowDates.it;
  warn(
    older.file,
    `/now English and Italian were updated ${drift} days apart; one changed without the other`,
  );
}

// Certifications: `expires: YYYY-MM` means valid through the end of that month,
// matching the site, which labels it "Expired" once the month has passed.
const certDir = 'src/content/certifications/en';
let certFiles;
try {
  certFiles = (await readdir(join(root, certDir))).filter((f) => /\.ya?ml$/.test(f)).sort();
} catch (error) {
  fail(`cannot read ${certDir}: ${error.message}`);
}
let withoutExpiry = 0;
for (const name of certFiles) {
  const file = `${certDir}/${name}`;
  const text = await read(file);
  const expires = field(text, 'expires');
  const title = field(text, 'name') ?? name;
  if (!expires) {
    withoutExpiry++;
    continue;
  }
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(expires);
  if (!match) fail(`${file}: expires "${expires}" is not YYYY-MM`);
  if (expires < todayMonth) {
    warn(file, `"${title}" expired in ${expires}; renew it or accept the "Expired" label`);
    continue;
  }
  const lastDay = Date.UTC(Number(match[1]), Number(match[2]), 0);
  const left = Math.round((lastDay - today) / DAY);
  if (left <= CERT_WARN_DAYS) {
    warn(file, `"${title}" expires at the end of ${expires}, in ${left} days`);
  }
}
if (withoutExpiry > 0) {
  notes.push(`${withoutExpiry} of ${certFiles.length} certifications have no expiry date recorded`);
}

for (const { file, message } of warnings) {
  console.log(github ? `::warning file=${file}::${message}` : `warning: ${file}: ${message}`);
}
for (const note of notes) console.log(`note: ${note}`);
console.log(
  `check-freshness (today ${new Date(today).toISOString().slice(0, 10)}): ` +
    (warnings.length === 0
      ? 'nothing stale'
      : `${warnings.length} warning${warnings.length === 1 ? '' : 's'}`),
);
