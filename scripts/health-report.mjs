/**
 * Turn the result of a site-health workflow run into one GitHub issue.
 *
 * Runs as the last job of .github/workflows/uptime.yml and site-health.yml,
 * with the run's GITHUB_TOKEN (issues: write). Node built-ins only.
 *
 * - Failure, no open `site-health` issue: open one with the summary.
 * - Failure, an issue is open: comment on it, unless the newest report on it
 *   is this same check with the same findings (an outage lasting a day would
 *   otherwise add 24 identical hourly comments and emails).
 * - Success, an issue is open: comment and close it, if this check covers
 *   everything reported on the issue. The weekly check covers everything; the
 *   hourly uptime check only closes an issue that holds uptime reports alone,
 *   so a broken link found on Monday is not closed by the next hourly ping.
 *
 * Env: GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_SERVER_URL, GITHUB_RUN_ID,
 *      CHECK ("uptime" or "weekly"), NEEDS (the workflow's `toJSON(needs)`).
 */

import { createHash } from 'node:crypto';

const LABEL = 'site-health';
const env = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const check = env('CHECK');
const repo = env('GITHUB_REPOSITORY');
const runUrl = `${env('GITHUB_SERVER_URL')}/${repo}/actions/runs/${env('GITHUB_RUN_ID')}`;
const needs = JSON.parse(env('NEEDS'));
// Set by Actions; also lets the script run against a mock API.
const apiBase = process.env.GITHUB_API_URL ?? 'https://api.github.com';

async function api(method, path, body) {
  const response = await fetch(`${apiBase}/repos/${repo}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env('GITHUB_TOKEN')}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'silmaril-site-health',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok && !(method === 'POST' && path === '/labels' && response.status === 422)) {
    throw new Error(`${method} ${path}: HTTP ${response.status} ${await response.text()}`);
  }
  return response.status === 204 ? null : response.json();
}

// ---------------------------------------------------------------- the result

// `needs` maps each job to { result, outputs }. The config job only decides
// whether to run; every other job is a check that may carry a summary.
const jobs = Object.entries(needs).filter(([id]) => id !== 'config');
// A cancelled run says nothing either way: neither alert nor close.
if (jobs.some(([, job]) => job.result === 'cancelled')) {
  console.log('Run was cancelled; leaving the site-health issue as it is.');
  process.exit(0);
}
const failedJobs = jobs.filter(([, job]) => job.result === 'failure');
const failed = failedJobs.length > 0;

const details = failedJobs
  .map(([id, job]) => job.outputs?.summary?.trim() || `### ${id}\n\nFailed; see the run log.`)
  .join('\n\n');
const fingerprint = createHash('sha256').update(details).digest('hex').slice(0, 12);
// Hidden marker on every report: which check wrote it, and what it found.
const marker = `<!-- site-health:${check}:${failed ? fingerprint : 'pass'} -->`;
const checkName = check === 'uptime' ? 'Hourly uptime check' : 'Weekly site health check';

// ---------------------------------------------------------------- the issue

const open = await api('GET', `/issues?labels=${LABEL}&state=open&per_page=10`);
const issue = open.find((item) => !item.pull_request);

/** Every marker on the issue, oldest first: the body, then each comment. */
async function markers() {
  const comments = await api('GET', `/issues/${issue.number}/comments?per_page=100`);
  const texts = [issue.body ?? '', ...comments.map((c) => c.body ?? '')];
  return texts.flatMap((text) => [...text.matchAll(/<!-- site-health:(\w+):(\w+) -->/g)]);
}

if (failed) {
  const body = `${marker}\n**${checkName} failed.** [Run log](${runUrl})\n\n${details}\n`;
  if (!issue) {
    await api('POST', '/labels', {
      name: LABEL,
      color: 'b23a16',
      description: 'The live site failed a scheduled check',
    });
    const created = await api('POST', '/issues', {
      title: 'The live site is failing a health check',
      body: `${body}\nThis issue gets a comment on each new failure and closes itself when the checks pass again.\n`,
      labels: [LABEL],
    });
    console.log(`Opened ${created.html_url}`);
  } else {
    const last = (await markers()).at(-1);
    if (last && last[1] === check && last[2] === fingerprint) {
      console.log(`#${issue.number} already reports these findings; not commenting again`);
    } else {
      await api('POST', `/issues/${issue.number}/comments`, { body });
      console.log(`Commented on #${issue.number}`);
    }
  }
  process.exit(0);
}

if (!issue) {
  console.log('All checks passed; no open site-health issue.');
  process.exit(0);
}

const reported = new Set((await markers()).filter((m) => m[2] !== 'pass').map((m) => m[1]));
const covers = check === 'weekly' || (reported.size === 1 && reported.has(check));
if (!covers) {
  console.log(
    `#${issue.number} has findings from other checks (${[...reported]}); leaving it open`,
  );
  process.exit(0);
}
await api('POST', `/issues/${issue.number}/comments`, {
  body: `${marker}\n**${checkName} passed**, so this is resolved. [Run log](${runUrl})\n`,
});
await api('PATCH', `/issues/${issue.number}`, { state: 'closed', state_reason: 'completed' });
console.log(`Closed #${issue.number}`);
