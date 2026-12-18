// The paid product's routes beyond sign-in and the Leads list (fleet#8893 steps 3 to 6): onboarding, plan and credits, settings, the customer's model key, "book a call".
import type { Hono } from "hono";
import { withWorkspace, asApp, HttpError } from "./db.ts";
import { readWorkspace } from "./app.ts";
import { signedInEmail } from "./identity.ts";
import { entitlements } from "./entitlements.ts";
import { extractProfile, type Profile } from "./profile.ts";
import { matchWorkspace } from "./feeds.ts";
import { seal, open, vault } from "./secrets.ts";
import { checkout, portal, verifyWebhook, applyEvent, webhookSecret, PACKS, LIVE, PRO, PRO_YEARLY } from "./billing.ts";
import { TYPES, callLink, origin, settingsOf, put } from "./product.ts";
import { scoreFit } from "./profile.ts";
import { sourcesRoutes, profileRoutes } from "./sources_routes.ts";
import { isPaused } from "./sources.ts";

export async function parseResume(body: ArrayBuffer, type: string): Promise<string> {
  if (/pdf/i.test(type)) {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(body));
    const { text } = await extractText(pdf, { mergePages: true });
    return String(text);
  }
  return new TextDecoder().decode(body);
}

/** Job links and the text around them in an Upwork alert email (the user's own mail). Pure text parsing: nothing is fetched. */
export function parseUpworkAlert(text: string): { url: string; title: string; budget: string | null; text: string }[] {
  const seen = new Set<string>(), out: { url: string; title: string; budget: string | null; text: string }[] = [];
  const re = /https?:\/\/(?:www\.)?upwork\.com\/(?:jobs|freelancers\/[^\s\/]+\/jobs)\/[^\s<>")\]]*?~0?[0-9a-f]{10,}[^\s<>")\]]*/gi;
  for (const m of text.matchAll(re)) {
    const url = m[0].replace(/[?&](?:referrer_url_path|utm_[a-z]+)=[^&\s]*/g, "").replace(/[.,;]+$/, "");
    const key = (url.match(/~0?[0-9a-f]{10,}/i) ?? [url])[0].toLowerCase();
    if (seen.has(key)) continue; seen.add(key);
    const before = text.slice(Math.max(0, m.index! - 400), m.index!).split(/\n+/).map(x => x.trim()).filter(Boolean);
    const title = (before.reverse().find(l => l.length > 8 && l.length < 140 && !/^https?:/.test(l) && !/view job|apply|unsubscribe/i.test(l)) ?? "Upwork job").replace(/^[-*#>\s]+/, "");
    const after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 600);
    out.push({ url, title, budget: (after.match(/\$\s?\d[\d,]*(?:\.\d+)?(?:\s?[-–]\s?\$?\d[\d,]*)?(?:\s?\/\s?hr)?/) ?? [null])[0], text: after.replace(/\s+/g, " ").trim() });
  }
  return out;
}

