# The format of `.decizo/`

Plain Markdown, versioned in Git unless the user chose otherwise. `decizo` writes the card files; you and the user edit the rest.

```text
.decizo/
├── README.md            what is here, for any agent (written by init)
├── config               the preferences of this project
├── areas.md             the areas, one per line
├── project/
│   ├── index.md         goal, audience, guidelines, list of sections
│   ├── <section>.md
│   └── <area>.md        goal, scope and guidelines of an area
├── cards/<id>/
│   ├── <id>.md          the card: facts, questions, decisions, notes, history
│   ├── design.md        the Design, for the user
│   ├── plan.md          the Plan, for the agent
│   └── refs/            prototypes, images, long material
├── refs/                long material that belongs to no card
└── .cache/              not in Git: lock, marks, what was read
```

An id has lowercase letters, numbers and hyphens. The folder and the card file have the same name.

## The preferences (`config`)

One `key: value` per line. `#` starts a comment. The user can change it at any time.

| Key | Meaning | Default |
|---|---|---|
| `lang` | language of the cards | `en` |
| `git` | whether `.decizo/` goes in Git: `yes` or `no` | `yes` |
| `wip.building` | cards in building before a notice | 2 |
| `wip.review` | deliveries in review before a notice | 3 |
| `stale.days` | days without change before a card counts as stopped | 14 |

`decizo init` asks for `lang` and `git` in a new project and writes the rest with the defaults. A project without `git` is in Git, and nobody is asked.

To change `git` later, use `decizo init --git <yes|no> --user-said "..."` and not the file: the command also makes Git ignore the folder, or stop ignoring it. If Git already follows `.decizo/`, it says what is left to do, which needs the user's ok. What was already pushed stays in the history.

## The card (`<id>.md`)

Only the commands write it. This is what they write:

```markdown
---
id: open-reading
title: Open reading
summary: Read any chapter without an account
status: shaping
area: site
next: write the Plan
follows: [first-version]
created_at: 2027-01-04
updated_at: 2027-01-05
seq: 1
---

## Open Questions
- [x] Is reading free? — options: Yes | Only the first chapter <!-- ^q1a2 -->
- [ ] Keep the progress without an account? <!-- ^q3b4 -->

## Decisions
- 2027-01-04: [decision] Yes. — why: "People have to like it first" — q: ^q1a2 (user, chat "yes, free") ^d5c6 #s1

## Notes
- 2027-01-05: [note] Two old links use the number of the chapter. (agent, cli) ^n7d8

## Log
- 2027-01-04: new -> idea by=agent via=cli
- 2027-01-04: idea -> shaping by=agent via=cli
```

- **`^d5c6`** names a line anywhere. **`#s1`** is the number of the decision in this card.
- `(user, chat "...")` holds the literal words of the user; `(user, board)` was a click of theirs.
- A replaced line stays, struck, and points to the new one: `- ~~2027-01-04: ... ^d5c6~~ → ^e9f0`.
- Limits: question 300 characters, answer option 120, decision 500, note 400, reason 300.
- `area` takes one area or a list, `area: [site, app]`. The first is the main one: it gives the color and the icon.
- Fields decizo adds: `hold` and `resume_when` (paused), `rank` (place in the queue), `design_ok` (the text of the Design from which the user let the Plan be written, or the work start), `delivery`, `delivery_id`, `checkout_hash`, `checkout_paths` and `checkout_marks` (the files of a delivery without a commit), `approved`.

## The Design (`design.md`)

How to write it: [writing.md](writing.md). Free text, in the language of the project. decizo looks at three things: the decisions it cites (`^d5c6`), links and images that exist, and these headings, in English or Portuguese:

| Heading | Also accepted |
|---|---|
| `## Overview` | Summary, Visão geral, Resumo |
| `## How it works` | Como funciona |
| `## Prototype` | Protótipo |
| `## Decisions` | Decisões |
| `## Out of scope` | Fora do escopo |

A decision recorded with `--no-design-change "why"` does not have to be cited. A link to a section of the Project (`../../project/architecture.md#data`) shows on the board as something the card uses.

