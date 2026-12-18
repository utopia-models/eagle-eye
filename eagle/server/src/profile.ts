// A workspace's fit inputs come from the person who owns it (a resume, or a description of the service), never from the operator's own config.
// Rule-based, no model call: a role and skill dictionary, so profile building costs nothing per user (fleet#8893 step 3; axis-06).
export type Profile = { roles: string[]; skills: string[]; keywords: string[]; locations: string[]; remoteOnly: boolean; minHourly: number | null; source: "resume" | "description" | "manual" };

const ROLE_WORDS = ["software engineer", "backend engineer", "back-end engineer", "frontend engineer", "front-end engineer", "full stack", "full-stack", "fullstack", "devops", "site reliability", "sre",
  "platform engineer", "data engineer", "data scientist", "data analyst", "machine learning", "ml engineer", "ai engineer", "mobile engineer", "ios developer", "android developer", "react developer",
  "security engineer", "qa engineer", "solutions engineer", "product manager", "product designer", "ux designer", "ui designer", "designer", "technical writer", "account executive", "sales development",
  "customer success", "marketing manager", "growth marketer", "content writer", "copywriter", "recruiter", "operations manager", "project manager", "business analyst", "accountant", "engineering manager"];
const SKILLS = ["javascript", "typescript", "python", "java", "kotlin", "swift", "go", "golang", "rust", "ruby", "rails", "php", "laravel", "c#", ".net", "c++", "scala", "elixir", "react", "react native", "next.js", "nextjs",
  "vue", "angular", "svelte", "node", "node.js", "express", "django", "flask", "fastapi", "spring", "graphql", "rest", "sql", "postgres", "postgresql", "mysql", "mongodb", "redis", "kafka", "elasticsearch",
  "aws", "gcp", "azure", "docker", "kubernetes", "terraform", "ci/cd", "linux", "llm", "openai", "langchain", "rag", "pytorch", "tensorflow", "pandas", "spark", "airflow", "dbt", "snowflake", "tableau",
  "figma", "sketch", "stripe", "shopify", "wordpress", "salesforce", "hubspot", "seo", "copywriting", "excel", "quickbooks", "zapier", "n8n", "automation", "playwright", "selenium", "cypress", "swiftui", "flutter", "firebase"];
const LOC = ["remote", "united states", "usa", "us-only", "europe", "emea", "uk", "canada", "worldwide", "anywhere", "apac", "india", "latam", "egypt"];

/** The chips Settings offers (the same dictionaries the resume reader uses). Roles are the software and AI engineering ones: the pipeline builds for nothing else. */
export const ENGINEERING_ROLES = ROLE_WORDS.filter(r => /engineer|developer|devops|sre|full.?stack|machine learning|data scientist/.test(r) && !/solutions|security|qa |manager/.test(r));
export const SKILL_WORDS = SKILLS;
export const LOCATION_WORDS = LOC;

const norm = (s: string) => s.toLowerCase().replace(/[‐-―]/g, "-");
const has = (hay: string, w: string) => new RegExp(`(^|[^a-z0-9+#.])${w.replace(/[.+*?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9+#]|$)`).test(hay);

/** Pull roles, skills and locations out of free text (a pasted resume, a text/markdown file, or a one-paragraph description of the service). */
export function extractProfile(text: string, source: Profile["source"] = "resume"): Profile {
  const t = norm(text.slice(0, 60_000));
  const head = norm(text.split("\n").slice(0, 8).join(" "));
  const roles = ROLE_WORDS.filter(r => has(t, r)).sort((a, b) => Number(has(head, b)) - Number(has(head, a))).slice(0, 6);
  const skills = SKILLS.filter(sk => has(t, sk));
  const loc = LOC.filter(l => has(t, l));
  const rate = /\$\s?(\d{2,3})\s?(?:\/|per)\s?(?:h|hr|hour)/i.exec(text);
  return { roles, skills, keywords: [], locations: loc, remoteOnly: false, minHourly: rate ? Number(rate[1]) : null, source };
}

export type Posting = { title: string; company: string; location?: string | null; remote?: boolean | null; description?: string | null; tags?: string[]; salary?: string | null };

/** 0..100 fit of one posting for one profile, with the one-line reason the lead row shows. Deterministic; no model. */
export function scoreFit(p: Profile, j: Posting): { fit: number; reason: string } | null {
  const title = norm(j.title), body = norm(`${j.description ?? ""} ${(j.tags ?? []).join(" ")}`).slice(0, 8000);
  const wanted = [...p.roles, ...p.keywords.map(norm)];
  const roleHit = wanted.find(r => has(title, r) || (/ engineer$/.test(r) && has(title, r.replace(/ engineer$/, " developer"))) || (/ developer$/.test(r) && has(title, r.replace(/ developer$/, " engineer"))));
  const skillHits = p.skills.filter(sk => has(title, sk) || has(body, sk));
  if (!wanted.length && !p.skills.length) return null;
  if (!roleHit && skillHits.length < 2) return null;
  let fit = 20 + (roleHit ? 40 : 0) + Math.min(30, skillHits.length * 8);
  const loc = norm(j.location ?? "");
  const isRemote = j.remote === true || has(loc, "remote") || has(loc, "worldwide") || has(loc, "anywhere") || has(norm(j.title), "remote");
  if (p.remoteOnly && !isRemote) return null;
  if (isRemote) fit += 8;
  else if (p.locations.some(l => l && has(loc, l))) fit += 6;
  if (/\b(intern|internship|unpaid)\b/.test(title)) return null;
  fit = Math.max(0, Math.min(100, fit));
  const bits = [roleHit ? `role: ${roleHit}` : "", skillHits.length ? `skills: ${skillHits.slice(0, 4).join(", ")}` : "", isRemote ? "remote" : ""].filter(Boolean);
  return { fit, reason: "Fits: " + bits.join(" · ") };
}
