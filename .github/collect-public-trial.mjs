import assert from 'node:assert/strict';
import { readFile, appendFile } from 'node:fs/promises';

const issue = '2026-12-02';
const from = '2026-12-01T01:00:00Z';
const through = '2026-12-02T00:59:59Z';
const page = await readFile('reader/inbox/index.html', 'utf8');
const pullLinks = [...new Set([...page.matchAll(/href="https:\/\/github\.com\/([\w.-]+\/[\w.-]+\/pull\/\d+)/g)].map(match => match[1].toLowerCase()))];
const repos = [...new Set(pullLinks.map(path => path.split('/pull/')[0]))];
const paperIds = [...new Set([...page.matchAll(/\/events\/arxiv-(\d{4}\.\d{4,5})\//g)].map(match => match[1]))];
assert(repos.length && paperIds.length, 'No published trial sources');

const started = performance.now();
const found = new Set();
const coverage = [];
for (const repo of repos) {
  let status = 'complete';
  try {
    for (let index = 1; index <= 3; index++) {
      const search = new URL('https://api.github.com/search/issues');
      search.search = new URLSearchParams({
        q: 'repo:' + repo + ' is:pr is:merged merged:' + from + '..' + through,
        per_page: '100',
        page: String(index),
      });
      const response = await fetch(search, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const result = await response.json();
      assert(Array.isArray(result.items) && Number.isInteger(result.total_count), 'Unexpected GitHub response');
      for (const item of result.items) {
        const path = new URL(item.html_url).pathname.slice(1).toLowerCase();
        if (path.startsWith(repo + '/pull/')) found.add(path);
      }
      if (result.incomplete_results) status = 'partial: incomplete results';
      if (index * 100 >= result.total_count) break;
      if (index === 3) status = 'partial: pagination limit reached';
    }
  } catch (error) {
    status = error.message;
  }
  coverage.push({ repo, status });
}

let arxiv;
try {
  const request = new URL('https://export.arxiv.org/api/query');
  request.search = new URLSearchParams({ id_list: paperIds.join(','), max_results: String(paperIds.length) });
  const res = await fetch(request, { signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const xml = await res.text();
  const returned = new Set([...xml.matchAll(/<id>https?:\/\/arxiv\.org\/abs\/(\d{4}\.\d{4,5})(?:v\d+)?<\/id>/g)].map(match => match[1]));
  arxiv = { requested: paperIds.length, found: paperIds.filter(id => returned.has(id)).length };
} catch (error) {
  arxiv = { requested: paperIds.length, found: 0, error: error.message };
}
const result = {
  issue, seconds: Math.round((performance.now() - started) / 1000), githubCandidates: found.size,
  githubPublishedLinks: pullLinks.length, githubPublishedLinksRecovered: pullLinks.filter(link => found.has(link)).length,
  coverage, arxiv,
};
console.log(JSON.stringify(result, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  await appendFile(process.env.GITHUB_STEP_SUMMARY, '### Public-source trial\n\n```json\n' + JSON.stringify(result, null, 2) + '\n```\n');
}
if (!found.size && !arxiv.found) process.exitCode = 1;