Diagrams are Mermaid flowcharts: `flowchart LR` or `TD`, nodes `A[Text]`, `A(Text)`, `A{Question?}`, arrows `-->`, `-->|label|`. The board draws them; other kinds show as text.

## The Plan (`plan.md`)

```markdown
---
plan_seq: 1
---

## Goal
Any chapter opens without an account.

## Approach
One address for each chapter; progress stays in the browser.

## Tasks
- [x] Address by name
- [/] Keep the progress
- [ ] Redirect the old links
- [x] ~~Import from the old site~~ — skipped: nobody used it

## Tests
- [x] A chapter opens without an account — evidence: npm test → 14 passed
- [ ] An old link reaches the chapter

## Screens
- [x] Chapter, compared with refs/chapter.png — evidence: looked at 390 and 1280 px → same layout

## Try it
1. Open any chapter in a private window
```

- **Other sections** (`Files`, `Interfaces`, `Limits`) are free text: decizo does not ask for them. When to use each one: [writing.md](writing.md).
- **`plan_seq`** is the number of the last decision the Plan takes into account. `check` says when it is behind.
- **Tasks:** `[ ]` to do, `[/]` doing, `[x]` done; dropped ones carry the reason.
- **Checks** are the lines of `Tests`, `Screens` and `How to check`. A proof is `— evidence: <command or what was done> → <result>`. A failure is `— failed: <what happened>`. Unchecked means not verified. Each line needs its own words.
- **`## How to check`** is for work without code; it needs a line saying why there is no automated test.
- When the user asks for changes, each one becomes a task and each proof turns into `— previous: ...`, which is only a memory.
- Accepted headings in Portuguese: Objetivo, Abordagem, Tarefas, Testes, Telas, Como conferir, Como testar.

## The Project (`project/index.md`)

```markdown
# Project

## Goal
People learn a subject by reading and doing.

## Audience
Curious adults, on a phone.

## Guidelines
- 2027-01-04: [guideline] Everything works on a phone first. (user, chat "phone first, always") ^g1h2

## Sections
- [Architecture](architecture.md) — read when: creating a module, a file or an integration
```

Goal, audience and guidelines change with `decizo project ...` and the words of the user. A section is a file you write; it may have its own `## Guidelines`. Sections say what is and what the rules are; progress stays in the cards. Keep the index to one page.

A project of decizo 2.x has `overview.md`, `rules.md`, `practices.md`, `glossary.md`, `architecture.md` and `personas.md` instead. They are read as they are, and `index.md` is written at the first change.

## Areas and configuration

`areas.md`, one per line: `- site | Site | What readers see | teal | square`. Colors: amber, teal, sky, violet, orange, slate, lime, rose. Shapes: circle, square, triangle, diamond, hexagon, star. Add `| retired` at the end to close one, or `| grouping` for one that is only a name and a color.

The text of an area is the section of the Project with the same name, `project/<slug>.md`. It counts when it has a Goal:

| Heading | Also accepted |
|---|---|
| `## Goal` | Objetivo |
| `## Scope` | Escopo |
| `## Out of scope` | Fora do escopo |
| `## Ends when` | Termina quando. Only in an epic; empty means "when all its cards are done" |
| `## Guidelines` | Diretrizes |

How to define, use and close an area: [areas.md](areas.md).

`config`:

```text
lang: en
wip.building: 2
wip.review: 3
stale.days: 14
```

## What `check` finds

`decizo check <id>` gives what the card needs for its next stage. It also puts the card where it belongs: in ready when the user let the Plan be written, the Design is still that text, both documents are complete and no question is open; back in shaping when one of these is no longer true. `--dry-run` only says it. A paused card does not enter ready. `decizo check` looks at the whole project, writes nothing and ends with an error code when something is wrong: a card that does not match its folder, a delivery that does not exist, a link between cards that leads nowhere or goes in a circle, a decision or an approval that no command wrote, a delivery changed after the approval, an id used twice, a document that is a link to somewhere outside `.decizo/`.

A record written on another computer has no local proof of who wrote it; `check` does not treat that as an error once it is in Git.
