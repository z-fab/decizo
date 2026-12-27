// The passages between stages: which exist, what each one needs and whose decision it is. This table is
// the only place with these rules; move, check and the board all read it.
import { astray, needsUser } from "./store.mjs";
import { openQuestions } from "./memory.mjs";
import { lastDecision, planBehind, planOpen, readDesign, readPlan } from "./docs.mjs";
import { cleanRef, deliveryOf, refProblem } from "./delivery.mjs";

export const OTHER_DESIGN = "the Design changed after it was shown: read the new one and decide again";
const need = (code, message) => ({ code, message });
const some = (list, n = 3) => `${list.slice(0, n).map((x) => `"${x.length > 70 ? `${x.slice(0, 69)}…` : x}"`).join(", ")}${list.length > n ? ` and ${list.length - n} more` : ""}`;

// The words of the user on a Design hold for the text they saw. Before 3.5 a card could be in ready with no
// record of it: there, being in ready was the record.
export function released(card, design) {
  const [seen, hash] = String(card.doc.data.design_ok || "").split(":");
  return hash ? hash === design.hash && Number(seen) >= lastDecision(card) : card.status === "ready";
}
const designGaps = (view) => inStep(view).filter((m) => ["no_design", "design_behind", "design_links"].includes(m.code));
// The Design can be shown to the user, who says if the Plan can be written.
export const designReady = (view) => !openQuestions(view.card).length && !designGaps(view).length;

// A card in ready with no record of the yes: the Design it has now is the one to compare with later.
export const unrecorded = (view) => view.card.status === "ready" && !view.card.doc.data.design_ok && !designGaps(view).length;

// What puts a card in ready, and keeps it there. An order of the user covers a Design they never said yes
// to; it does not cover one that changed after their yes, or running check would make a refused order pass.
export function complete(view, byUser = false) {
  const { card, design } = view;
  const out = definition(view);
  if ((byUser && !card.doc.data.design_ok) || released(card, design) || designGaps(view).length) return out;
  const why = card.doc.data.design_ok ? "the Design changed after the user let the Plan be written" : "the user has not said yet that the Plan can be written from this Design";
  return [...out, need("not_released", `${why}: sum up the Design, ask, and record the answer with decizo set ${card.id} --design-ok --user-said "..."`)];
}

// Everything a definition needs, all at once.
function definition({ repo, card, design, plan, input }) {
  const out = [];
  if (input?.design && input.design !== design.hash) out.push(need("other_design", OTHER_DESIGN));
  const open = openQuestions(card);
  if (open.length) out.push(need("open_questions", `${open.length} open question(s): ${some(open.map((q) => q.text))}`));
  out.push(...inStep({ repo, card, design, plan }));
  if (plan.exists) {
    if (!plan.goal) out.push(need("plan_goal", "the Plan has no Goal"));
    if (!plan.tasks.length) out.push(need("plan_tasks", "the Plan has no task"));
    if (!plan.tests.length && !plan.manual.length) out.push(need("plan_tests", "the Plan has no automated test (or, for work without code, a How to check section)"));
    if (!plan.tests.length && plan.manual.length && !plan.manualWhy) out.push(need("plan_manual", "How to check needs a line saying why there is no automated test"));
    if (hasPrototype(design) && !plan.screens.length) out.push(need("plan_screens", "the Design has a prototype, so the Plan needs a Screens section with one line per screen to compare"));
  }
  return out;
}

// The Design covers what was decided and the Plan follows it.
export function inStep({ card, design, plan }) {
  const out = [];
  if (!design.exists) out.push(need("no_design", "there is no Design (design.md)"));
  else {
    if (design.uncovered.length) out.push(need("design_behind", `the Design does not mention ${design.uncovered.length} decision(s): ${design.uncovered.slice(0, 5).map((d) => `^${d.id} ${d.text.slice(0, 50)}`).join("; ")}`));
    if (design.broken.length) out.push(need("design_links", `the Design points to files that do not exist: ${some(design.broken)}`));
  }
  if (!plan.exists) out.push(need("no_plan", "there is no Plan (plan.md)"));
  else {
    if (planBehind(card, plan)) out.push(need("plan_behind", `the Plan says it follows the decisions up to ${plan.seq || "none"} (plan_seq), and the last one is ${lastDecision(card)}: review it and update plan_seq`));
    if (plan.issues.length) out.push(need("plan_format", `the Plan has ${plan.issues.length} line(s) decizo cannot read: ${plan.issues.slice(0, 3).join("; ")}`));
  }
  return out;
}

