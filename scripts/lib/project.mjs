// The Project: what holds for every card. index.md is short and always read (goal, audience, guidelines and
// the list of sections with "read when"); each section is a file, read by excerpt when a card needs it.
// A project of an older decizo has no index.md: the index is put together from its files at each reading
// and only written when someone changes the Project.
import fs from "node:fs";
import path from "node:path";
import { SLUG, actorOf, anchor, assertReady, docText, fail, fences, needsUser, oneLine, parseDoc, paths, readAreas, readConfig, readText, relative, sectionsOf, today, transaction } from "./store.mjs";
import { git as gitRun } from "./delivery.mjs";
import { formatMemory, newId, parseMemory } from "./memory.mjs";

const INDEX = {
  goal: "goal", objetivo: "goal", audience: "audience", publico: "audience", "for-whom": "audience", "para-quem": "audience",
  guidelines: "guidelines", diretrizes: "guidelines", sections: "sections", secoes: "sections",
};
const AREA = {
  goal: "goal", objetivo: "goal", scope: "scope", escopo: "scope", "out-of-scope": "out", "fora-do-escopo": "out",
  "ends-when": "ends", "termina-quando": "ends",
};
const TITLES = {
  en: { goal: "Goal", audience: "Audience", guidelines: "Guidelines", sections: "Sections", when: "read when",
    scope: "Scope", out: "Out of scope", area: "working on a card of this area", end: 'Add "## Ends when" only if this area ends.' },
  pt: { goal: "Objetivo", audience: "Público", guidelines: "Diretrizes", sections: "Seções", when: "ler quando",
    scope: "Escopo", out: "Fora do escopo", area: "trabalhar num cartão desta área", end: 'Adicione "## Termina quando" apenas se esta área tiver fim.' },
};
// The files of an older decizo that still hold something to read, and when to read each.
const OLD = {
  architecture: { en: ["Architecture", "creating a module, a file or an integration"], pt: ["Arquitetura", "criar módulo, arquivo ou integração"] },
  glossary: { en: ["Glossary", "naming something in the product or in a text"], pt: ["Glossário", "dar nome a algo no produto ou num texto"] },
  overview: { en: ["Scope", "deciding whether something belongs to the product"], pt: ["Escopo", "decidir se algo faz parte do produto"] },
  rules: { en: ["Guidelines by area", "working in an area with its own guidelines"], pt: ["Diretrizes por área", "mexer numa área com diretrizes próprias"] },
  practices: { en: ["Development practices", "changing code"], pt: ["Práticas de desenvolvimento", "mudar código"] },
  personas: { en: ["Personas", "thinking about who uses the product"], pt: ["Personas", "pensar em quem usa o produto"] },
};

const langOf = (repo) => (readConfig(repo).lang === "pt" ? "pt" : "en");
const indexFile = (repo) => path.join(paths(repo).project, "index.md");
const body = (doc, s) => doc.lines.slice(s.start + 1, s.end).join("\n").replace(/<!--[\s\S]*?-->/g, "").trim();
const textOf = (doc, parts, key) => parts.filter((s) => s.key === key).map((s) => body(doc, s)).filter(Boolean).join("\n\n");
const sectionText = (doc, aliases, key) => textOf(doc, sectionsOf(doc, aliases), key);

// "- r577 · must · active · scope: all — text", with its from/said line below.
function oldRules(text) {
  const lines = String(text || "").split(/\r?\n/);
  return lines.flatMap((line, i) => {
    const m = line.match(/^- ([a-z][a-z0-9]{2,7}) · (must|should) · active · scope:\s*(.+?)\s+—\s+(.+)$/);
    if (!m || /^k\d\d$/.test(m[1])) return [];
    let said = "";
    for (let j = i + 1; j < lines.length && /^\s+\S/.test(lines[j]); j += 1) {
      const q = lines[j].match(/said:\s*("(?:[^"\\]|\\.)*")/);
      if (q) {
        try {
          said = JSON.parse(q[1]);
        } catch {
          said = q[1].slice(1, -1);
        }
      }
    }
    return [{ id: m[1], at: i, strength: m[2], scope: m[3].split(",").map((s) => s.trim()), text: m[4].trim(), quote: said, by: "user", section: "" }];
  });
}

