// The account page shows, per channel, the date its history starts (design 7.9: `history_from` of inbound/crm/connectors.yaml), so a short
// WhatsApp history reads "since 11-28" and not "nothing happened". The registry is the one list of channels (nobody keeps a second);
// this reads it as text (no YAML library in this package): one `- channel:` block per connector, flat scalar fields.
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type ChannelHistory = { name: string; channel: string; from: string | null; since: string; expected: boolean };

const candidates = () => [process.env.FLEET_CONNECTORS, fileURLToPath(new URL("../../../inbound/crm/connectors.yaml", import.meta.url)), "/opt/eagle-eye/inbound/crm/connectors.yaml"];

/** "2026-11-28" -> "since 11-28"; an unknown start is "history start not known yet" (never a guessed date). */
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "since 11-28" in the current year; any other year shows it ("since Jul 2024"), so an old start never reads as this year's. */
export const sinceLabel = (from: string | null, now: Date = new Date()) => {
  if (!from) return "history start not known yet";
  const y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
  return Number.isFinite(y) && y !== now.getUTCFullYear() && m >= 1 && m <= 12 ? `since ${MON[m - 1]} ${y}` : "since " + from.slice(5, 10);
};

export function parseConnectors(text: string): ChannelHistory[] {
  const out: ChannelHistory[] = [];
  for (const block of text.split(/^- (?=channel:)/m).slice(1)) {
    const field = (k: string) => (block.match(new RegExp(`^(?:  )?${k}:[ \\t]*["']?([^"'#\\n]*?)["']?[ \\t]*(?:#.*)?$`, "m"))?.[1] ?? "").trim() || null;
    const channel = field("channel"), name = field("name");
    if (!channel || !name) continue;
    const from = field("history_from"), date = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null;
    out.push({ name, channel, from: date, since: sinceLabel(date), expected: field("expected") !== "false" });
  }
  return out;
}

/** Every connector with the date its history starts; [] when the registry is not readable (the page then says so, it never invents dates). */
export function channelHistory(file?: string): ChannelHistory[] {
  const f = [file, ...candidates()].find(x => x && existsSync(x));
  if (!f) return [];
  try { return parseConnectors(readFileSync(f, "utf8")); } catch { return []; }
}
