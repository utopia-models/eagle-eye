// THE ONE STATE of a hunt (the owner 12-01; Travis's Eagle Eye study RC1): ONE pure function turns a hunt's recorded facts into {state, steps, claim}.
// The list filter (feed.ts stateFor), the state chip, the timeline (v2.ts), the video pill and the page rail all read this result, so they cannot disagree
// (ui-contract rule 5). Four steps, Posted, Built, Recorded, Sent, each with a REAL time or pending (never "time not recorded"). The text proposal's time is a note on
// Posted; "queued in Eagle Live #n" is a note on Recorded until the take lands. An AI-voiced video is NOT Recorded (the owner 12-04 reversed his 12-01 call: Recorded holds only his own takes). Sent = the VSL went on the proposal (a text-only proposal is the note on Posted, not Sent).

export type StateKey = "posted" | "building" | "recorded" | "sent";
export type Facts = {
  postedAt: string | null;
  textAt?: string | null;        // proposal_sent fact without video (the text-first proposal)
  trkSentAt?: string | null;     // the proposal tracker's send time (the text, when the video came later)
  trkVsl?: boolean;              // the tracker says a video went with it
  vslAt?: string | null;         // video_attached / proposal_sent with video
  builtAt?: string | null;       // one_shot_built / ready_at / ready stage
  recordedAt?: string | null;    // vsl_recorded fact: a take by the owner
  renderedAt?: string | null;    // render_done / AI intro render: the AI-voiced video exists
  videoAt?: string | null;       // when the playable video file was finished: it IS the Recorded time when no render or take fact carries one (fleet#2022: every finished VSL is a Recorded row)
  hasVideo?: boolean;            // a playable video file exists for the row; false = Recorded cannot be claimed from a render fact alone (rule 5: Recorded plays)
  videoless?: boolean;           // a lane that sends no video (cold apps: the application + resume only, the owner 12-02): its Sent never implies Recorded
  started?: boolean;             // a build stage, a build start, a package
  bad?: boolean; badReason?: string | null;
  notSentWhy?: string | null;    // UTO-16805: the sender's last skip reason (timeline step "skipped": aged out, page unread, fit): an unsent lead the sender passed over is Not sent + why, never Building
  stoppedAt?: string | null; stopReason?: string | null;   // UTO-16974: oneshot_jobs.stopped_at / stop_reason (a built-then-stopped lead is Stopped + why, never Building with no reason)
  claim?: { place?: number | null; phase?: string | null; recorded?: boolean; slug?: string | null } | null;
  queuedAt?: string | null;      // when the script reached the Eagle Live queue
  sbOrderAt?: string | null;     // founder email ordered from SalesBlaster, not yet sent
  ledgerSentAt?: string | null;  // UTO-13568: the send ledger's own line (upwork-send.jsonl sent:true, tenant_mail/sent.jsonl send): the latest real event, so the row is Sent
  extra?: { auto_intro?: boolean; render_s?: number | null; proposal_id?: string | null };
};
export type Step = { key: "posted" | "built" | "recorded" | "sent"; label: string; at: string | null; state: "done" | "running" | "pending" | "failed" | "unknown"; why?: string | null;
  note?: string | null; auto_intro?: boolean; render_s?: number | null; proposal_id?: string | null; text_at?: string | null; queued_at?: string | null };
export type Claim = { claimed: boolean; place: number | null; phase: string | null; recorded: boolean };
// The row's video pill (UTO-4758, study fix A): read from the same state, never re-derived in the client, so it is Sent/Recorded exactly when the chip is;
// before that it is the claim's phase (claimed while the script builds, then record), else Script ready once Built, else No script yet.
export type VideoKey = "none" | "script" | "claimed" | "record" | "recorded" | "sent";
export type Video = { key: VideoKey; label: string; at: string | null };
export type HuntStateOut = { state: { key: StateKey; label: string; why: string | null }; steps: Step[]; claim: Claim; video: Video; built_at: string | null; sent_at: string | null };
const VLABEL: Record<VideoKey, string> = { none: "No script yet", script: "Script ready", claimed: "Claimed", record: "Record", recorded: "Recorded", sent: "Sent" };

const LABEL = { sent: "Sent", recorded: "Building", building: "Building", posted: "Posted" } as const;   // fleet#10562: a video is never a status; the internal key stays for the review queue
const ms = (t?: string | null) => t ? Date.parse(t) : NaN;
const first = (...a: (string | null | undefined)[]) => a.find(x => !!x && !isNaN(ms(x))) ?? null;

