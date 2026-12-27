import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readCard, STAGES } from "../lib/store.mjs";
import { decisionsOf } from "../lib/memory.mjs";
import { readPlan } from "../lib/docs.mjs";
import { load, notices, PASSAGES } from "../lib/gates.mjs";
import { answer, ask, createCard, markStep, moveCard, note, setCard, settleCard } from "../lib/actions.mjs";
import { checkAll, checkCard } from "../lib/check.mjs";
import { bytes, commit, gitIn, putCard, tempRepo } from "./helpers.mjs";

const OK = { userSaid: "pode" };
const DECISION = '## Decisions\n- 2026-01-02: [decision] One. (user, chat "1") ^aaaa #s1';
const DESIGN = "One ^aaaa.\n\n## Overview\nx\n\n## How it works\nx\n\n## Out of scope\nx\n";
const plan = ({ task = " ", proof = "", extra = "", tryIt = "## Try it\n- Open it\n" } = {}) => `---\nplan_seq: 1\n---\n## Goal\nGo\n\n## Tasks\n- [${task}] Do it\n\n## Tests\n- [${proof ? "x" : " "}] It works${proof ? ` — evidence: ${proof}` : ""}\n${extra}\n${tryIt}`;
const READY = { body: DECISION, design: DESIGN, plan: plan() };
const DONE_WORK = { body: DECISION, design: DESIGN, plan: plan({ task: "x", proof: "npm test → 1 ok" }) };
const codes = (fn) => {
  try {
    fn();
  } catch (e) {
    if (!e.missing) throw e;
    return e.missing.map((m) => m.code).sort();
  }
  return [];
};
const status = (repo, id) => readCard(repo, id).status;
const file = (repo, id, name) => path.join(repo, ".decizo/cards", id, name);
function deliver(repo, id = "a", more = {}) {
  putCard(repo, id, { status: "building", ...DONE_WORK, ...more });
  return moveCard(repo, { id, to: "review", ref: `commit:${commit(repo)}` });
}

// One accepted and one refused case for each line of the table.
const CASES = {
  "idea>shaping": [{}, {}, { fields: { summary: "" } }, {}, ["summary"]],
  "shaping>ready": [READY, OK, { body: DECISION }, OK, ["no_design", "no_plan"]],
  "shaping>building": [READY, OK, READY, {}, ["user"]],
  "ready>building": [READY, OK, { ...READY, plan: plan().replace("plan_seq: 1", "plan_seq: 0") }, OK, ["plan_behind"]],
  "ready>shaping": [READY, { note: "rethink" }, READY, {}, ["reason"]],
  "building>shaping": [READY, { note: "it does not work" }, READY, {}, ["reason"]],
  "building>review": [DONE_WORK, { ref: "HEAD" }, READY, { ref: "HEAD" }, ["open_tasks"]],
  "review>review": [DONE_WORK, { ref: "HEAD" }, DONE_WORK, {}, ["delivery_ref"]],
  "review>building": [DONE_WORK, { ...OK, adjust: ["Bigger text"] }, DONE_WORK, OK, ["adjust"]],
  "review>done": [{ ...DONE_WORK, fields: { delivery: "PR#1" } }, { ...OK, delivery: "NOW" }, DONE_WORK, { ...OK, delivery: "NOW" }, ["no_delivery"]],
  "*>archived": [{}, { ...OK, note: "no longer needed" }, {}, { note: "x" }, ["user"]],
  "archived>shaping": [{}, OK, { body: "## Log\n- 2026-01-02: review -> done by=user via=chat \"ok\"" }, OK, ["was_done"]],
};

test("every passage of the table has an accepted and a refused case", (t) => {
  assert.deepEqual(Object.keys(CASES).sort(), PASSAGES.map((p) => `${p.from}>${p.to}`).sort());
  for (const [key, [goodCard, goodInput, badCard, badInput, why]] of Object.entries(CASES)) {
    const repo = tempRepo(t, { git: true });
    const [from, to] = key.replace("*", "idea").split(">");
    const run = (id, card, input) => {
      putCard(repo, id, { status: from, ...card });
      const sha = commit(repo);
      const args = { ...input, id, to };
      if (args.ref === "HEAD") args.ref = `commit:${sha}`;
      if (args.delivery === "NOW") args.delivery = "00000000";
      if (args.delivery && codes(() => moveCard(repo, args)).includes("other_delivery")) {
        try {
          moveCard(repo, args);
        } catch (e) {
          args.delivery = e.message.match(/now has ([0-9a-f]{8})/)[1];
        }
      }
      return () => moveCard(repo, args);
    };
    const refused = run("bad", badCard, badInput);
    const before = bytes(path.join(repo, ".decizo/cards"));
    assert.deepEqual(codes(refused), why, `${key} refused`);
    assert.deepEqual(bytes(path.join(repo, ".decizo/cards")), before, `${key} wrote nothing`);
    run("good", goodCard, goodInput)();
    assert.equal(status(repo, "good"), to, `${key} accepted`);
  }
});