// Only what holds everywhere and always goes into the index; the index has no word for the rest.
const moves = (g) => g.scope.includes("all") && g.strength === "must";
const empty = (text) => !String(text || "").replace(/<!--[\s\S]*?-->/g, "").split("\n").some((l) => l.trim() && !/^#/.test(l));

function guidelinesIn(text, section = "") {
  const doc = typeof text === "string" ? parseDoc(text) : text;
  const fenced = fences(doc.lines);
  return sectionsOf(doc, INDEX).filter((s) => s.key === "guidelines").flatMap((s) => doc.lines.slice(s.start + 1, s.end)
    .flatMap((l, k) => {
      const raw = fenced[s.start + 1 + k] ? "" : l.match(/^\s*[-*]\s+(.+?)\s*$/)?.[1];
      return raw ? [{ ...parseMemory(raw), at: s.start + 1 + k, section, strength: "must", scope: ["all"] }] : [];
    }).filter((g) => !g.replacedBy && !g.raw.startsWith("~~")));
}

export function emptyArea({ slug, name = "", purpose = "", grouping = false, retired = false }) {
  return { slug, name, purpose, defined: false, grouping, retired, epic: false, goal: "", scope: "", out: "", ends: "", file: "" };
}

// A matching section stays an ordinary section until someone writes the goal.
function projectAreas(repo, sections, docs) {
  return readAreas(repo).map((a) => {
    const doc = docs.get(a.slug);
    if (!doc) return emptyArea(a);
    const parts = sectionsOf(doc, AREA);
    const text = (key) => textOf(doc, parts, key);
    const goal = text("goal");
    if (!goal) return emptyArea(a);
    const section = sections.find((s) => s.slug === a.slug);
    section.area = true;
    return { ...emptyArea(a), defined: true, epic: parts.some((s) => s.key === "ends"),
      goal, scope: text("scope"), out: text("out"), ends: text("ends"), file: section.file };
  });
}

export const needsDefinition = (a) => !a.defined && !a.grouping && !a.retired;

export function readProject(repo) {
  const p = paths(repo);
  const lang = langOf(repo);
  const text = readText(indexFile(repo));
  const at = (name) => readText(path.join(p.project, `${name}.md`));
  if (text === null) {
    const overview = parseDoc(at("overview") || "");
    const rules = [...oldRules(at("rules")), ...oldRules(at("practices"))];
    const sections = Object.entries(OLD).filter(([slug]) => {
      if (slug === "rules") return oldRules(at("rules")).some((r) => !moves(r));
      if (slug === "practices") return oldRules(at("practices")).length > 0;
      if (slug === "overview") return ["in-scope", "out-of-scope", "success", "dentro-do-escopo", "fora-do-escopo", "sucesso"].some((k) => sectionText(overview, { [k]: "x" }, "x"));
      return !empty(at(slug));
    }).map(([slug, words]) => ({ slug, title: words[lang][0], when: words[lang][1], file: relative(repo, path.join(p.project, `${slug}.md`)), exists: true }));
    return {
      lang, exists: false, goal: sectionText(overview, INDEX, "goal"), audience: sectionText(overview, INDEX, "audience"),
      guidelines: rules, sections, areas: readAreas(repo).map(emptyArea), unlisted: [], empty: !rules.length && !sections.length && !sectionText(overview, INDEX, "goal"),
    };
  }
  const doc = parseDoc(text);
  const docs = new Map();
  const sections = sectionsOf(doc, INDEX).filter((s) => s.key === "sections").flatMap((s) => doc.lines.slice(s.start + 1, s.end)).flatMap((l) => {
    const m = l.match(/^\s*[-*]\s+\[([^\]]+)\]\(([a-z0-9][a-z0-9-]*)\.md\)\s*(?:—\s*(?:read when|ler quando)?\s*:?\s*(.*))?$/i);
    if (!m) return [];
    const source = at(m[2]);
    if (source !== null) docs.set(m[2], parseDoc(source));
    return [{ slug: m[2], title: m[1], when: (m[3] || "").trim(), file: relative(repo, path.join(p.project, `${m[2]}.md`)), exists: source !== null }];
  });
  const listed = new Set(sections.map((s) => s.slug));
  let files = [];
  try {
    files = fs.readdirSync(p.project).filter((f) => /^[a-z0-9][a-z0-9-]*\.md$/.test(f)).map((f) => f.slice(0, -3));
  } catch {
    /* no folder */
  }
  return {
    lang, exists: true, goal: sectionText(doc, INDEX, "goal"), audience: sectionText(doc, INDEX, "audience"),
    // What the index did not take from an older decizo (a guideline of one area, a preference) still holds
    // where it was written.
    guidelines: [...guidelinesIn(text), ...sections.flatMap((s) => guidelinesIn(docs.get(s.slug) || "", s.slug)),
      ...["rules", "practices"].flatMap((name) => oldRules(at(name))).filter((r) => !text.includes(`^${r.id}`))],
    sections, areas: projectAreas(repo, sections, docs), unlisted: files.filter((f) => f !== "index" && !listed.has(f) && !(f in OLD)), empty: false,
  };
}