export function huntState(f: Facts): HuntStateOut {
  const videoSentAt = first(f.vslAt, f.trkVsl ? f.trkSentAt : null);
  // the text proposal: its own fact; else the tracker's send when the video came after it (the edit) or never went with it
  const textAt = first(f.textAt, f.trkSentAt && (!f.trkVsl || (f.vslAt && ms(f.vslAt) - ms(f.trkSentAt) > 30e3)) ? f.trkSentAt : null);
  // ONE send state (the owner 12-07, job 7746): a proposal that went out, with or without a video, is Sent: the same fact the job page's Job block reads (a text-only send was
  // "Building" in the header while the block said Sent). The video's own send time stays separate, so Recorded still means a take the owner recorded.
  // UTO-13568 (the owner 12-11: "the state needs to reflect the new set of timelines"): the send ledger is the timeline's own send fact (timeline.ts reads the same line);
  // a row the ledger marks sent is Sent even when no DB fact or tracker row carries the send (#2085 #9397 #3593 showed Building).
  const sentAt = first(videoSentAt, textAt, f.ledgerSentAt);
  // a sent video existed before it was sent; a Recorded row must play (ui-contract rule 5), so with no video file it is not Recorded yet
  // the owner 12-04: Recorded = a video the owner recorded. An AI-voiced render or an AI preview (renderedAt, auto_intro) is Building, not Recorded; a Sent row keeps its Recorded time.
  const recordedAt = first(f.videoless ? null : videoSentAt, ...(f.hasVideo === false ? [] : [f.recordedAt, f.hasVideo && !f.extra?.auto_intro ? f.videoAt : null]));
  // UTO-16974 cause 4: a later rebuild stamps Built after the send; the first time the page answered 200 (the send) is when it was built
  const builtAt = first(f.builtAt && sentAt && ms(f.builtAt) > ms(sentAt) ? sentAt : f.builtAt);
  const claimed = !!f.claim;
  const place = f.claim?.place ?? null;
  let key: StateKey, why: string | null = null, stopped = false;
  if (sentAt) key = "sent";
  else if (recordedAt) key = "recorded";
  else if (f.stopReason || f.stoppedAt) { key = "building"; why = f.stopReason || "stopped, no reason recorded"; stopped = true; }
  else if (f.bad && !builtAt) { key = "building"; why = f.badReason || "no reason recorded"; }
  else if (builtAt || f.started || claimed) key = "building";
  else key = "posted";
  let notSent = false;
  if (!stopped && key !== "sent" && key !== "recorded" && f.notSentWhy && !why) { why = f.notSentWhy; notSent = true; }
  const stepBuilt: Step = { key: "built", label: "Built", at: builtAt, state: builtAt ? "done" : key === "building" && why && !notSent ? "failed" : key === "building" ? "running" : "pending", why };
  const queued = claimed && !f.recordedAt && !f.claim?.recorded ? `queued in Eagle Live${place ? " #" + place : ""}` : null;
  const steps: Step[] = [
    { key: "posted", label: "Posted", at: f.postedAt, state: f.postedAt ? "done" : "unknown", text_at: textAt, note: textAt ? "text proposal sent" : null },
    stepBuilt,
    { key: "recorded", label: "Recorded", at: recordedAt, state: recordedAt ? "done" : "pending", queued_at: first(f.queuedAt, queued ? f.builtAt : null),   // UTO-6518: the queue time stays on the step after the take lands (a Sent row still shows when its script was queued in Eagle Live)
      note: queued,
      auto_intro: !!f.extra?.auto_intro, render_s: f.extra?.render_s ?? null },
    { key: "sent", label: !sentAt && f.sbOrderAt ? "Scheduled" : "Sent", at: sentAt ?? f.sbOrderAt ?? null, state: sentAt ? "done" : f.sbOrderAt ? "running" : "pending", proposal_id: f.extra?.proposal_id ?? null },
  ];
  const vkey: VideoKey = videoSentAt ? "sent" : recordedAt ? "recorded"
    : claimed ? (f.claim?.phase === "not_ready" ? "claimed" : "record") : builtAt ? "script" : "none";
  const video: Video = { key: vkey, label: VLABEL[vkey], at: vkey === "sent" ? videoSentAt : vkey === "recorded" ? recordedAt : null };
  return { state: { key, label: stopped ? "Stopped" : notSent ? "Not sent" : LABEL[key], why }, steps, claim: { claimed, place, phase: f.claim?.phase ?? null, recorded: !!f.claim?.recorded }, video, built_at: builtAt, sent_at: sentAt };
}