test("a passage outside the table is refused and writes nothing, done included", (t) => {
  const repo = tempRepo(t, { git: true });
  const exists = (from, to) => PASSAGES.some((p) => p.to === to && (p.from === from || (p.from === "*" && from !== to)));
  for (const from of STAGES) {
    putCard(repo, from, { status: from, ...DONE_WORK, fields: { delivery: "PR#1" } });
    for (const to of STAGES.filter((s) => !exists(from, s))) {
      const before = bytes(path.join(repo, ".decizo/cards"));
      const found = codes(() => moveCard(repo, { id: from, to, ...OK, note: "x", ref: "PR#1", adjust: ["y"] }));
      assert.deepEqual(found, [from === to ? "same_stage" : "no_passage"], `${from} > ${to}`);
      assert.deepEqual(bytes(path.join(repo, ".decizo/cards")), before);
    }
  }
});

test("check <id> lists everything at once, with the same rules as move, and is clean once fixed", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", {
    body: `## Open Questions\n- [ ] Which color? <!-- ^qqqq -->\n\n${DECISION}`,
    design: "No decision here. ![p](refs/p.png)\n\n## Prototype\n[open](refs/p.html)\n", plan: "## Goal\n\n## Tasks\n1. loose\n",
  });
  const found = checkCard(repo, "a");
  const all = ["design_behind", "design_links", "open_questions", "plan_behind", "plan_format", "plan_goal", "plan_screens", "plan_tasks", "plan_tests"];
  assert.deepEqual(found.missing.map((m) => m.code).sort(), all);
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "ready", ...OK })), all);
  assert.equal(found.ok, false);
  answer(repo, { id: "a", answer: "Blue", ...OK });
  const id = decisionsOf(readCard(repo, "a")).at(-1).id;
  fs.mkdirSync(file(repo, "a", "refs"));
  fs.writeFileSync(file(repo, "a", "refs/p.html"), "x");
  fs.writeFileSync(file(repo, "a", "design.md"), `${DESIGN}\nBlue ^${id}\n\n## Prototype\n[open](refs/p.html)\n`);
  fs.writeFileSync(file(repo, "a", "plan.md"), plan({ extra: "\n## Screens\n- [ ] Home\n" }).replace("plan_seq: 1", "plan_seq: 2"));
  assert.deepEqual(checkCard(repo, "a").missing.map((m) => m.code), ["not_released"]);
  setCard(repo, { id: "a", designOk: true, ...OK });
  const clean = checkCard(repo, "a");
  assert.deepEqual([clean.stage, clean.missing, clean.notices, clean.ok], ["ready", [], [], true]);
});

test("work without code says how to check it", (t) => {
  const repo = tempRepo(t);
  const manual = (why) => `---\nplan_seq: 1\n---\n## Goal\nGo\n## Tasks\n- [ ] Write\n## How to check\n${why}\n- [ ] Read it aloud\n## Try it\n- Read\n`;
  putCard(repo, "a", { ...READY, plan: manual("") });
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "ready", ...OK })), ["plan_manual"]);
  putCard(repo, "a", { ...READY, plan: manual("No code: it is a text.") });
  moveCard(repo, { id: "a", to: "ready", ...OK });
});

// --- In and out of ready, by itself ---------------------------------------------------------------

const release = (repo, id = "a") => setCard(repo, { id, designOk: true, ...OK });
const settled = (repo, id = "a", more = {}) => {
  const text = settleCard(repo, { id, ...more });
  return [status(repo, id), text];
};

test("the user lets the Plan be written, and a complete card goes to the end of the queue by itself", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "first", { ...READY, status: "ready", fields: { rank: 10 } });
  putCard(repo, "a", { body: DECISION });
  assert.deepEqual(codes(() => release(repo)), ["no_design"]);
  putCard(repo, "a", { body: `${DECISION}\n## Open Questions\n- [ ] Which?`, design: DESIGN });
  assert.throws(() => setCard(repo, { id: "a", designOk: true }), /user/);
  putCard(repo, "a", { ...READY, plan: undefined });
  release(repo);
  assert.deepEqual([status(repo, "a"), checkCard(repo, "a").missing.map((m) => m.code)], ["shaping", ["no_plan"]]);
  fs.writeFileSync(file(repo, "a", "plan.md"), plan());
  assert.equal(settled(repo)[0], "ready");
  const card = readCard(repo, "a");
  assert.deepEqual([card.rank, card.log.at(-1).by, card.log.at(-1).to], [20, "agent", "ready"]);
  assert.equal(settled(repo)[1], "");
  assert.deepEqual(checkAll(repo).errors.map((e) => e.code).filter((c) => c !== "same_id"), []);
});

test("without the user's yes a complete card stays in shaping, and it is asked once", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", READY);
  assert.deepEqual(settled(repo), ["shaping", ""]);
  assert.deepEqual(checkCard(repo, "a").missing.map((m) => m.code), ["not_released"]);
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "ready" })), ["not_released"]);
  assert.match(release(repo).message, /went to ready/);
  assert.equal(status(repo, "a"), "ready");
});

test("a Design that changes in ready goes back to shaping and needs a new yes, even for a comma", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", READY);
  release(repo);
  fs.appendFileSync(file(repo, "a", "design.md"), ",");
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "building", ...OK })), ["not_released"]);
  assert.equal(settled(repo)[0], "shaping");
  assert.equal(readCard(repo, "a").log.at(-1).note, "the Design changed");
  assert.equal(settled(repo)[0], "shaping");
  release(repo);
  assert.equal(status(repo, "a"), "ready");
});

