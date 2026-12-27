---
name: decizo
description: >
  Keeps the state of a product inside its repository (.decizo/): ideas, what is being defined, the approved queue, what is being built, what waits for the user's approval, their decisions in their own words, and a Design and a Plan for each card, with a local board. Use when the user asks where the product stands, what is left to decide, what comes next or what they have to approve; wants to note an idea, a decision or a design; resumes work from another session; starts or delivers work in a repository that has .decizo/; or asks for the board. Not for the small steps of one session, which stay in the agent's own task list.
---

# decizo

The user decides in the chat and reads on the board. You keep the record, by commands and by editing two files. Speak the user's language; write cards in the language of the project (`lang` in `.decizo/config`).

Run `decizo <command>`. Without that shortcut, use `node <plugin>/scripts/decizo.mjs`, where `<plugin>` is two folders above this file. Add `--repo <folder>` when outside the repository. `decizo <command> --help` shows the options.

## The rules that matter

1. **Decisions and approvals belong to the user.** `--user-said "..."` carries their literal words. Never invent, translate, shorten or paraphrase them; never decide in their place, and never click the board for them. What you observe or suggest is a note.
2. **Before working on a card**, run `decizo brief <id>`. Before a new idea or question, run `decizo recall "<subject>"`: it may be decided already.
3. **Record when it happens**, without asking permission to record: a decision when the user makes it, a task when it is finished.
4. **Never edit `cards/<id>/<id>.md` by hand.** You do edit `design.md` and `plan.md` next to it, and then run `decizo check <id>`.
5. **A refusal is information.** Fix what it lists. Do not look for a way around it.

## Starting a session

- The user came with a task: read `decizo status` and the card in silence. Speak only of what touches the task.
- The user came without one: say in a few lines what waits for them, what is going on and what is next. At most three questions.
- `decizo status --seen` lists what the user did on the board and marks it as read.
- No `.decizo/` and the work is about a product: offer to start it. `decizo init` gives two questions, the language and whether `.decizo/` goes in Git, with what to explain. Find out if the repository is public, ask, and only then create it.

## What becomes a card

A card is for what needs a choice of the user, changes what people see in the product, or is left for later. An adjustment to something with an open card is a task of that card. A loose fix is only a commit. A new request about a finished card is a new card: `decizo new <id> ... --follows <old>`.

Before `new`, even when the user says "note this idea", look at the cards and decisions, by meaning, and choose:

- Clearly new, and one delivery: create it and tell the user.
- It looks like an existing card, or goes against a decision: create nothing, ask, and recommend.
- It has parts that could be delivered and approved one at a time: create nothing, propose an area that ends with a card for each part, and ask.

More in `../../references/shaping.md`.

## The way of a card

| Stage | Meaning | To enter it |
|---|---|---|
| idea | noted, nobody is defining it | `new` |
| shaping | being defined, with the user | the definition really started: `move <id> shaping`, and tell the user |
| ready | complete, in the user's queue | by itself, in `check <id>`: their yes to the Design, both documents complete, no open question. It leaves by itself too |
| building | being made | their order, always. "Go ahead and build it" takes a complete card straight from shaping |
| review | delivered, waiting for the user | tasks finished, proofs written, steps to try |
| done | approved. It does not reopen | they approve that delivery |
| archived | left the board | they confirm, with `--note "why"` |

**Shaping.** The definition always starts with a round of questions: read `../../references/shaping.md`. Find out the facts yourself, then ask together everything that only the user can answer now, each with the answer you recommend, in the chat and in the card (`ask`). Repeat until no answer would change the Design. In any other stage, do the same when a choice of theirs is open. Record each answer (`answer`) and other choices (`note --decision`), with `--why` when they gave a reason. If the choice does not change the Design, add `--no-design-change "why"`. Then:

1. Write only the **Design**. Sum it up in the chat (what will be made, what stays out, what you chose) and ask: is it good, and can I write the Plan? Adjust it until they say yes; no Plan before that.
2. On their yes, `set <id> --design-ok --user-said "..."`, write the **Plan** and run `check <id>`: the card goes to ready. Say how it will be proven and, if another agent will do a part, which part, which model and where it can write. Ask if you can start: their yes covers that work too.

"Plan it and build it" is the yes and the order to start: go on without asking, unless the Design changes or a question opens. Asked for the Plan with a question still open? Write it; the card waits in shaping. A Design that changes needs a new yes.

