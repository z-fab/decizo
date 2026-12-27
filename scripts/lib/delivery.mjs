// What was delivered: the reference, the files behind a checkout delivery, and one identity that changes
// with any of them. An approval is given to an identity, so it never reaches a delivery nobody saw.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fail, sha } from "./store.mjs";

export function git(repo, args, { input, timeout = 20000, optional = true } = {}) {
  try {
    return execFileSync("git", args, { cwd: repo, encoding: "utf8", input, timeout, maxBuffer: 128 * 1024 * 1024, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "ignore"], env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } });
  } catch (error) {
    if (optional) return null;
    throw error;
  }
}
const names = (text) => (text || "").split("\0").filter(Boolean);
const OUTSIDE = ["--", ".", ":(exclude).decizo"];

export function headOf(repo, options) {
  return (git(repo, ["rev-parse", "--short=12", "HEAD"], options) || "").trim();
}

// The text of several files at HEAD, read with one process: Map(path -> text or null).
export function atHead(repo, files, options) {
  const out = new Map(files.map((f) => [f, null]));
  if (!files.length) return out;
  let buffer;
  try {
    buffer = execFileSync("git", ["cat-file", "--batch"], { cwd: repo, input: `${files.map((f) => `HEAD:./${f}`).join("\n")}\n`, maxBuffer: 256 * 1024 * 1024, stdio: ["pipe", "pipe", "ignore"], timeout: options?.timeout ?? 20000 });
  } catch {
    return new Map(); // no Git here: nothing to compare with
  }
  let at = 0;
  for (const file of files) {
    const end = buffer.indexOf(10, at);
    if (end < 0) break;
    const m = buffer.subarray(at, end).toString().match(/ blob (\d+)$/);
    at = end + 1;
    if (!m) continue;
    out.set(file, buffer.subarray(at, at + Number(m[1])).toString("utf8"));
    at += Number(m[1]) + 1;
  }
  return out;
}

// --- References ----------------------------------------------------------------------------------