test("a Plan that changes in ready stays; an incomplete one goes back and returns with no new yes", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", READY);
  release(repo);
  const at = file(repo, "a", "plan.md");
  fs.writeFileSync(at, plan().replace("## Tasks", "## Files\n- Change `x`\n## Tasks"));
  assert.deepEqual(settled(repo), ["ready", ""]);
  fs.writeFileSync(at, "## Goal\nGo\n## Tasks\n- [ ] one\n");
  assert.equal(settled(repo)[0], "shaping");
  fs.writeFileSync(at, plan());
  assert.equal(settled(repo)[0], "ready");
});

test("a question or a decision takes the card out of ready at once; one that does not change the Design does not", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", READY);
  release(repo);
  assert.match(ask(repo, { id: "a", question: "Which color?" }).message, /back to shaping/);
  assert.equal(status(repo, "a"), "shaping");
  assert.match(answer(repo, { id: "a", answer: "Blue", noDesign: "only a color", ...OK }).message, /went to ready/);
  assert.equal(status(repo, "a"), "ready");
  note(repo, { id: "a", text: "Change the label", decision: true, noDesign: "only a label", ...OK });
  assert.equal(status(repo, "a"), "ready");
  assert.match(note(repo, { id: "a", text: "Something else", decision: true, ...OK }).message, /back to shaping/);
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "building", ...OK })), ["design_behind", "plan_behind"]);
});

test("a Plan asked for with a question open waits in shaping for the answer", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", { ...READY, body: `${DECISION}\n## Open Questions\n- [ ] Which? <!-- ^qqqq -->` });
  release(repo);
  assert.equal(settled(repo)[0], "shaping");
  answer(repo, { id: "a", answer: "This", noDesign: "a detail", ...OK });
  assert.equal(status(repo, "a"), "ready");
});

test("starting takes the user's word; from shaping it goes straight when all is complete", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", READY);
  release(repo);
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "building" })), ["user"]);
  moveCard(repo, { id: "a", to: "building", ...OK });
  putCard(repo, "b", READY);
  moveCard(repo, { id: "b", to: "building", ...OK });
  assert.equal(status(repo, "b"), "building");
});

test("an order refused in ready is refused in shaping too, until the user says yes to the new Design", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", READY);
  release(repo);
  fs.appendFileSync(file(repo, "a", "design.md"), "More.");
  const start = () => moveCard(repo, { id: "a", to: "building", ...OK });
  assert.deepEqual(codes(start), ["not_released"]);
  settled(repo);
  assert.deepEqual([codes(start), codes(() => moveCard(repo, { id: "a", to: "ready", ...OK }))], [["not_released"], ["not_released"]]);
  release(repo);
  start();
  assert.equal(status(repo, "a"), "building");
});

test("a decision takes the yes away even when an older decizo marks it as covered", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", { ...READY, design: `---\ndesign_seq: 1\n---\n${DESIGN}` });
  release(repo);
  note(repo, { id: "a", text: "Two", decision: true, ...OK });
  for (const name of ["design.md", "plan.md"]) fs.writeFileSync(file(repo, "a", name), fs.readFileSync(file(repo, "a", name), "utf8").replace("_seq: 1", "_seq: 2"));
  assert.deepEqual([settled(repo)[0], checkCard(repo, "a").missing.map((m) => m.code)], ["shaping", ["not_released"]]);
});

test("a card of an older decizo stays in ready and keeps its yes; one the agent takes back does not return", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", { ...READY, status: "ready" });
  assert.deepEqual(settled(repo), ["ready", ""]);
  fs.writeFileSync(file(repo, "a", "plan.md"), "## Goal\nGo\n");
  assert.equal(settled(repo)[0], "shaping");
  fs.writeFileSync(file(repo, "a", "plan.md"), plan());
  assert.equal(settled(repo)[0], "ready");
  fs.appendFileSync(file(repo, "a", "design.md"), "More.");
  assert.equal(settled(repo)[0], "shaping");
  putCard(repo, "b", { ...READY, status: "ready" });
  ask(repo, { id: "b", question: "Which?" });
  answer(repo, { id: "b", answer: "This", noDesign: "a detail", ...OK });
  assert.equal(status(repo, "b"), "ready");
  moveCard(repo, { id: "b", to: "shaping", note: "rethink" });
  assert.deepEqual(settled(repo, "b"), ["shaping", ""]);
});

test("a card that enters ready goes after the older ones that have no place yet", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "z", { ...READY, status: "ready", fields: { rank: 10 } });
  putCard(repo, "y", { ...READY, status: "ready" });
  putCard(repo, "a", READY);
  release(repo);
  assert.deepEqual(["z", "y", "a"].map((id) => readCard(repo, id).rank), [10, 20, 30]);
});

test("a paused card does not enter ready, and one that leaves it stays paused", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", READY);
  setCard(repo, { id: "a", pause: "later", until: "the cover", ...OK });
  release(repo);
  assert.equal(settled(repo)[0], "shaping");
  setCard(repo, { id: "a", pause: "later", until: "the cover", designOk: true, ...OK });
  assert.equal(status(repo, "a"), "shaping");
  assert.match(setCard(repo, { id: "a", resume: true, ...OK }).message, /went to ready/);
  setCard(repo, { id: "a", pause: "later", until: "the cover", ...OK });
  assert.deepEqual(settled(repo), ["ready", ""]);
  ask(repo, { id: "a", question: "Which?" });
  assert.deepEqual([status(repo, "a"), readCard(repo, "a").hold], ["shaping", "later"]);
});

