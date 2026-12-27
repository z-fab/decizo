// The start of a project: the choices of the user come before any file.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { init } from "../lib/project.mjs";
import { readConfig } from "../lib/store.mjs";
import { main } from "../lib/cli.mjs";
import { bytes, commit, gitIn, putCard, tempRepo } from "./helpers.mjs";

function fresh(t, options) {
  const repo = tempRepo(t, options);
  fs.rmSync(path.join(repo, ".decizo"), { recursive: true });
  if (options?.git) commit(repo, "no decizo");
  return repo;
}
async function run(repo, ...args) {
  let out = "";
  let err = "";
  const code = await main([...args, "--repo", repo], { out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
}
const read = (repo, file) => fs.readFileSync(path.join(repo, file), "utf8");
const status = (repo) => gitIn(repo, "status", "--porcelain", "-uall");
const SAID = { userSaid: "keep it # out" };

test("a new project without the choices gets the questions and no file", async (t) => {
  const repo = fresh(t);
  for (const args of [[], ["--lang", "pt"], ["--git", "no", "--user-said", "no"]]) {
    const r = await run(repo, "init", ...args);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /Nothing was created yet/);
    assert.equal(/Which language/.test(r.out), !args.includes("--lang"));
    assert.equal(/go in Git\?/.test(r.out), !args.includes("--git"));
    assert.match(r.out, /2 cards in building, 3 in review, a notice after 14 days/);
    assert.deepEqual(fs.readdirSync(repo), []);
  }
  assert.equal(init(repo).created, false);
});

test("the Git choice needs the words of the user, and only yes or no", (t) => {
  const repo = fresh(t);
  assert.throws(() => init(repo, { lang: "en", git: "no" }), /user's decision/);
  assert.throws(() => init(repo, { lang: "en", git: "maybe", ...SAID }), /yes or no/);
  assert.throws(() => init(repo, { lang: "en", ...SAID }), /goes with --git/);
  assert.deepEqual(fs.readdirSync(repo), []);
});

test("a repository whose AGENTS.md mentions decizo gets a warning before a second record", (t) => {
  const repo = fresh(t);
  assert.deepEqual(init(repo).warnings, []);
  fs.writeFileSync(path.join(repo, "AGENTS.md"), "<!-- decizo -->\n## decizo\n<!-- /decizo -->\n");
  assert.match(init(repo).warnings[0], /another copy/);
});

test("AGENTS.md belongs to the user: init never writes it, an old block included", (t) => {
  const repo = fresh(t);
  const file = path.join(repo, "AGENTS.md");
  const mine = "# Mine\r\n\n<!-- decizo -->\nold\n<!-- /decizo -->\n\n## After";
  fs.writeFileSync(file, mine);
  for (const options of [{ lang: "en", git: "yes", ...SAID }, {}, { git: "no", ...SAID }, { lang: "pt" }]) {
    assert.ok(init(repo, options).files.every((f) => f.startsWith(".decizo/")));
    assert.equal(fs.readFileSync(file, "utf8"), mine);
  }
});

test("an AGENTS.md that is a link does not stop init", (t) => {
  const repo = fresh(t);
  fs.writeFileSync(path.join(repo, "RULES.md"), "mine\n");
  fs.symlinkSync("RULES.md", path.join(repo, "AGENTS.md"));
  assert.equal(init(repo, { lang: "en", git: "yes", ...SAID }).created, true);
  assert.equal(read(repo, "RULES.md"), "mine\n");
  assert.ok(fs.lstatSync(path.join(repo, "AGENTS.md")).isSymbolicLink());
});

test("out of Git: nothing of .decizo/ shows, and the .gitignore of the project stays", (t) => {
  const repo = fresh(t, { git: true });
  fs.writeFileSync(path.join(repo, ".gitignore"), "dist/\n");
  commit(repo);
  const out = init(repo, { lang: "pt", git: "no", ...SAID });
  assert.equal(out.created, true);
  assert.deepEqual(out.warnings, []);
  assert.equal(status(repo), "");
  assert.equal(read(repo, ".gitignore"), "dist/\n");
  assert.match(read(repo, ".decizo/config"), /^lang: pt\ngit: no # said: "keep it # out"\nwip\.building: 2\nwip\.review: 3\nstale\.days: 14\n$/);
  assert.deepEqual(readConfig(repo), { lang: "pt", git: "no", building: 2, review: 3, staleDays: 14 });
});

test("in Git: only the cache is ignored", (t) => {
  const repo = fresh(t, { git: true });
  init(repo, { lang: "en", git: "yes", userSaid: "yes" });
  assert.equal(read(repo, ".decizo/.gitignore"), ".cache/\n");
  assert.match(status(repo), /\?\? \.decizo\/config/);
  assert.ok(!fs.existsSync(path.join(repo, "AGENTS.md")));
});

test("changing the choice both ways keeps cards, limits and the user's lines", (t) => {
  const repo = fresh(t, { git: true });
  init(repo, { lang: "en", git: "yes", userSaid: "yes" });
  putCard(repo, "a");
  fs.writeFileSync(path.join(repo, ".decizo/.gitignore"), ".cache/\n*.tmp\n");
  fs.writeFileSync(path.join(repo, ".decizo/config"), read(repo, ".decizo/config").replace("wip.building: 2", "wip.building: 5 # busy"));
  const before = bytes(path.join(repo, ".decizo"));
  init(repo, { git: "no", ...SAID });
  assert.equal(status(repo), "");
  assert.equal(readConfig(repo).building, 5);
  init(repo, { git: "yes", userSaid: "yes" });
  assert.deepEqual(bytes(path.join(repo, ".decizo")), before);
});

test("a folder Git already follows gets a warning, and the index is not touched", (t) => {
  const repo = fresh(t, { git: true });
  init(repo, { lang: "en", git: "yes", userSaid: "yes" });
  commit(repo, "decizo");
  const index = gitIn(repo, "ls-files", "-s");
  assert.match(init(repo, { git: "no", ...SAID }).warnings[0], /git rm -r --cached \.decizo/);
  assert.equal(gitIn(repo, "ls-files", "-s"), index);
});

test("a project that already has .decizo/ is not asked and keeps its config", (t) => {
  const repo = tempRepo(t, { git: true });
  fs.writeFileSync(path.join(repo, ".decizo/config"), "# mine\nlang: pt\nwip.review: 7\n");
  const out = init(repo);
  assert.equal(out.created, false);
  assert.equal(out.questions, undefined);
  assert.equal(read(repo, ".decizo/config"), "# mine\nlang: pt\nwip.review: 7\n");
  assert.equal(read(repo, ".decizo/.gitignore"), ".cache/\n");
});

for (const git of [true, false]) {
  test(`a card goes from idea to done with .decizo/ out of Git, ${git ? "in" : "without"} a Git repository`, async (t) => {
    const repo = fresh(t, { git });
    const ok = async (...args) => {
      const r = await run(repo, ...args);
      assert.equal(r.code, 0, `${args.join(" ")}: ${r.err}${r.out}`);
      return r.out;
    };
    const said = ["--user-said", "go"];
    await ok("init", "--lang", "en", "--git", "no", ...said);
    await ok("new", "a", "--title", "A", "--summary", "One");
    await ok("move", "a", "shaping");
    const dir = path.join(repo, ".decizo/cards/a");
    fs.writeFileSync(path.join(dir, "design.md"), "A page that opens.\n\n## Out of scope\n- Payments\n");
    fs.writeFileSync(path.join(dir, "plan.md"), "---\nplan_seq: 0\n---\n## Goal\nIt opens.\n## Tasks\n- [ ] Do it\n## Tests\n- [ ] It opens\n## Try it\n1. Open it\n");
    await ok("move", "a", "building", ...said);
    const plan = path.join(dir, "plan.md");
    fs.writeFileSync(plan, fs.readFileSync(plan, "utf8").replace("[ ] Do it", "[x] Do it").replace("[ ] It opens", "[x] It opens — evidence: opened → ok"));
    let ref = "https://example.com/1";
    if (git) {
      fs.writeFileSync(path.join(repo, "app.txt"), "two\n");
      ref = "checkout";
    }
    const out = JSON.parse(await ok("move", "a", "review", "--ref", ref, "--note", "Done", "--json"));
    const delivery = out.delivery?.id || out.delivery || /delivery (\w+)/.exec(await ok("status"))[1];
    await ok("move", "a", "done", "--delivery", String(delivery), ...said);
    await ok("check");
    await ok("board", "--out", path.join(repo, "board.html"));
    if (git) assert.ok(!status(repo).includes(".decizo"));
  });
}