const hasPrototype = (design) => {
  const s = design.sections.find((x) => x.key === "prototype");
  return Boolean(s) && design.links.some((l) => /\.(html?|png|jpe?g|webp|gif|svg)([?#]|$)/i.test(l.target));
};

function delivered({ repo, card, design, plan, input }) {
  const out = inStep({ repo, card, design, plan });
  const open = planOpen(plan);
  if (plan.exists && !plan.tasks.length) out.push(need("plan_tasks", "the Plan has no task"));
  if (plan.exists && !plan.checks.length) out.push(need("plan_tests", "the Plan has nothing that proves the delivery"));
  if (open.length) out.push(need("open_tasks", `${open.length} task(s) not finished: ${some(open.map((t) => t.text))}`));
  const failed = plan.checks.filter((c) => c.state === "failed");
  if (failed.length) out.push(need("failed_checks", `${failed.length} check(s) failed: ${some(failed.map((c) => c.text))}`));
  if (plan.exists && !plan.tryIt.length) out.push(need("no_try", "the Plan has no Try it section with the steps for the user to test"));
  if (input) {
    const ref = cleanRef(input.ref);
    const problem = ref ? refProblem(repo, ref) : "say what is delivered with --ref commit:<sha>, PR#<n>, tag:<name>, a URL or checkout";
    if (problem) out.push(need("delivery_ref", problem));
  }
  return out;
}

function approval({ repo, card, plan, input, files }) {
  const now = deliveryOf(repo, card, plan, { checkFiles: files !== false });
  const out = [];
  // An unread Plan has no pending item, and that is not the same as nothing pending.
  if (astray(card.files.plan)) out.push(need("plan_outside", "the Plan is a link to a file outside .decizo/ and cannot be read"));
  else if (!plan.exists) out.push(need("no_plan", "there is no Plan (plan.md), so nobody can say what has no proof: write it and deliver again"));
  if (!card.delivery) out.push(need("no_delivery", "the card has no delivery to approve: return it to building and deliver it"));
  if (now.changed) out.push(need("delivery_changed", `${now.changed} after the delivery ${now.id}: deliver it again (decizo move ${card.id} review --ref ...) and ask the user for a new approval`));
  const failed = now.pending.filter((p) => p.state === "failed");
  if (failed.length) out.push(need("failed_checks", `${failed.length} check(s) failed: ${some(failed.map((c) => c.text))}`));
  const names = now.pending.map((p) => p.text);
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) out.push(need("plan_format", `two items without proof have the same words ("${twice}"): tell them apart in the Plan and deliver again`));
  if (!input) return out;
  if (!input.delivery) out.push(need("which_delivery", `say which delivery the user approves: --delivery ${now.id}`));
  else if (input.delivery !== now.id) out.push(need("other_delivery", `the approval is for delivery ${input.delivery}, but the card now has ${now.id}. Show the user the new one and ask again`));
  const accepted = new Set(input.accept || []);
  const left = now.pending.filter((p) => p.state === "pending" && !accepted.has(p.text));
  if (left.length) out.push(need("unaccepted", `${left.length} item(s) have no proof and the user has to accept each one (--accept "<text>"): ${some(left.map((p) => p.text), 10)}`));
  const unknown = [...accepted].filter((a) => !now.pending.some((p) => p.text === a));
  if (unknown.length) out.push(need("unknown_accept", `not waiting for a proof: ${some(unknown)}`));
  return out;
}

function returned({ repo, card, plan, input }) {
  if (!input) return [];
  const out = (input.adjust || []).length ? [] : [need("adjust", "say what to adjust, one --adjust for each point")];
  const now = deliveryOf(repo, card, plan, { checkFiles: false });
  if (input.delivery && input.delivery !== now.id) out.push(need("other_delivery", `the adjustments are for delivery ${input.delivery}, but the card now has ${now.id}. Show the user the new one and ask again`));
  return out;
}

const reason = ({ input }) => (input && !String(input.note || "").trim() ? [need("reason", "say why with --note")] : []);
const summary = ({ card }) => (card.summary.trim() ? [] : [need("summary", "the card needs one line saying what it is about (--summary)")]);

// from, to, whose decision, what it needs.
export const PASSAGES = [
  { from: "idea", to: "shaping", by: "agent", needs: summary },
  { from: "shaping", to: "ready", by: "agent", needs: (view) => complete(view, view.actor?.by === "user") },
  { from: "shaping", to: "building", by: "user", needs: (view) => complete(view, true), approvesDesign: true },
  { from: "ready", to: "building", by: "user", needs: (view) => complete(view), approvesDesign: true },
  { from: "ready", to: "shaping", by: "agent", needs: reason },
  { from: "building", to: "shaping", by: "agent", needs: reason },
  { from: "building", to: "review", by: "agent", needs: delivered },
  // Delivering again: a proof was added or the delivered files changed while the user had not decided.
  { from: "review", to: "review", by: "agent", needs: delivered },
  { from: "review", to: "building", by: "user", needs: returned },
  { from: "review", to: "done", by: "user", needs: approval },
  { from: "*", to: "archived", by: "user", needs: reason },
  { from: "archived", to: "shaping", by: "user", needs: ({ card }) => ((card.doc.data.approved || card.log.some((e) => e.to === "done" || e.from === "done")) ? [need("was_done", "it was finished before it was archived, and a finished card does not reopen: create a card that follows it")] : []) },
];

export const passage = (from, to) => PASSAGES.find((p) => (p.from === from || (p.from === "*" && from !== to)) && p.to === to);
export const nextStages = (from) => PASSAGES.filter((p) => (p.from === from && p.to !== from) || (p.from === "*" && from !== "archived")).map((p) => p.to);
const FORWARD = { idea: "shaping", shaping: "ready", ready: "building", building: "review", review: "done" };

// files: false leaves the delivered files alone, for whoever cannot wait for Git.
export const load = (repo, card, read, { files = true } = {}) => ({ repo, card, files, design: readDesign(repo, card), plan: readPlan(card, read) });

function held(card, to) {
  const out = card.mergedInto ? [need("merged", `it was merged into "${card.mergedInto}"`)] : [];
  if (card.hold && to !== "archived") out.push(need("paused", `it is paused (${card.hold}): resume it first with decizo set ${card.id} --resume`));
  return out;
}

// The passage as asked (move and the board): everything that is missing, at once.
export function evaluate(view, to, input, actor) {
  const { card } = view;
  const rule = passage(card.status, to);
  if (card.status === to && !rule) return [need("same_stage", `it is already in ${to}`)];
  if (!rule) {
    return [need("no_passage", card.status === "done" ? "a finished card does not reopen: a new request is a new card that follows it (decizo new <id> --follows " + card.id + ")"
      : `there is no passage from ${card.status} to ${to}; from here it goes to ${nextStages(card.status).join(", ") || "none"}`)];
  }
  const out = held(card, to);
  if (rule.by === "user" && actor.by !== "user") out.push(need("user", needsUser(`Moving "${card.id}" to ${to}`)));
  return [...out, ...rule.needs({ ...view, input, actor })];
}

// The same rules before anyone asks: what the card still needs for its next stage. For a card in
// building this includes the delivery reference only when it is delivered.
export function missing(view) {
  const to = FORWARD[view.card.status];
  return to ? { to, by: passage(view.card.status, to).by, missing: [...held(view.card, to), ...passage(view.card.status, to).needs({ ...view, input: null })] } : { to: "", by: "", missing: [] };
}

const WHY = { not_released: "the Design changed", open_questions: "there is an open question", no_design: "the Design is not complete", design_behind: "the Design is not complete", design_links: "the Design is not complete" };
// The stage a card should be in by itself: ready when it is complete, shaping when it is not any more.
export function rightStage(view) {
  const { card } = view;
  if (card.mergedInto || !["shaping", "ready"].includes(card.status)) return null;
  const gaps = complete(view);
  if (card.status === "shaping") return gaps.length || card.hold ? null : { to: "ready", why: "the Design and the Plan are complete", short: "the Design and the Plan are complete" };
  return gaps.length ? { to: "shaping", why: gaps[0].message, short: WHY[gaps[0].code] || "the Plan is not complete" } : null;
}

// Points that do not stop anything.
export function notices({ card, design, plan }) {
  const out = [];
  if (["shaping", "ready", "building", "review"].includes(card.stage) && design.exists) {
    const absent = [["overview", "an overview"], ["how", "how it works"], ["out", "what is out of scope"]].filter(([key]) => !design.sections.some((s) => s.key === key));
    if (absent.length && !design.seq) out.push(need("design_sections", `the Design has no section for ${absent.map((a) => a[1]).join(", ")}`));
    const [seen, hash] = String(card.doc.data.design_ok || "").split(":");
    // With a newer decision the text had to change, and the words of the user are in that decision.
    if (["building", "review"].includes(card.stage) && hash && hash !== design.hash && Number(seen) === lastDecision(card)) out.push(need("design_edited", "the Design text changed after the user approved it, with no new decision"));
  }
  if (card.stage === "review" && design.uncovered.length) out.push(need("after_delivery", `${design.uncovered.length} decision(s) made after this delivery are not in it: ${design.uncovered.slice(0, 3).map((d) => `^${d.id}`).join(", ")}`));
  if (plan.exists && ["building", "review"].includes(card.stage)) {
    const open = plan.checks.filter((c) => c.state === "pending");
    if (open.length) out.push(need("no_proof", `${open.length} item(s) without proof: ${some(open.map((c) => c.text))}`));
  }
  return out;
}

export const designOk = (card, design) => `${lastDecision(card)}:${design.hash}`;