test("in the other stages check changes nothing, and neither does a dry run or a check of the project", (t) => {
  const repo = tempRepo(t);
  for (const stage of ["idea", "building", "review", "done", "archived"]) putCard(repo, stage, { ...READY, status: stage, fields: { design_ok: "1:0000" } });
  putCard(repo, "a", { ...READY, status: "ready", plan: undefined });
  const before = bytes(path.join(repo, ".decizo/cards"));
  for (const stage of ["idea", "building", "review", "done", "archived"]) assert.deepEqual(settled(repo, stage), [stage, ""]);
  assert.match(settled(repo, "a", { dryRun: true })[1], /back to shaping/);
  checkAll(repo);
  assert.deepEqual(bytes(path.join(repo, ".decizo/cards")), before);
});

test("the limit of work and the order of the queue only warn", (t) => {
  const repo = tempRepo(t);
  for (const id of ["x", "y"]) putCard(repo, id, { status: "building", ...READY });
  for (const id of ["first", "second"]) {
    putCard(repo, id, READY);
    moveCard(repo, { id, to: "ready", ...OK });
  }
  const out = moveCard(repo, { id: "second", to: "building", ...OK });
  assert.match(out.warnings.join("\n"), /3 cards in building.*\n.*ahead of 1 card\(s\) in the queue: first/);
  assert.equal(status(repo, "second"), "building");
  putCard(repo, "third", READY);
  moveCard(repo, { id: "third", to: "ready", ...OK });
  setCard(repo, { id: "third", rank: 1, ...OK });
  assert.ok(readCard(repo, "third").rank < readCard(repo, "first").rank);
});

test("an approval reaches only the delivery the user saw", (t) => {
  const repo = tempRepo(t, { git: true });
  const seen = deliver(repo).delivery;
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "done", ...OK })), ["which_delivery"]);
  const again = moveCard(repo, { id: "a", to: "review", ref: "PR#2" }).delivery;
  assert.notEqual(seen, again);
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "done", delivery: seen, ...OK })), ["other_delivery"]);
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "done", delivery: seen }, { via: "board" })), ["other_delivery", "user"]);
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "done", delivery: seen, via: "board" })), ["other_delivery"]);
  moveCard(repo, { id: "a", to: "done", delivery: again, ...OK });
  assert.equal(readCard(repo, "a").doc.data.approved, again);
});

test("a missing proof is accepted one by one; a failed check never passes; a hand-written 'kept' is no proof", (t) => {
  const repo = tempRepo(t, { git: true });
  const out = deliver(repo, "a", { plan: plan({ task: "x", proof: "npm test → ok", extra: "- [x] Trust me — kept (round 1): really\n- [ ] On the phone\n" }) });
  assert.deepEqual(out.pending, ["Trust me", "On the phone"]);
  const go = (accept) => codes(() => moveCard(repo, { id: "a", to: "done", delivery: out.delivery, accept, ...OK }));
  assert.deepEqual(go([]), ["unaccepted"]);
  assert.deepEqual(go(["Trust me"]), ["unaccepted"]);
  assert.deepEqual(go(["Trust me", "On the phone", "Other"]), ["unknown_accept"]);
  assert.deepEqual(go(["Trust me", "On the phone"]), []);
  assert.match(readCard(repo, "a").log.at(-1).note, /accepted without proof: "Trust me", "On the phone"/);
  putCard(repo, "b", { status: "building", ...DONE_WORK, plan: plan({ task: "x", extra: "- [ ] Bad — failed: 2 broken\n" }) });
  assert.deepEqual(codes(() => moveCard(repo, { id: "b", to: "review", ref: "PR#1" })), ["failed_checks"]);
});

test("changing the delivered files drops the delivery; .decizo/, other files and the commit itself do not", (t) => {
  const repo = tempRepo(t, { git: true });
  putCard(repo, "a", { status: "building", ...DONE_WORK });
  commit(repo);
  assert.throws(() => moveCard(repo, { id: "a", to: "review", ref: "checkout" }), /no change to deliver/);
  fs.writeFileSync(path.join(repo, "app.txt"), "two\n");
  const { delivery } = moveCard(repo, { id: "a", to: "review", ref: "checkout" });
  const done = () => codes(() => moveCard(repo, { id: "a", to: "done", delivery, dryRun: true, ...OK }));
  fs.writeFileSync(path.join(repo, "other.txt"), "another session\n");
  note(repo, { id: "a", text: "Checked by hand" });
  assert.deepEqual(done(), []);
  fs.writeFileSync(path.join(repo, "app.txt"), "three\n");
  assert.deepEqual(done(), ["delivery_changed"]);
  assert.deepEqual(checkCard(repo, "a").notices.map((n) => n.code), ["delivery_changed"]);
  fs.writeFileSync(path.join(repo, "app.txt"), "two\n");
  const sha = commit(repo);
  assert.deepEqual(done(), []);
  moveCard(repo, { id: "a", to: "done", delivery, ...OK });
  setCard(repo, { id: "a", commit: sha });
  assert.equal(readCard(repo, "a").doc.data.delivery_commit, `commit:${sha}`);
  assert.throws(() => setCard(repo, { id: "a", commit: "HEAD~1" }), /must be checkout, commit/);
});

