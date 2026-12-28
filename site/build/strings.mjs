// The homepage words (fleet#19270). `T` and `tools` are copied verbatim from the approved
// docs/superpowers/specs/2026-12-28-eagleeye-site/refs/full.js; the rest are R9 and R12 of the spec.

// [their exact text, our text]; a third value limits the swap to one section.
export const T = [
  ['Use your Google AI Ultra plan in OpenCode. Learn more', 'Use your Anthropic or OpenAI key in Eagle Eye. Learn more'], ['Google AI Ultra plan in OpenCode', 'Bring your own AI key to Eagle Eye'],
  ['The open source coding agent', 'The #1 networking machine'],
  ['Start with free models or bring any of 200+ providers.', 'Meet the right people without the manual work.'],
  ['OpenCode works on your machine, and you can use it from your desktop, the terminal, your phone or your own code.', 'Eagle Eye runs agents on proven playbooks, and you can use it from your desktop, your phone or your own code.'],
  ['Sessions, tabs, diffs, built-in browser, and extensions on macOS, Windows and Linux.', 'Leads, accounts, replies, drafts and settings in your browser on macOS, Windows and Linux.'],
  ['A fast terminal UI that works in any shell, editor or remote server.', 'A fast one-line install that works in any shell or remote server.'],
  ['Start, steer and approve sessions from your phone, wherever you are.', 'Start, steer and approve leads from your phone, wherever you are.'],
  ['SDK', 'API'], ['Drive OpenCode from your own scripts, CI jobs and tools.', 'Drive Eagle Eye from your own scripts, CI jobs and tools.'],
  ['What is OpenCode?', 'What is Eagle Eye?'],
  ['OpenCode is an open source coding agent. Use it in the desktop app, in the terminal, on your phone or from your own code with the SDK.', 'Eagle Eye is an open source networking machine. Use it in the browser, in the terminal, on your phone or from your own code with the API. '],
  ['Any model', 'Your own model'], ['200+ LLM providers through Models.dev, including local models', 'Drafts run on your own Anthropic or OpenAI key'],
  ['A desktop app, a terminal interface, a mobile app and an SDK for your tools', 'A web app, a one-line install, an Android app and an API for your tools'],
  ['Multi-session', 'Multi-agent'], ['Start multiple agents in parallel on the same project', 'Run multiple agents in parallel on the same network'],
  ['Plugins', 'Adapters'], ['Write plugins to hook into events and extend OpenCode with your own logic', 'Write adapters to bring in your data and extend Eagle Eye with your own logic'],
  ['MCP servers', 'Connected inbox', 'what'], ['Connect local and remote MCP servers to give agents new tools', 'Connect Google to read replies and send from your own mailbox'],
  ['Create specialized agents with their own prompts, models and tools', 'Connect specialized agents, each with its own key'],
  ['Agent skills', 'Playbooks'], ['Teach agents reusable workflows with SKILL.md files', 'Teach agents proven workflows with plain Markdown files'],
  ['Custom commands', 'Follow-ups'], ['Turn repetitive tasks into slash commands you can run anytime', 'Turn repetitive follow-ups into messages that send on schedule'],
  ['Choose which actions run automatically and which need your approval', 'Pause sending at any time, with a daily cap on every mailbox'],
  ['Undo and redo', 'Stop on reply'], ['Roll back recent changes to your files and conversation with /undo', 'When someone answers, the follow-ups still waiting are cancelled'],
  ['download OpenCode', 'install Eagle Eye'], ['free models', 'free version'], ['your own subscription', 'your own AI key'], ['OpenCode Go', 'Eagle Eye Pro'],
  ['Download', 'Install', 'getStarted'], ['Desktop, terminal or mobile.', 'Browser, terminal or mobile.'],
  ['Use free models', 'Use the free version'], ['OpenCode comes with a set of free models. No account needed.', 'Eagle Eye comes with the whole product, free to self-host. No account needed.'], ['Free models', 'Free version'],
  ['Add more models', 'Let us host it'], ["Bring your own subscription, or use OpenCode Go's curated models from $10/month.", "Bring your own AI key, and use Eagle Eye Pro's hosted app for $23/month."],
  ['Bring your own subscription', 'Bring your own key'], ['Use the subscriptions you already have.', 'Use the AI key you already have.'],
  ['Log in with ChatGPT Plus or Pro or GitHub Copilot. Or use an', 'Paste an Anthropic or OpenAI key. It works with every '], ['OpenCode subscription', 'Eagle Eye subscription'],
  ['MCP servers', 'connectors', 'tools'], [', hook into OpenCode with', ', hook into Eagle Eye with '], ['plugins', 'adapters'], ['skills', 'playbooks'],
  ['Anomaly', 'Utopia Models'], ['MIT licensed', 'Apache-2.0 licensed'],
  ['Everything you need for working with AI', 'Everything you need for networking with AI'],
  ['High-quality inference for frontier and open-weight models, low-cost subscriptions with generous limits, and the tools your team needs to manage spend and collaborate effectively.', 'One home for your leads and accounts, a low-cost subscription with no lead cap, and the tools your team needs to follow up and collaborate effectively.'],
  ['Press', 'Resource kit'], ['Models', 'Playbooks'], ['Enterprise', 'Full Service'],
];
export const tools = ['Gmail', 'Calendar', 'Contacts', 'LinkedIn', 'Upwork', 'Claude Code', 'CSV', 'JSON'];

// R9: planned today, shown with the "soon" tag.
export const soonModels = ['google', 'xai', 'deepseek', 'mistral', 'moonshotai', 'meta'];
export const soonTools = ['Slack', 'Notion', 'Linear', 'GitHub'];

// R9: the "Works with" strip.
export const worksWith = ['Anthropic', 'OpenAI', 'Google', 'LinkedIn'];

export const install = 'curl -fsSL eagleeye.sh/install | sh';

const repo = 'https://github.com/utopia-models/eagle-eye';
// R12, R12a, R12b.
export const links = {
  docs: '/docs',
  product: '/#products-track',
  data: '/open',
  console: 'https://app.eagleeye.sh/',
  playbooks: `${repo}/tree/main/library`,
  pricing: '/pricing',
  fullService: 'https://services.utopiamodels.ai/#eagle-eye',
  app: 'https://app.eagleeye.sh/',
  adapters: '/docs#adapters',
  selfHost: '/self-host',
  repo,
  licence: `${repo}/blob/main/LICENSE`,
  contributing: `${repo}/blob/main/CONTRIBUTING.md`,
  issues: `${repo}/issues`,
  changelog: `${repo}/blob/main/CHANGELOG.md`,
  utopia: 'https://utopiamodels.ai',
  resourceKit: 'https://github.com/utopia-models/resource-kit',
  brand: 'https://brand.utopiamodels.ai',
  legal: '/terms',
};