const REF = /^(checkout|commit:[0-9a-f]{4,40}|pr#\d+|tag:\S+|https?:\/\/\S+)$/i;
export function cleanRef(ref) {
  const text = String(ref || "").trim();
  if (/^checkout$/i.test(text)) return "checkout";
  if (/^pr#\d+$/i.test(text)) return `PR#${text.slice(3)}`;
  return /^commit:/i.test(text) ? text.toLowerCase() : text;
}
export function refProblem(repo, ref) {
  if (!REF.test(ref)) return `The delivery must be checkout, commit:<sha>, PR#<n>, tag:<name> or a URL (got "${ref}").`;
  const commit = ref.match(/^commit:(.+)$/)?.[1];
  if (commit && git(repo, ["cat-file", "-e", `${commit}^{commit}`]) === null) return `There is no commit ${commit} in this repository.`;
  const tag = ref.match(/^tag:(.+)$/)?.[1];
  if (tag && git(repo, ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`]) === null) return `There is no tag ${tag} in this repository.`;
  return "";
}

// --- Checkout deliveries -------------------------------------------------------------------------
// The files of the card that differed from HEAD at the delivery, .decizo/ left out. Committing them as they
// are keeps the fingerprint; changing one of them does not. Other files are other work.

export function changedPaths(repo) {
  if (names(git(repo, ["ls-files", "-u", "-z", ...OUTSIDE], { optional: false })).length) fail("Resolve the merge conflicts before delivering the checkout.");
  // Before the first commit, everything is new.
  const base = headOf(repo) ? "HEAD" : (git(repo, ["hash-object", "-t", "tree", "--stdin"], { input: "", optional: false })).trim();
  const tracked = names(git(repo, ["diff", "--name-only", "-z", "--relative", "--no-renames", base, ...OUTSIDE], { optional: false }));
  const fresh = names(git(repo, ["ls-files", "--others", "--exclude-standard", "-z", ...OUTSIDE], { optional: false }));
  return [...new Set([...tracked, ...fresh])].filter((p) => !p.startsWith(".decizo/")).sort();
}

// The changed files that the given paths cover: a file, or a folder with what is in it ("." is everything).
// `unknown` has the paths that cover none, so that a wrong name is not left out in silence.
export function chosenPaths(repo, all, wanted) {
  const chosen = new Set();
  const unknown = [];
  for (const raw of wanted) {
    const name = path.relative(repo, path.resolve(repo, raw)).split(path.sep).join("/");
    const up = String(raw).split(path.sep === "/" ? "/" : /[\\/]/).includes("..");
    // A removed file and a new folder can have the same name: without the final slash, it is the file.
    const exact = all.includes(name) && !/[\\/]$/.test(raw);
    const hits = !raw || up ? [] : exact ? [name] : all.filter((f) => !name || f === name || f.startsWith(`${name}/`));
    if (!hits.length) unknown.push(raw);
    for (const f of hits) chosen.add(f);
  }
  return { chosen: all.filter((f) => chosen.has(f)), unknown };
}

function entryOf(repo, name, algorithm) {
  const file = path.join(repo, name);
  // Below a link, or a file, that took the place of a folder, there is nothing of this repository any more.
  const parts = name.split("/").slice(0, -1);
  if (parts.some((_, i) => !fs.lstatSync(path.join(repo, ...parts.slice(0, i + 1)), { throwIfNoEntry: false })?.isDirectory())) return ["", ""];
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return ["", ""];
  if (stat.isDirectory()) return isSubmodule(repo, name) ? null : ["", ""]; // the repository of a submodule holds its change
  const content = stat.isSymbolicLink() ? fs.readlinkSync(file, "buffer") : fs.readFileSync(file);
  const mode = stat.isSymbolicLink() ? "120000" : stat.mode & 0o100 ? "100755" : "100644";
  return [mode, crypto.createHash(algorithm).update(`blob ${content.length}\0`).update(content).digest("hex")];
}

// A submodule is a folder here and its files are not in the fingerprint.
export function isSubmodule(repo, name) {
  const dir = path.join(repo, name);
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return false;
  return fs.existsSync(path.join(dir, ".git")) || !fs.readdirSync(dir).length; // empty: not initialized
}

function entriesOf(repo, list, revision) {
  const algorithm = (git(repo, ["rev-parse", "--show-object-format"]) || "sha1").trim();
  const tree = new Map();
  if (revision) {
    for (const row of names(git(repo, ["ls-tree", "-rz", revision, "--", "."], { optional: false }))) {
      const [mode, , id] = row.slice(0, row.indexOf("\t")).split(" ");
      tree.set(row.slice(row.indexOf("\t") + 1), [mode, id]);
    }
  }
  return list.map((name) => (revision ? tree.get(name) || ["", ""] : entryOf(repo, name, algorithm)));
}

// Same digest as decizo 1.1 to 2.4.5, so a delivery already waiting for review keeps its proof.
function digestOf(list, entries) {
  const digest = crypto.createHash("sha256");
  entries.forEach((entry, i) => {
    if (entry && entry[0] !== "160000") digest.update(JSON.stringify([list[i], ...entry]));
  });
  return digest.digest("hex");
}
export const fingerprint = (repo, list, revision = "") => digestOf(list, entriesOf(repo, list, revision));

// One short mark for each file, in the order of the list. The fingerprint decides whether a delivery is
// still the same; the marks only say which files changed.
const marksOf = (entries) => entries.map((entry) => sha(JSON.stringify(entry), 8));
// Both from one reading of the files.
export function recordOf(repo, list) {
  const entries = entriesOf(repo, list);
  return { hash: digestOf(list, entries), marks: marksOf(entries).join(" ") };
}
export function differentFiles(repo, data, revision = "") {
  const list = storedPaths(data) || [];
  const before = String(data.checkout_marks || "").split(" ").filter(Boolean);
  if (!list.length || before.length !== list.length) return [];
  try {
    const now = marksOf(entriesOf(repo, list, revision));
    return list.filter((_, i) => now[i] !== before[i]);
  } catch {
    return [];
  }
}
export const someFiles = (list, max = 10) => list.slice(0, max).join(", ") + (list.length > max ? ` and ${list.length - max} more` : "");

export const storedPaths = (data) => {
  const raw = data.checkout_paths;
  if (Array.isArray(raw)) return raw;
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export function checkoutChanged(repo, card) {
  if (card.delivery !== "checkout" || !card.doc.data.checkout_hash) return false;
  const list = storedPaths(card.doc.data);
  if (!list?.length) return true; // no list of files (before 1.1), so nothing to compare with
  try {
    return fingerprint(repo, list) !== card.doc.data.checkout_hash;
  } catch {
    return true;
  }
}

// --- Identity ------------------------------------------------------------------------------------

export function identity(card, plan, { ref = card.delivery, hash = card.doc.data.checkout_hash || "", round = card.log.filter((e) => e.to === "review").length } = {}) {
  return sha(JSON.stringify([card.id, ref, ref === "checkout" ? hash : "", round,
    plan.tasks.map((t) => [t.text, t.state, t.why]), plan.checks.map((c) => [c.kind, c.text, c.state, c.proof?.command || "", c.proof?.result || c.result])]), 8);
}

// The delivery of a card in Review or Done, as it is now. `changed` says why it is no longer the one
// that was delivered ("" when it still is).
export function deliveryOf(repo, card, plan, { checkFiles = card.stage === "review" } = {}) {
  if (!["review", "done"].includes(card.stage)) return null;
  const now = identity(card, plan);
  const stored = card.doc.data.delivery_id || "";
  const unknown = checkFiles && card.delivery === "checkout" && !card.doc.data.checkout_hash;
  const filesChanged = () => {
    const files = differentFiles(repo, card.doc.data);
    return `the delivered files changed${files.length ? ` (${someFiles(files)})` : ""}`;
  };
  const changed = unknown ? "the delivered files cannot be compared (there is no record of them)" : checkFiles && checkoutChanged(repo, card) ? filesChanged() : stored && stored !== now ? "the Plan changed" : "";
  return {
    id: stored || now, ref: card.delivery, commit: card.doc.data.delivery_commit || "", changed,
    pending: plan.checks.filter((c) => c.state !== "passed").map((c) => ({ text: c.text, state: c.state, kind: c.kind })),
  };
}