const write = (repo, name, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
  fs.writeFileSync(path.join(repo, name), text);
};
const reasons = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.message;
  }
  return "";
};
const pathsOf = (repo, id) => readCard(repo, id).doc.data.checkout_paths;
function twoCards(t, other = "building") {
  const repo = tempRepo(t, { git: true });
  write(repo, "old.txt", "old\n");
  putCard(repo, "a", { status: "building", ...DONE_WORK });
  putCard(repo, "b", { status: other, ...DONE_WORK, fields: other === "review" ? { delivery: "PR#1" } : {} });
  commit(repo);
  write(repo, "app.txt", "two\n");
  write(repo, "src/my page.txt", "new\n");
  fs.rmSync(path.join(repo, "old.txt"));
  write(repo, "theirs/x.txt", "x\n");
  return repo;
}
const toReview = (repo, id, files, more) => moveCard(repo, { id, to: "review", ref: "checkout", files, ...more });

test("a delivery with its files keeps its approval while the rest of the folder changes, and its commit is recorded", (t) => {
  const repo = twoCards(t);
  const { delivery, warnings } = toReview(repo, "a", ["app.txt", "src", "old.txt"]);
  assert.deepEqual(pathsOf(repo, "a"), ["app.txt", "old.txt", "src/my page.txt"]);
  assert.match(warnings.join("\n"), /left out of this delivery: theirs\/x\.txt\./);
  write(repo, "theirs/x.txt", "y\n");
  write(repo, "theirs/z.txt", "z\n");
  moveCard(repo, { id: "a", to: "done", delivery, ...OK });
  gitIn(repo, "add", "app.txt");
  gitIn(repo, "commit", "-qm", "part");
  assert.match(reasons(() => setCard(repo, { id: "a", commit: gitIn(repo, "rev-parse", "HEAD") })), /as they were delivered: old\.txt, src\/my page\.txt\./);
  gitIn(repo, "add", "src", "old.txt");
  gitIn(repo, "commit", "-qm", "rest");
  setCard(repo, { id: "a", commit: gitIn(repo, "rev-parse", "HEAD") });
  assert.match(gitIn(repo, "status", "--short"), /theirs/);
});

test("changing, removing or making executable a delivered file says which one", (t) => {
  const repo = twoCards(t);
  const { delivery } = toReview(repo, "a", ["app.txt", "src", "old.txt"]);
  const why = () => reasons(() => moveCard(repo, { id: "a", to: "done", delivery, dryRun: true, ...OK }));
  assert.equal(why(), "");
  const page = path.join(repo, "src/my page.txt");
  for (const change of [() => write(repo, "src/my page.txt", "other\n"), () => fs.rmSync(page), () => fs.chmodSync(page, 0o755)]) {
    change();
    assert.match(why(), /the delivered files changed \(src\/my page\.txt\) after/);
    fs.rmSync(page, { force: true });
    write(repo, "src/my page.txt", "new\n");
    assert.equal(why(), "");
  }
  write(repo, "old.txt", "old\n");
  assert.match(checkCard(repo, "a").notices[0].message, /changed \(old\.txt\)/);
});

for (const [other, paused] of [["building", false], ["review", false], ["building", true]]) {
  test(`with another card in ${other}${paused ? ", paused" : ""}, the files have to be said and nothing changes until then`, (t) => {
    const repo = twoCards(t, other);
    if (paused) setCard(repo, { id: "b", pause: "later", until: "the cover", ...OK });
    const before = bytes(path.join(repo, ".decizo/cards"));
    assert.deepEqual(codes(() => toReview(repo, "a")), ["which_files"]);
    assert.match(reasons(() => toReview(repo, "a")), /"b" is under way too.*app\.txt, old\.txt, src\/my page\.txt, theirs\/x\.txt/);
    assert.deepEqual(bytes(path.join(repo, ".decizo/cards")), before);
    assert.deepEqual(toReview(repo, "a", ["."]).warnings.filter((w) => /left out/.test(w)), []);
    assert.equal(pathsOf(repo, "a").length, 4);
    assert.deepEqual(codes(() => toReview(repo, "a")), ["which_files"], "delivering again asks too");
  });
}

test("a path with no change, that does not exist or is outside is refused by name, and --file needs a checkout", (t) => {
  const repo = twoCards(t);
  write(repo, "same.txt", "s\n");
  gitIn(repo, "add", "same.txt");
  gitIn(repo, "commit", "-qm", "same", "--", "same.txt");
  for (const bad of ["same.txt", "nope.txt", "../out.txt", "..", "nope/..", ".decizo", "sr", ""]) {
    assert.deepEqual(codes(() => toReview(repo, "a", ["app.txt", bad])), ["unknown_files"], bad);
    assert.ok(reasons(() => toReview(repo, "a", ["app.txt", bad])).includes(JSON.stringify(bad)));
  }
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "review", ref: "PR#1", files: ["app.txt"] })), ["file_ref"]);
  toReview(repo, "a", [path.join(repo, "app.txt"), "./src/"]);
  assert.deepEqual(pathsOf(repo, "a"), ["app.txt", "src/my page.txt"]);
});