**Building.** Mark tasks in the Plan as you go (`[/]` doing, `[x]` done). The user asks for something more: add it under Tasks before you do it, even when it is small. Keep `set <id> --next "..."` true, and `--blocked "..."` when stuck. If the Design does not work in practice, stop, `move <id> shaping --note "why"`, and explain.

**Delivering.** Finished the last task? Deliver in the same turn, without asking. Waiting for the user (to try it, allow the push, merge, release or install) is what review is for: never a task of the Plan, nor a reason to stay in building. Run the tests, write each proof in the Plan (the tool that did a part may return it ready), compare each screen with the prototype. Then `move <id> review --ref commit:<sha> --note "what was delivered"`. For uncommitted work use `--ref checkout`, with one `--file <path>` for each file or folder of the card: it is required when another card is in building or review. Read what it says was left out, and tell the user if something is missing. What you could not prove stays unchecked, and you say so. A failed check cannot be delivered. If the code or the Plan changes after the delivery, deliver again.

**The answer of the user.** Show the delivery, its number and what has no proof.
- Approved: `move <id> done --delivery <number> --user-said "..."`, with one `--accept "<text of the item>"` for each item without proof that they accepted by name. Do it before you commit; after the commit of a checkout delivery, `set <id> --commit <sha>`.
- Changes: `move <id> building --adjust "..." --adjust "..." --user-said "..."`. Each one becomes a task, and the proofs have to be made again. If it changes something decided, also record the decision (`note --decision --replaces ^id`) and update the Design.

**Stopped cards.** After 14 days without change in shaping or ready, ask: resume, pause or archive? A pause needs a date or a condition: `set <id> --pause "why" --until <2027-03-01|"condition"> --user-said "..."`.

## The Design and the Plan

Read `../../references/writing.md` before writing either one.

**The Design is for the user,** in short, plain words: the problem and the result, how it works, what they decided apart from what you chose, `## Out of scope`. Cite each decision by its id (`^ab12`): that is how decizo knows the Design covers it. Rewrite it in place.

**The Plan is for the agent:** another one could build from it without asking. Real files, exact limits, testable tasks, the cases that usually break. No finished code, no vague line. A small card has a short Plan.

```markdown
---
plan_seq: 4
---
## Goal
## Approach
## Files
## Interfaces
## Limits
## Tasks
- [ ] Something to do
- [x] ~~Something dropped~~ — skipped: why
## Tests
- [x] What must hold — evidence: npm test → 12 passed
- [ ] What broke — failed: timeout on the second page
## Screens
- [ ] Home, compared with refs/home.png
## Try it
1. A step for the user
```

`plan_seq` is the number of the last decision the Plan takes into account (`brief` shows it). `Files`, `Interfaces` and `Limits` come when they help. `Screens` is needed when the Design has a prototype. For work without code, `## How to check` replaces Tests, with a line saying why there is no automated test. More in `../../references/format.md`, from the folder of this file.

## The Project

What holds for every card is in `.decizo/project/`. `brief` brings its goal and guidelines, and those of the areas of the card. Read only the sections whose "read when" matches your work: `decizo project <section> "<heading>"`. Link in the Design the sections you used.

- The user says something holds for everything: `project --guideline "..." --user-said "..."`.
- You see the need for a new section: propose it. If they agree, `project --new-section <slug> --title "..." --when "..." --user-said "..."`, then write the file.
- An area (a theme, or an epic that ends) has its own goal, scope and rules; the rules of the Project win. To create, define or close one, read `../../references/areas.md`.
- A card goes against a guideline: say it before going on. The user chooses: an exception (`note --decision --exception ^id`), another guideline (`--guideline ... --replaces ^id`) or another Design.

## Commands

| For | Commands |
|---|---|
| Finding your way | `init` `status` `brief` `recall` `project` |
| Caring for a card | `new` `set` `ask` `answer` `note` `move` |
| Checking and seeing | `check` `board` |

`decizo board --open` opens the board for the user. Start it in the background. `board --out <file.html>` writes a copy for reading.

## Ending a session

Tasks are marked, `next` is true, nothing finished is left in building, and `decizo check` has no error. `.decizo/` goes in the commits of the project, unless `.decizo/config` says `git: no`: then never add it by force. Tell the user what waits for them.
