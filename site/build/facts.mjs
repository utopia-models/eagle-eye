// Writes facts.json, the two numbers in the homepage's "Open source" section (fleet#19270, R11).
//   node site/build/facts.mjs      KIT_MAP=<resource-kit>/map.yaml, GITHUB_TOKEN optional (the repo is public)
import fs from 'node:fs';

const KIT_MAP = process.env.KIT_MAP || '/home/architect/work/ee-research/resource-kit/map.yaml';

// Distinct ids under `entries:` whose status is not `rejected`. No YAML parser: the repo has no dependencies.
function kitCount() {
  const list = fs.readFileSync(KIT_MAP, 'utf8').split(/^entries:.*\n/m)[1]?.split(/^[a-z_]+:/m)[0];
  if (!list) throw new Error(`no entries list in ${KIT_MAP}`);
  const ids = new Set();
  for (const entry of list.split(/^(?=- )/m)) {
    const id = entry.match(/^(?:- |  )id: *['"]?([^'"#\s]+)/m)?.[1];
    if (id && !/^(?:- |  )status: *['"]?rejected\b/m.test(entry)) ids.add(id);
  }
  return ids.size;
}

// Commits on main: with one per page, the number of the last page. From the API, never from a shallow clone.
async function commitCount() {
  const headers = { 'user-agent': 'eagleeye-site-build' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const r = await fetch('https://api.github.com/repos/utopia-models/eagle-eye/commits?sha=main&per_page=1', { headers });
  const last = r.headers.get('link')?.match(/[?&]page=(\d+)>; rel="last"/)?.[1];
  if (!r.ok || !last) throw new Error(`commit count: GitHub answered ${r.status} with no last page`);
  return Number(last);
}

const facts = { kit: kitCount(), commits: await commitCount(), checkedAt: new Date().toISOString() };
fs.writeFileSync(new URL('facts.json', import.meta.url), JSON.stringify(facts, null, 2) + '\n');
console.log(JSON.stringify(facts));
