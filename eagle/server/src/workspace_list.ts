// Which workspaces a signed-in member's switcher lists (the owner 12-13: "there's this component that has the owner, Osman Khalid, Harbor Sales Demo.
// Like, why do I have this in my own Eagle Eye?"). Rule, tested in test/workspace_list_1213.test.ts:
//   1. a demo or sample workspace (workspaces.is_demo, e.g. "Harbor Sales (demo)") is never in a signed-in member's list: it is made-up data for
//      anonymous visitors of the public app only (/api/me with no identity still answers the open demo workspace);
//   2. only workspaces the person is a member of (ee_member_workspaces) are listed, the owner's own first.
// The UI hides the switcher on the person's own workspace (eagle/ui/static/opt/shared.js EE.switcher), so the owner's own view shows no other person's
// rows and no demo; a real tenant he serves (Osman Khalid's job search) stays reachable by its own link (?tenant=<slug>).
export type Ws = { slug: string; name: string };

export function memberList(rows: Ws[], demo: Ws[], owner: string): Ws[] {
  const isDemo = new Set(demo.map(d => d.slug));
  return rows.filter(r => !isDemo.has(r.slug)).map(r => ({ slug: r.slug, name: r.name }))
    .sort((a, b) => Number(b.slug === owner) - Number(a.slug === owner));
}
