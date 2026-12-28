// Writes facts.json, the two numbers in the homepage's "Open source" section (fleet#19270, R11).
//   node site/build/facts.mjs      KIT_MAP=<resource-kit>/map.yaml
import fs from 'node:fs';
import { tools } from './strings.mjs';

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

// Tools that connect today: each plain-tagged tool of the homepage (strings.mjs `tools`) with the code that connects it. The product has no
// single registry, so this names the file and the call to look for; the count is what is found there, and facts.json lists names and files.
// Calendar is not here: google_connect.ts asks for calendar.readonly, but nothing calls the Calendar API (it is in soonTools).
const CODE = {
  Gmail: ['eagle/server/src/google_connect.ts', /gmail\.googleapis\.com\/gmail\/v1\/users\/me\/messages\/send/],   // reads replies, sends
  Contacts: ['eagle/server/src/connect.ts', /parseGoogleCsv\(google\)/],   // Google Contacts CSV export
  LinkedIn: ['eagle/server/src/connect.ts', /importLinkedin\(tx/],   // LinkedIn data export
  Upwork: ['eagle/server/src/product_extra.ts', /"\/api\/inbound\/upwork-alert"/],   // the user's own job-alert email
  'Claude Code': ['eagle/server/src/keys-cli.ts', /mintKey\(/],   // an agent's own API key
  CSV: ['eagle/server/src/leads_import.ts', /parseCsv\(t\)/],
  JSON: ['eagle/server/src/leads_import.ts', /JSON\.parse\(t\)/],
};

function connectedTools() {
  const found = tools.filter((name) => {
    const [file, call] = CODE[name] || [];
    return file && call.test(fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
  });
  const missing = tools.filter((n) => !found.includes(n));
  if (missing.length) throw new Error(`tools shown without "soon" but no code connects them: ${missing.join(', ')}`);
  return { tools: found.length, toolNames: found, toolsFrom: Object.fromEntries(found.map((n) => [n, CODE[n][0]])) };
}

const facts = { kit: kitCount(), ...connectedTools(), checkedAt: new Date().toISOString() };
fs.writeFileSync(new URL('facts.json', import.meta.url), JSON.stringify(facts, null, 2) + '\n');
console.log(JSON.stringify(facts));