export function productExtraRoutes(app: Hono<any>) {
  sourcesRoutes(app); profileRoutes(app);
  // ---- first-run onboarding: lead types + a resume or a description -> a profile -> real leads from the shared feed
  app.post("/api/onboarding/resume", async c => {   // a raw file body (pdf, txt, md) -> text
    await readWorkspace(c);
    const buf = await c.req.arrayBuffer();
    if (buf.byteLength > 5_000_000) throw new HttpError(413, "resume too large (5 MB)");
    const text = await parseResume(buf, c.req.header("content-type") || "").catch(() => { throw new HttpError(400, "could not read that file; paste the text instead"); });
    return c.json({ text: text.slice(0, 60_000), profile: extractProfile(text, "resume") });
  });
  app.post("/api/onboarding", async c => {
    const { ws } = await readWorkspace(c);
    const b: any = await c.req.json().catch(() => ({}));
    const types = (Array.isArray(b.leadTypes) ? b.leadTypes : []).filter((t: any) => TYPES.includes(t));
    if (!types.length) throw new HttpError(400, "pick at least one lead type");
    const ent = await entitlements(ws);
    if (types.length > ent.limits.leadTypes) throw new HttpError(402, `${ent.plan === "free" ? "The Free plan includes" : "Your plan includes"} ${ent.limits.leadTypes} lead type${ent.limits.leadTypes > 1 ? "s" : ""}`, { upgrade: true });
    const text = String(b.resumeText || b.description || "").slice(0, 60_000);
    const base = text.trim() ? extractProfile(text, b.resumeText ? "resume" : "description") : { roles: [], skills: [], keywords: [], locations: [], remoteOnly: false, minHourly: null, source: "manual" as const };
    const extra = (Array.isArray(b.roles) ? b.roles : String(b.roles || "").split(",")).map((x: any) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 10);
    const profile: Profile = { ...base, keywords: [...new Set([...base.keywords, ...extra])], remoteOnly: !!b.remoteOnly, minHourly: Number(b.minHourly) || base.minHourly };
    if (!profile.roles.length && !profile.keywords.length && !profile.skills.length) throw new HttpError(400, "add a resume, a description, or at least one role to look for");
    await put(ws, "profile", profile); await put(ws, "lead_types", { types }); await put(ws, "onboarding", { done: true, at: new Date().toISOString() });
    const t0 = Date.now(), m = await matchWorkspace(ws, { limit: 60 });
    return c.json({ profile, added: m.added, note: m.skipped, ms: Date.now() - t0 });
  });
  app.post("/api/onboarding/refresh", async c => { const { ws } = await readWorkspace(c); return c.json(await matchWorkspace(ws, { limit: 60 })); });

  // ---- Upwork alerts: the user's OWN alert email (pasted, or forwarded by a mail rule) becomes scored leads. No login, no request to upwork.com, no bidding.
  app.post("/api/inbound/upwork-alert", async c => {
    const { ws } = await readWorkspace(c);
    const text = String(((await c.req.json().catch(() => ({}))) as any).text || "").slice(0, 200_000);
    if (await isPaused(ws, "upwork")) return c.json({ found: 0, added: 0, paused: true, note: "Freelance marketplaces are paused for this workspace" });   // a paused family writes no new lead
    const profile = (await settingsOf(ws)).profile as Profile | undefined;
    const jobs = parseUpworkAlert(text);
    if (!jobs.length) throw new HttpError(400, "no Upwork job links found in that email");
    const out = await withWorkspace(ws, async tx => {
      const ls = (await tx.query("select id from lead_sources where key = 'upwork' and deleted_at is null")).rows[0];
      if (!ls) throw new HttpError(400, "turn on the Upwork alerts lead type first");
      let added = 0;
      for (const j of jobs) {
        const s = profile ? scoreFit(profile, { title: j.title, company: "Upwork client", description: j.text }) : null;
        const r = await tx.query(`insert into leads (workspace_id, lead_source_id, lead_source, external_id, target, signal, signal_at, fit, lane, source, details, created_by)
          values ($1,$2,'upwork',$3,$4,$5,now(),$6,'upwork','upwork',$7::jsonb,'{"source":"MANUAL","name":"pasted-alert"}'::jsonb) on conflict do nothing returning id`,
          [ws, ls.id, j.url, "Upwork client", j.title, s?.fit ?? null, JSON.stringify({ feed: "alert-mail", url: j.url, comp: j.budget, reason: s?.reason ?? "", desc: j.text.slice(0, 600) })]);
        added += r.rowCount ?? 0;
      }
      return { found: jobs.length, added };
    });
    return c.json(out);
  });

  // ---- plan, credits, checkout, portal, webhook
  app.get("/api/billing/entitlements", async c => c.json(await entitlements((await readWorkspace(c)).ws)));
  app.post("/api/billing/checkout", async c => {
    const { ws } = await readWorkspace(c); const email = await signedInEmail(c);
    if (!email) throw new HttpError(401, "sign in first");
    const b: any = await c.req.json().catch(() => ({}));
    return c.json(await checkout(ws, email, String(b.what || "pro"), origin(c)));
  });
  app.post("/api/billing/portal", async c => { const { ws } = await readWorkspace(c); return c.json(await portal(ws, await signedInEmail(c), origin(c))); });
  app.get("/api/billing/packs", c => c.json({ live: LIVE, packs: Object.entries(PACKS).map(([k, p]) => ({ id: k, credits: p.credits, dollars: p.cents / 100 })), pro: { dollars: PRO.cents / 100, yearlyDollars: PRO_YEARLY.cents / 100, trialDays: 14 } }));
  app.post("/api/stripe/webhook", async c => {   // public: the signature is the credential
    const raw = await c.req.text(); const sec = await webhookSecret();
    if (!sec || !verifyWebhook(raw, c.req.header("stripe-signature") || "", sec)) throw new HttpError(400, "bad signature");
    return c.json({ ok: true, did: await applyEvent(JSON.parse(raw)) });
  });

  // ---- settings: the customer's own model key (sealed), "book a call"
  app.get("/api/settings/model-key", async c => {
    const { ws } = await readWorkspace(c);
    const r = (await withWorkspace(ws, tx => tx.query("select provider, last4, created_at from workspace_secrets where name = 'model_key'"))).rows[0];
    return c.json(r ? { set: true, provider: r.provider, last4: r.last4, since: r.created_at } : { set: false });
  });
  app.put("/api/settings/model-key", async c => {
    const { ws } = await readWorkspace(c);
    const k = String(((await c.req.json().catch(() => ({}))) as any).key || "").trim();
    const provider = k.startsWith("sk-ant-") ? "anthropic" : /^sk-[A-Za-z0-9_-]{20,}/.test(k) ? "openai" : "";
    if (!provider) throw new HttpError(400, "that does not look like an Anthropic (sk-ant-...) or OpenAI (sk-...) key");
    const s = await seal(k);
    await withWorkspace(ws, tx => tx.query(`insert into workspace_secrets (workspace_id, name, provider, ciphertext, iv, tag, last4) values ($1,'model_key',$2,$3,$4,$5,$6)
      on conflict (workspace_id, name) do update set provider = excluded.provider, ciphertext = excluded.ciphertext, iv = excluded.iv, tag = excluded.tag, last4 = excluded.last4, created_at = now()`, [ws, provider, s.ciphertext, s.iv, s.tag, s.last4]));
    return c.json({ set: true, provider, last4: s.last4 });
  });
  app.delete("/api/settings/model-key", async c => { const { ws } = await readWorkspace(c); await withWorkspace(ws, tx => tx.query("delete from workspace_secrets where name = 'model_key'")); return c.json({ set: false }); });
  app.get("/api/call-link", c => c.json({ url: callLink(c.req.query("src") || "app") }));

  // ---- AI features run on the customer's own key, or on credits they bought (never on the fleet's subscriptions)
  app.post("/api/ai/draft", async c => {
    const { ws } = await readWorkspace(c);
    const b: any = await c.req.json().catch(() => ({}));
    const lead = (await withWorkspace(ws, tx => tx.query("select target, signal, details from leads where id = $1 and deleted_at is null", [String(b.leadId || "")]))).rows[0];
    if (!lead) throw new HttpError(404, "no such lead");
    const sec = (await withWorkspace(ws, tx => tx.query("select provider, ciphertext, iv, tag from workspace_secrets where name = 'model_key'"))).rows[0];
    if (!sec) throw new HttpError(402, "AI drafts run on your own Anthropic or OpenAI key. Add it under Settings, Your model key, then click AI draft again.", { needs: "key" });
    const profile = (await settingsOf(ws)).profile as Profile | undefined;
    const prompt = `Write a short, professional first-touch email (under 110 words, no hype, no placeholders left in) from a job seeker or freelancer to the hiring team at ${lead.target} about "${lead.signal}". The sender's background: roles ${(profile?.roles ?? []).join(", ") || "n/a"}; skills ${(profile?.skills ?? []).slice(0, 8).join(", ") || "n/a"}. Posting details: ${String(lead.details?.desc ?? "").slice(0, 500)}. Output the subject line then the body only.`;
    const key = await open(sec), provider = sec.provider;
    const out = provider === "anthropic"
      ? await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 400, messages: [{ role: "user", content: prompt }] }), signal: AbortSignal.timeout(60000) })
      : await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
          body: JSON.stringify({ model: "gpt-4o-mini", max_tokens: 400, messages: [{ role: "user", content: prompt }] }), signal: AbortSignal.timeout(60000) });
    const j: any = await out.json().catch(() => ({}));
    if (!out.ok) throw new HttpError(502, `your model provider refused the request: ${j?.error?.message ?? out.status}`);
    return c.json({ draft: provider === "anthropic" ? j.content?.[0]?.text : j.choices?.[0]?.message?.content, paidWith: "your key" });
  });

}