test("a folder that became a link, or a file that became a folder, is a change of the delivered files", (t) => {
  const repo = twoCards(t);
  const { delivery } = toReview(repo, "a", ["app.txt", "src"]);
  const why = () => reasons(() => moveCard(repo, { id: "a", to: "done", delivery, dryRun: true, ...OK }));
  fs.renameSync(path.join(repo, "src"), path.join(repo, "moved"));
  fs.symlinkSync("moved", path.join(repo, "src"));
  assert.match(why(), /changed \(src\/my page\.txt\)/);
  fs.rmSync(path.join(repo, "src"));
  write(repo, "src", "a file\n");
  assert.match(why(), /changed \(src\/my page\.txt\)/);
  fs.rmSync(path.join(repo, "src"));
  fs.renameSync(path.join(repo, "moved"), path.join(repo, "src"));
  assert.equal(why(), "");
  fs.rmSync(path.join(repo, "app.txt"));
  write(repo, "app.txt/out.log", "x\n");
  write(repo, ".git/info/exclude", "*.log\n");
  const again = toReview(repo, "a", ["app.txt", "src"]);
  assert.doesNotMatch(again.warnings.join(), /submodule/);
  assert.deepEqual(pathsOf(repo, "a"), ["app.txt", "src/my page.txt"]);
});

test("a removed file and a new folder with its name are told apart, and a link to a repository is a file", (t) => {
  const repo = twoCards(t);
  write(repo, "old.txt/other.txt", "of the other card\n");
  assert.match(toReview(repo, "a", ["old.txt"]).warnings.join(), /left out of this delivery:.*old\.txt\/other\.txt/);
  assert.deepEqual(pathsOf(repo, "a"), ["old.txt"]);
  toReview(repo, "a", ["old.txt/"]);
  assert.deepEqual(pathsOf(repo, "a"), ["old.txt", "old.txt/other.txt"]);
  fs.symlinkSync(tempRepo(t, { git: true }), path.join(repo, "link"));
  assert.doesNotMatch(toReview(repo, "a", ["link"]).warnings.join(), /submodule/);
  assert.deepEqual(pathsOf(repo, "a"), ["link"]);
});

test("a delivery works before the first commit, and a wrong name is refused in a clean folder too", (t) => {
  const repo = tempRepo(t);
  gitIn(repo, "init", "-q", "-b", "main");
  putCard(repo, "a", { status: "building", ...DONE_WORK });
  assert.match(reasons(() => toReview(repo, "a", ["typo.txt"])), /"typo\.txt"/);
  write(repo, "app.txt", "one\n");
  write(repo, " ", "a space\n");
  toReview(repo, "a", ["app.txt", " "]);
  assert.deepEqual(pathsOf(repo, "a"), [" ", "app.txt"]);
});

test("a file in two deliveries is announced, and changing it drops both", (t) => {
  const repo = twoCards(t);
  const a = toReview(repo, "a", ["app.txt", "src"]).delivery;
  const second = toReview(repo, "b", ["app.txt", "theirs"]);
  assert.match(second.warnings.join("\n"), /also in the delivery of "a": app\.txt\./);
  write(repo, "app.txt", "three\n");
  for (const [id, delivery] of [["a", a], ["b", second.delivery]]) {
    assert.match(reasons(() => moveCard(repo, { id, to: "done", delivery, ...OK })), /changed \(app\.txt\)/);
  }
});

test("a delivery made before the marks is still valid and can be approved", (t) => {
  const repo = twoCards(t);
  const { delivery } = toReview(repo, "a", ["app.txt"]);
  const card = file(repo, "a", "a.md");
  fs.writeFileSync(card, fs.readFileSync(card, "utf8").replace(/^checkout_marks:.*\n/m, ""));
  write(repo, "app.txt", "three\n");
  assert.match(reasons(() => moveCard(repo, { id: "a", to: "done", delivery, ...OK })), /the delivered files changed after/);
  write(repo, "app.txt", "two\n");
  moveCard(repo, { id: "a", to: "done", delivery, ...OK });
});

test("adjustments become tasks and every proof waits to be renewed", (t) => {
  const repo = tempRepo(t, { git: true });
  deliver(repo);
  moveCard(repo, { id: "a", to: "building", adjust: ["Bigger text", "Fix the date"], ...OK });
  const now = readPlan(readCard(repo, "a"));
  assert.deepEqual(now.tasks.map((x) => [x.text, x.state]), [["Do it", "done"], ["Bigger text", "todo"], ["Fix the date", "todo"]]);
  assert.deepEqual(now.tests.map((x) => [x.text, x.state, x.previous]), [["It works", "pending", "npm test → 1 ok"]]);
  assert.equal(readCard(repo, "a").delivery, "");
});

test("a finished card changes by no action, and an edit of its Plan is reported", (t) => {
  const repo = tempRepo(t, { git: true });
  const { delivery } = deliver(repo);
  moveCard(repo, { id: "a", to: "done", delivery, ...OK });
  for (const run of [
    () => note(repo, { id: "a", text: "x", decision: true, ...OK }), () => ask(repo, { id: "a", question: "x?" }), () => answer(repo, { id: "a", answer: "x", ...OK }),
    () => setCard(repo, { id: "a", next: "x" }), () => setCard(repo, { id: "a", pause: "x", until: "later", ...OK }), () => setCard(repo, { id: "a", commit: "HEAD" }),
  ]) assert.throws(run, /is done|checkout delivery/);
  assert.deepEqual(checkAll(repo).errors, []);
  fs.writeFileSync(file(repo, "a", "plan.md"), fs.readFileSync(file(repo, "a", "plan.md"), "utf8").replace("- [x] Do it", "- [x] Do it\n- [ ] And this"));
  assert.deepEqual(checkAll(repo).errors.map((e) => e.code), ["done_changed"]);
});