// The guidelines that hold for a card: the general ones, those of its areas and those of the sections its Design uses.
export function guidelinesFor(project, { area = "", areas = area ? [area] : [], uses = [] } = {}) {
  const defined = new Set((project.areas || []).filter((a) => a.defined).map((a) => a.slug));
  return project.guidelines.filter((g) => {
    if (!g.section) return g.scope.includes("all") || areas.some((slug) => g.scope.includes(slug));
    return (defined.has(g.section) && areas.includes(g.section)) || uses.some((u) => u.split("#")[0] === g.section);
  });
}

// One section, or one heading of it. Without a heading, a long section gives its list of headings.
export function readSection(repo, slug, heading = "", { full = false } = {}) {
  const project = readProject(repo);
  const found = project.sections.find((s) => s.slug === slug || anchor(s.title) === anchor(slug));
  if (!found) fail(`There is no section "${slug}".${project.sections.length ? ` Sections: ${project.sections.map((s) => s.slug).join(", ")}.` : ""}`, { code: "not_found" });
  const text = readText(path.join(paths(repo).project, `${found.slug}.md`));
  if (text === null) fail(`The section "${found.slug}" is in the index, but ${found.file} does not exist.`);
  const doc = parseDoc(text);
  const fenced = fences(doc.lines);
  const heads = doc.lines.flatMap((l, i) => {
    const m = i >= doc.head && !fenced[i] && l.match(/^(#{2,4})\s+(.+?)\s*#*\s*$/);
    return m ? [{ at: i, level: m[1].length, title: m[2] }] : [];
  });
  if (heading) {
    const want = anchor(heading);
    const at = heads.findIndex((h) => anchor(h.title) === want);
    if (at < 0) fail(`"${found.slug}" has no heading "${heading}". It has: ${heads.map((h) => h.title).join(", ") || "none"}.`, { code: "not_found" });
    const end = heads.slice(at + 1).find((h) => h.level <= heads[at].level)?.at ?? doc.lines.length;
    return { ...found, heading: heads[at].title, text: doc.lines.slice(heads[at].at, end).join("\n").trim(), headings: [] };
  }
  const all = doc.lines.slice(doc.head).join("\n").replace(/<!--[\s\S]*?-->/g, "").trim();
  const long = !full && all.length > 3000 && heads.length > 1;
  return { ...found, heading: "", text: long ? doc.lines.slice(doc.head, heads[0].at).join("\n").replace(/<!--[\s\S]*?-->/g, "").trim() : all, headings: long ? heads.filter((h) => h.level === 2).map((h) => h.title) : [] };
}

// A "uses" entry of a Design ("architecture" or "architecture#Data") that points nowhere.
export function badUses(repo, uses) {
  return uses.filter((u) => {
    const [slug, ...rest] = u.split("#");
    try {
      readSection(repo, slug, rest.join("#"));
      return false;
    } catch {
      return true;
    }
  });
}

// --- Changing the Project ------------------------------------------------------------------------

function render(project) {
  const t = TITLES[project.lang];
  return ["# Project", "", `## ${t.goal}`, project.goal, "", `## ${t.audience}`, project.audience, "", `## ${t.guidelines}`,
    ...project.guidelines.filter((g) => !g.section && moves(g)).map((g) => `- ${formatMemory({ date: g.date || today(), kind: "guideline", text: g.text, actor: { by: "user", via: g.via || "chat", quote: g.quote }, id: g.id })}`),
    "", `## ${t.sections}`, ...project.sections.map((s) => `- [${s.title}](${s.slug}.md) — ${t.when}: ${s.when}`), ""].join("\n");
}

export const emptyIndex = (lang) => render({ lang: lang === "pt" ? "pt" : "en", goal: "", audience: "", guidelines: [], sections: [] });

export function changeProject(repo, { goal, audience, guideline, section = "", replaces, retire, newSection, title, when, via = "cli", userSaid, dryRun = false, now = new Date() }) {
  assertReady(repo);
  const actor = actorOf({ via, userSaid });
  const wants = [goal, audience, guideline, retire, newSection].filter((x) => x !== undefined);
  if (!wants.length) fail("Nothing to change.");
  if (actor.by !== "user") fail(needsUser("What holds for the whole project"));
  return transaction(repo, { dryRun }, (tx) => {
    const project = readProject(repo);
    const doc = parseDoc(tx.read(indexFile(repo)) ?? render(project));
    const names = TITLES[project.lang];
    const done = [];
    let created = "";
    const place = (key) => {
      const s = sectionsOf(doc, INDEX).find((x) => x.key === key);
      if (s) return s;
      doc.lines.push(`## ${names[key]}`, "");
      return sectionsOf(doc, INDEX).find((x) => x.key === key);
    };
    const add = (target, key, line) => {
      const s = key === "own" ? target : place(key);
      let end = s.end;
      while (end > s.start + 1 && !doc.lines[end - 1].trim()) end -= 1;
      doc.lines.splice(end, 0, line);
    };
    for (const [key, value] of [["goal", goal], ["audience", audience]]) {
      if (value === undefined) continue;
      const clean = String(value).trim();
      if (!clean || clean.length > 1200) fail(`The ${key} needs from 1 to 1,200 characters.`);
      if (/^#{1,2}\s/m.test(clean)) fail(`The ${key} cannot have headings.`);
      const s = place(key);
      doc.lines.splice(s.start + 1, s.end - s.start - 1, ...clean.split(/\r?\n/), "");
      done.push(key);
    }
    if (newSection !== undefined) {
      if (!SLUG.test(newSection) || newSection === "index") fail(`Invalid section name "${newSection}". Use lowercase letters, numbers and hyphens.`);
      if (project.sections.some((s) => s.slug === newSection)) fail(`There is already a section "${newSection}".`);
      const area = project.areas.find((a) => a.slug === newSection);
      const name = oneLine(title ?? area?.name);
      const reading = oneLine(when ?? (area && names.area));
      if (!name || !reading) fail("A new section needs --title and --when (when an agent should read it).");
      const file = path.join(paths(repo).project, `${newSection}.md`);
      if (tx.read(file) === null) {
        const headings = area ? ["", `## ${names.goal}`, "", `## ${names.scope}`, "", `## ${names.out}`, "", `<!-- ${names.end} -->`, "", `## ${names.guidelines}`, ""] : [];
        tx.write(file, [`# ${name}`, ...headings].join("\n") + "\n");
      }
      add(null, "sections", `- [${name}](${newSection}.md) — ${names.when}: ${reading}`);
      done.push(`section ${newSection}`);
    }
    // A guideline is written where it holds: in the index, or in the section it belongs to.
    const inSection = section ? project.sections.find((s) => s.slug === section) || fail(`There is no section "${section}".`) : null;
    const strike = (ref, to) => {
      const id = String(ref).replace(/^\^/, "");
      for (const file of [indexFile(repo), ...project.sections.map((s) => path.join(paths(repo).project, `${s.slug}.md`))]) {
        const own = file === indexFile(repo) ? doc : parseDoc(tx.read(file) || "");
        const i = guidelinesIn(own).find((g) => g.id === id)?.at;
        if (i === undefined) continue;
        const [, prefix, rest] = own.lines[i].match(/^(\s*[-*]\s+)(.+?)\s*$/);
        own.lines[i] = `${prefix}~~${rest}~~${to ? ` → ^${to}` : ` — retired ${today(now)}${actor.quote ? ` ${JSON.stringify(actor.quote)}` : ""}`}`;
        if (own !== doc) tx.write(file, docText(own));
        return;
      }
      for (const file of ["rules", "practices"].map((name) => path.join(paths(repo).project, `${name}.md`))) {
        const text = tx.read(file) || "";
        const old = !docText(doc).includes(`^${id}`) && oldRules(text).find((r) => r.id === id);
        if (!old) continue;
        const lines = text.split("\n");
        lines[old.at] = `${lines[old.at].replace(" · active · ", " · retired · ").trimEnd()}${to ? ` → ^${to}` : ` — retired ${today(now)}${actor.quote ? ` ${JSON.stringify(actor.quote)}` : ""}`}`;
        tx.write(file, lines.join("\n"));
        return;
      }
      fail(`There is no guideline ^${id} in use.`, { code: "not_found" });
    };
    if (guideline !== undefined) {
      const clean = oneLine(guideline);
      if (!clean || clean.length > 400) fail("A guideline needs from 1 to 400 characters.");
      created = newId(repo, tx);
      const line = `- ${formatMemory({ date: today(now), kind: "guideline", text: clean, actor, id: created })}`;
      if (replaces) strike(replaces, created);
      if (inSection) {
        const file = path.join(paths(repo).project, `${section}.md`);
        const own = parseDoc(tx.read(file) || "");
        const s = sectionsOf(own, INDEX).find((x) => x.key === "guidelines");
        if (!s) {
          while (own.lines.length && !own.lines.at(-1).trim()) own.lines.pop();
          own.lines.push("", `## ${names.guidelines}`, line, "");
        } else {
          let end = s.end;
          while (end > s.start + 1 && !own.lines[end - 1].trim()) end -= 1;
          own.lines.splice(end, 0, line);
        }
        tx.write(file, docText(own));
      } else add(null, "guidelines", line);
      done.push(`guideline ^${created}`);
    }
    if (retire !== undefined) {
      strike(retire, "");
      done.push(`guideline ^${String(retire).replace(/^\^/, "")} retired`);
    }
    tx.write(indexFile(repo), docText(doc));
    if (via === "board") tx.append(paths(repo).activity, `${JSON.stringify({ ts: now.toISOString(), kind: "write", source: "ui", action: "project", item: "", summary: done.join(", ") })}\n`);
    return { guideline: created, changed: done, message: `Project: ${done.join(", ")}.` };
  });
}

// --- init ----------------------------------------------------------------------------------------

const README = {
  en: `# .decizo — the record of the product

Written by decizo init. It serves any agent, with or without the decizo skill.

- \`project/index.md\` — read it before any work: goal, audience, guidelines and the list of sections, each with when to read it.
- \`cards/<id>/\` — one card per folder: \`<id>.md\` (stage, questions, decisions, notes and history; written only by the decizo commands), \`design.md\` (the Design, for the user), \`plan.md\` (the Plan, for the agent) and \`refs/\`.
- \`areas.md\` — the areas of the product, one per line. \`config\` — language, whether this folder goes in Git, and limits.

Stages: idea, shaping, ready, building, review, done (and archived). Decisions and approvals belong to the user and carry their literal words. Before working on a card, run \`decizo brief <id>\`; to see whether it can move, \`decizo check <id>\`.
`,
  pt: `# .decizo — o registro do produto

Escrito pelo decizo init. Serve a qualquer agente, com ou sem o skill do decizo.

- \`project/index.md\` — leia antes de qualquer trabalho: objetivo, público, diretrizes e a lista de seções, cada uma com quando ler.
- \`cards/<id>/\` — um cartão por pasta: \`<id>.md\` (etapa, perguntas, decisões, notas e histórico; só os comandos do decizo escrevem), \`design.md\` (o Design, para o usuário), \`plan.md\` (o Plan, para o agente) e \`refs/\`.
- \`areas.md\` — as áreas do produto, uma por linha. \`config\` — idioma, se esta pasta vai para o Git, e limites.

Etapas: idea, shaping, ready, building, review, done (e archived). Decisões e aprovações são do usuário e levam a frase literal dele. Antes de trabalhar num cartão, rode \`decizo brief <id>\`; para saber se ele pode avançar, \`decizo check <id>\`.
`,
};
const BLOCK = {
  en: "This project keeps the state of the product in `.decizo/`. Before working, read `.decizo/README.md` and `.decizo/project/`; for a card, run `decizo brief <id>`.",
  pt: "Este projeto guarda o estado do produto em `.decizo/`. Antes de trabalhar, leia `.decizo/README.md` e `.decizo/project/`; para um cartão, rode `decizo brief <id>`.",
};

// Only the block between two lines that are the marks and nothing else is ours; the marks quoted in a
// sentence or in an example are the reader's text.
function withBlock(text, block) {
  const lines = text.split("\n");
  const fenced = fences(lines);
  const is = (i, mark) => !fenced[i] && lines[i].trim() === mark;
  const end = lines.findIndex((_, i) => is(i, "<!-- /decizo -->") && lines.slice(0, i).some((_l, k) => is(k, "<!-- decizo -->")));
  if (end < 0) return `${text.trimEnd()}\n\n${block}\n`;
  const start = lines.slice(0, end).findLastIndex((_, k) => is(k, "<!-- decizo -->"));
  const eol = lines[start].endsWith("\r") ? "\r" : "";
  return [...lines.slice(0, start), ...block.split("\n").map((l) => l + eol), ...lines.slice(end + 1)].join("\n");
}

const LOCAL = {
  en: " The folder stays out of Git: another copy of the project may not have it.",
  pt: " A pasta fica fora do Git: outra cópia do projeto pode não ter essa pasta.",
};
const ABOUT_GIT = [
  ".decizo/ keeps the literal words of the user, the decisions and the notes. In Git, whoever reads the repository reads them, and deleting a file after a push does not take it out of the history.",
  "Out of Git, the record stays only in this folder: it does not reach another machine, other people or a git worktree, and it has no backup (git clean -x deletes it).",
];

// What the user has to choose before a new project gets its .decizo/. Nothing is written.
function initQuestions(repo, { lang, git, config }) {
  const questions = [
    ...(lang ? [] : [{ option: "--lang <pt|en>", question: "Which language are the cards written in?" }]),
    ...(git ? [] : [{ option: "--git <yes|no> --user-said \"...\"", question: "Does .decizo/ go in Git?", explain: ABOUT_GIT,
      recommend: "no in a public repository, yes in a private one. Find out which one it is; if you cannot, ask." }]),
  ];
  const limits = { "wip.building": config.building, "wip.review": config.review, "stale.days": config.staleDays };
  const command = `decizo init --lang ${lang || "<pt|en>"} --git ${git || "<yes|no>"} --user-said "<their words>"`;
  const mentioned = /^<!-- decizo -->\s*$/m.test(readText(path.join(paths(repo).root, "AGENTS.md")) || "");
  const message = ["Nothing was created yet. Ask the user:",
    ...questions.flatMap((q, i) => [`${i + 1}. ${q.question} (${q.option})`, ...(q.explain || []).map((x) => `   - ${x}`), ...(q.recommend ? [`   - Recommend: ${q.recommend}`] : [])]),
    "", `Then run: ${command}`,
    `Tell them the limits too; they are in .decizo/config and can be changed there: ${config.building} cards in building, ${config.review} in review, a notice after ${config.staleDays} days without change.`].join("\n");
  return { created: false, questions, limits, command, message,
    warnings: mentioned ? ["AGENTS.md already mentions decizo: the record may be out of Git, in another copy of this project. Ask the user before starting a new one."] : [] };
}

// Changes one key and keeps the rest of the file, comments included.
function withKey(text, key, value, comment = "") {
  const line = `${key}: ${value}${comment ? ` # ${comment}` : ""}`;
  const found = new RegExp(`^${key.replace(".", "[._]")}\\s*:.*$`, "mi");
  if (found.test(text)) return text.replace(found, () => line);
  return `${text}${text && !text.endsWith("\n") ? "\n" : ""}${line}\n`;
}

// `*` ignores the whole folder, this file included, without touching the .gitignore of the project.
function ignoreRules(text, git) {
  const lines = text.split("\n").filter((l) => git !== "yes" || l.trim() !== "*");
  if (lines.at(-1) === "") lines.pop();
  if (!lines.some((l) => /^\.cache\/?$/.test(l.trim()))) lines.push(".cache/");
  if (git === "no" && !lines.some((l) => l.trim() === "*")) lines.push("*");
  return `${lines.join("\n")}\n`;
}

export function init(repo, { lang, git, userSaid, dryRun = false } = {}) {
  const p = paths(repo);
  if (lang !== undefined && !/^[a-z]{2}$/.test(lang)) fail("--lang takes a two-letter code, such as pt or en.");
  if (git !== undefined && !["yes", "no"].includes(git)) fail("--git takes yes or no: whether .decizo/ goes in Git.");
  if (git === undefined && userSaid !== undefined) fail("--user-said goes with --git.");
  const actor = actorOf({ userSaid });
  if (git !== undefined && actor.by !== "user") fail(needsUser("Whether .decizo/ goes in Git"));
  const started = fs.existsSync(p.cards);
  const agents = path.join(p.root, "AGENTS.md");
  const config = readConfig(repo);
  if (!started && !((lang || config.lang) && (git || config.git))) return initQuestions(repo, { lang: lang || config.lang, git: git || config.git, config });
  const language = lang || config.lang || "en";
  const inGit = git || config.git;
  const words = language === "pt" ? "pt" : "en";
  if (fs.lstatSync(agents, { throwIfNoEntry: false })?.isSymbolicLink()) fail("AGENTS.md is a link; decizo does not write through it.");
  const tracked = git === "no" && Boolean(gitRun(repo, ["ls-files", "-z", "--", ".decizo"]));
  if (!dryRun) fs.mkdirSync(p.cards, { recursive: true });
  return transaction(repo, { dryRun, outside: [agents] }, (tx) => {
    tx.write(path.join(p.base, ".gitignore"), ignoreRules(tx.read(path.join(p.base, ".gitignore")) || "", inGit));
    let text = tx.read(p.config) || "";
    if (config.lang !== language) text = withKey(text, "lang", language);
    if (git) text = withKey(text, "git", git, `said: ${JSON.stringify(actor.quote)}`);
    if (!started) for (const [key, value] of [["wip.building", config.building], ["wip.review", config.review], ["stale.days", config.staleDays]]) text = withKey(text, key, value);
    tx.write(p.config, text);
    if (!fs.existsSync(p.project)) tx.write(indexFile(repo), emptyIndex(language));
    tx.write(path.join(p.base, "README.md"), README[words]);
    const block = `<!-- decizo -->\n## decizo\n\n${BLOCK[words]}${inGit === "no" ? LOCAL[words] : ""}\n<!-- /decizo -->`;
    const now = tx.read(agents);
    tx.write(agents, now === null ? `${block}\n` : withBlock(now, block));
    const state = started ? "decizo is up to date in this project." : "decizo is ready in this project. Next: decizo new <id> --title \"...\" --summary \"...\"";
    return { created: !started, message: `${state}${inGit === "no" ? " .decizo/ stays out of Git." : ""}`, lang: language, git: inGit || "yes",
      warnings: tracked ? ["Git already follows .decizo/, so it still goes in the commits. With the user's ok, run: git rm -r --cached .decizo (the files stay on the disk). What was already pushed stays in the history."] : [] };
  });
}