test("a pause needs a way back, blocks the passages and ends with the user's word", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", READY);
  assert.throws(() => setCard(repo, { id: "a", pause: "later", ...OK }), /date or a condition/);
  assert.throws(() => setCard(repo, { id: "a", pause: "later", until: "2020-01-01", ...OK }), /in the future/);
  assert.throws(() => setCard(repo, { id: "a", pause: "later", until: "cover ready" }), /user's decision/);
  setCard(repo, { id: "a", pause: "later", until: "cover ready", ...OK });
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "ready", ...OK })), ["paused"]);
  setCard(repo, { id: "a", resume: true, ...OK });
  assert.equal(readCard(repo, "a").hold, "");
});

test("links: no unknown card, no circle; replacing a card links the new one", (t) => {
  const repo = tempRepo(t);
  createCard(repo, { id: "a", title: "Dark theme" });
  const out = createCard(repo, { id: "b", title: "Theme picker", follows: ["a"] });
  assert.deepEqual(out.like.map((l) => l.id), ["a"]);
  assert.throws(() => setCard(repo, { id: "a", follows: ["b"] }), /close a circle/);
  assert.throws(() => setCard(repo, { id: "a", related: ["zz"] }), /no card "zz"/);
  createCard(repo, { id: "c", title: "Other" });
  moveCard(repo, { id: "a", to: "archived", supersededBy: "c", ...OK });
  assert.deepEqual(readCard(repo, "c").follows, ["a"]);
});

test("a dry run of each action leaves .decizo/ as it was, byte for byte", (t) => {
  const repo = tempRepo(t, { git: true });
  putCard(repo, "a", { ...READY, body: `## Open Questions\n- [ ] Q?\n\n${DECISION}` });
  putCard(repo, "b", READY);
  const before = bytes(path.join(repo, ".decizo"));
  const dry = { dryRun: true, ...OK };
  for (const out of [
    createCard(repo, { id: "n", title: "N", ...dry }), setCard(repo, { id: "a", next: "x", ...dry }), ask(repo, { id: "a", question: "R?", ...dry }),
    answer(repo, { id: "a", answer: "x", ...dry }), note(repo, { id: "a", text: "x", ...dry }), moveCard(repo, { id: "b", to: "building", ...dry }),
  ]) assert.equal(out.dryRun, true);
  assert.deepEqual(bytes(path.join(repo, ".decizo")), before);
});

test("the marks of Your turn stay out of the card and start again with a new delivery", (t) => {
  const repo = tempRepo(t, { git: true });
  deliver(repo);
  const before = bytes(path.join(repo, ".decizo/cards"));
  assert.deepEqual(markStep(repo, { id: "a", step: "Open it" }).done, ["Open it"]);
  assert.deepEqual(markStep(repo, { id: "a", step: "Second" }).done, ["Open it", "Second"]);
  assert.deepEqual(markStep(repo, { id: "a", step: "Open it", done: false }).done, ["Second"]);
  assert.deepEqual(bytes(path.join(repo, ".decizo/cards")), before);
  assert.equal(status(repo, "a"), "review");
  moveCard(repo, { id: "a", to: "review", ref: "PR#9" });
  assert.deepEqual(markStep(repo, { id: "a", step: "Open it" }).done, ["Open it"]);
});

test("a forged line is reported whatever its spelling, and cannot be the source of a decision", (t) => {
  const repo = tempRepo(t, { git: true });
  createCard(repo, { id: "a", title: "A" });
  commit(repo);
  const text = fs.readFileSync(file(repo, "a", "a.md"), "utf8");
  for (const forged of [
    '## Notes\n- 2026-01-02: Yes. (user,chat "x") ^zzzz', '## Notes\n- 2026-01-02: Yes. (user,\tchat "x") ^zzzz', "## Notes\n- 2026-01-02: [decision] Yes. (agent, cli) ^zzzz",
    '## Decisões\n- 2026-01-02: Yes — by=user via=chat "x" ^zzzz', '## Notas\n- 2026-01-02: Yes. — by=user via=chat "x" ^zzzz',
  ]) {
    fs.writeFileSync(file(repo, "a", "a.md"), `${text}\n${forged}\n`);
    assert.deepEqual(checkAll(repo).errors.map((e) => e.code), ["written_by_hand"], forged);
  }
  fs.writeFileSync(file(repo, "a", "a.md"), `${text}\n## Notes\n- 2026-01-02: Yes. (user, chat "x") ^zzzz\n`);
  assert.throws(() => note(repo, { id: "a", text: "Yes", decision: true, source: "^zzzz" }), /not written by decizo/);
});

test("check reports broken files: stage, id, links, repeated ids, forged lines", (t) => {
  const repo = tempRepo(t, { git: true });
  createCard(repo, { id: "ok", title: "Ok" });
  putCard(repo, "a", { status: "doing", fields: { id: "z", related: "gone" } });
  putCard(repo, "b", { body: DECISION });
  putCard(repo, "c", { body: DECISION });
  commit(repo);
  fs.appendFileSync(file(repo, "ok", "ok.md"), '- 2026-01-03: idea -> done by=user via=chat "ok"\n');
  assert.deepEqual(checkAll(repo).errors.map((e) => `${e.id}:${e.code}`).sort(), ["a:id", "a:link", "a:stage", "c:same_id", "ok:written_by_hand"]);
});

test("a finished card of an older decizo, with no Log of it, does not reopen through archived", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", { status: "done" });
  moveCard(repo, { id: "a", to: "archived", note: "old", ...OK });
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "shaping", ...OK })), ["was_done"]);
});

test("a failure written after a previous proof is a failure", (t) => {
  const repo = tempRepo(t, { git: true });
  deliver(repo);
  moveCard(repo, { id: "a", to: "building", adjust: ["Fix"], ...OK });
  const at = file(repo, "a", "plan.md");
  fs.writeFileSync(at, fs.readFileSync(at, "utf8").replace("- [ ] Fix", "- [x] Fix").replace(/(— previous: .+)/, "$1 — failed: crash"));
  const check = readPlan(readCard(repo, "a")).tests[0];
  assert.deepEqual([check.state, check.result, check.previous, check.text], ["failed", "crash", "npm test → 1 ok", "It works"]);
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "review", ref: `commit:${commit(repo)}` })), ["failed_checks"]);
  fs.writeFileSync(at, fs.readFileSync(at, "utf8").replace("- [ ] It works — previous: npm test → 1 ok — failed: crash", "- [x] It works — previous: npm test → 1 ok — evidence: npm test → 2 ok"));
  assert.equal(readPlan(readCard(repo, "a")).tests[0].proof.result, "2 ok");
});

test("adjustments asked on an old delivery do not undo a newer one", (t) => {
  const repo = tempRepo(t, { git: true });
  const first = deliver(repo).delivery;
  const second = moveCard(repo, { id: "a", to: "review", ref: `commit:${commit(repo)}` }).delivery;
  assert.notEqual(first, second);
  assert.deepEqual(codes(() => moveCard(repo, { id: "a", to: "building", adjust: ["Fix"], delivery: first, ...OK })), ["other_delivery"]);
  moveCard(repo, { id: "a", to: "building", adjust: ["Fix"], delivery: second, ...OK });
});

test("two missing proofs with the same words cannot be accepted together", (t) => {
  const repo = tempRepo(t);
  putCard(repo, "a", { status: "review", fields: { delivery: "PR#1" }, plan: plan({ task: "x", extra: "- [ ] It works" }) });
  const out = codes(() => moveCard(repo, { id: "a", to: "done", delivery: "x", accept: ["It works"], ...OK }));
  assert.ok(out.includes("plan_format"), out.join());
});

test("a checkout with only a submodule changed is not a delivery; mixed with files, it says what is not covered", (t) => {
  const repo = tempRepo(t, { git: true });
  const other = tempRepo(t, { git: true });
  gitIn(repo, "-c", "protocol.file.allow=always", "submodule", "add", "-q", other, "lib");
  commit(repo);
  fs.writeFileSync(path.join(repo, "lib/app.txt"), "two\n");
  putCard(repo, "a", { status: "building", ...DONE_WORK });
  assert.throws(() => moveCard(repo, { id: "a", to: "review", ref: "checkout" }), /no change to deliver/);
  fs.writeFileSync(path.join(repo, "app.txt"), "two\n");
  assert.match(moveCard(repo, { id: "a", to: "review", ref: "checkout" }).warnings.join(), /not covered by this delivery: lib/);
});

test("check says a paused card cannot move, and a decision can replace the line it quotes", (t) => {
  const repo = tempRepo(t, { git: true });
  putCard(repo, "a", { ...READY, status: "ready" });
  commit(repo);
  setCard(repo, { id: "a", pause: "later", until: "the cover", ...OK });
  assert.deepEqual(checkCard(repo, "a").missing.map((m) => m.code), ["paused"]);
  note(repo, { id: "a", text: "Two", decision: true, ...OK });
  const last = decisionsOf(readCard(repo, "a")).at(-1).id;
  note(repo, { id: "a", text: "Two, in blue", decision: true, source: last, replaces: last });
  assert.deepEqual(decisionsOf(readCard(repo, "a")).map((d) => d.text), ["One.", "Two, in blue."]);
});

test("a new text of the Design is pointed out only when no decision explains it", (t) => {
  const repo = tempRepo(t);
  const put = (seq) => putCard(repo, "a", { status: "building", fields: { design_ok: "1:0000", seq }, body: `## Decisions\n${Array.from({ length: seq }, (_, i) => `- 2026-01-02: [decision] Choice ${i}. (user, chat "yes") ^aaa${i + 1} #s${i + 1}`).join("\n")}\n`, design: "It does this (^aaa1, ^aaa2).\n" });
  const codes = () => notices(load(repo, readCard(repo, "a"))).map((n) => n.code);
  put(1);
  assert.ok(codes().includes("design_edited"));
  put(2);
  assert.ok(!codes().includes("design_edited"));
});
