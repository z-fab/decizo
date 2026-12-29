<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/mark-dark.svg">
    <img src="assets/mark-light.svg" alt="decizo: a card with one steady eye" width="140">
  </picture>
</p>

# decizo

[![License: MIT](https://img.shields.io/badge/license-MIT-B83A7D)](LICENSE) ![Node.js 20+](https://img.shields.io/badge/node-20%2B-B83A7D)

**Your coding agent remembers the code. decizo remembers the product: what you decided, what is being made and what waits for you.**

decizo is a plugin for Claude Code, Codex, Cursor and Antigravity. It keeps the state of your product in Markdown, inside the repository, in a folder called `.decizo/`. Your agent writes the record. You read, answer and approve in the chat or on a local board.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/board-dark.png">
    <img src="assets/board-light.png" alt="The board: one column for each stage, and the cards that wait for you" width="900">
  </picture>
</p>

You only talk to your agent, in your language:

> *"Where are we?"*
>
> *"Note an idea: share a recipe by link."*
>
> *"Let us define it."* … *"Go ahead and build it."*
>
> *"What did we decide about accounts, and why?"*

[Install](#install) · [How it works](#how-it-works) · [What you can ask](#what-you-can-ask) · [The board](#the-board) · [Limits](#what-it-does-not-do) · [Documentation](#documentation)

## Why use it

- **The next session knows.** It starts with what waits for you, what is going on and what comes next.
- **Your decisions stay yours.** They enter the record only with your own words, next to the reason. One that is replaced stays visible.
- **You read a Design, not a specification.** It says what will be made, how it works and what stays out. The tasks and tests are in a separate Plan, for the agent.
- **You approve what you saw.** An approval belongs to one Design or one delivery. If it changes, decizo asks again.
- **You know what was not proven.** It reaches you marked as such, and you accept it item by item or ask for changes.
- **It is all in your repository.** Plain Markdown, with no account and no server. decizo keeps your literal words, so at the start it asks whether the record goes in Git or stays only on your machine.

## Install

You need Git and Node.js 20 or later. There are no other dependencies.

Claude Code:

```bash
claude plugin marketplace add z-fab/decizo
claude plugin install decizo@decizo --scope user
```

Codex:

```bash
codex plugin marketplace add z-fab/decizo
codex plugin add decizo@decizo
```

Cursor: run `agent plugin marketplace add https://github.com/z-fab/decizo`, then install it from the plugins screen.

Antigravity: clone the repository and run `agy plugin install <clone-folder>`.

Then open your repository and tell your agent: *"Start decizo here."*

## How it works

Each initiative is a **card**, and it goes through these stages:

```mermaid
flowchart LR
  A[Idea] -->|define it| B[Shaping]
  B -->|Design and Plan complete| C[Ready]
  C -->|the Design changes| B
  C -->|you say go| D[Building]
  D -->|it delivers| E[Review]
  E -->|you ask for changes| D
  E -->|you approve| F(Done)
```

1. **Idea.** Something noted for later. Nobody is working on it.
2. **Shaping.** The agent finds out what it can, asks you the rest in rounds, with a recommended answer for each question, and writes the Design. When you say it is good, it writes the Plan.
3. **Ready.** Design and Plan are complete, and the card waits in your queue. It gets here by itself, and goes back if the Design changes. Nothing is built until you say so. "Plan it and build it" skips the wait.
4. **Building.** The agent works through the tasks and writes down the proof of each test.
5. **Review.** The agent says what it delivered, what has no proof and how you can try it. You approve or ask for changes.
6. **Done.** It does not reopen. A new request becomes a new card that follows this one.

Not everything is a card. A loose fix is only a commit.

## What you can ask

| Say | What happens |
| --- | --- |
| "Where are we?" | You hear what waits for you, what is going on and what comes next. |
| "Note an idea: …" | It becomes a card in Idea, and nobody starts on it. If it looks like a card you already have, the agent asks first. |
| "Let us define it." | The agent asks its questions together, with recommendations. "Yes to all" is enough. Then it sums up the Design and asks if it can write the Plan. |
| "Go ahead and build it." | The card goes to Building, with your words on record. |
| "What did we decide about …?" | You get the decision, its reason and what it replaced. |
| "Leave this one for March." | The card is paused, and decizo reminds you when the date comes. |
| "This holds for everything: …" | It becomes a guideline of the project, and the agent reads it before working on a card. |
| "Let us define this area." | Four questions, with suggested answers: goal, scope, whether it ends and its rules. Its cards then bring all that to the agent. |

## The board

Ask your agent to open the board, or run `decizo board --open`. Each card starts with your turn: what to try, what to answer and what to approve.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/card-dark.png">
    <img src="assets/card-light.png" alt="A card in Review: the steps to try, and the buttons to approve or ask for changes" width="900">
  </picture>
</p>

You can answer, approve, ask for changes and note ideas there. The agent sees it the next time it looks.

The board runs only on your computer, at an address that changes each time, and stops when you stop it. `decizo board --out board.html` writes a copy for reading, with the images inside. The text follows the language of the project, English or Portuguese. The names of the stages stay in English.

## Commands

Your agent runs them for you. `decizo` stands for `node <plugin>/scripts/decizo.mjs`.

| For | Commands |
| --- | --- |
| Finding your way | `init`, `status`, `brief`, `recall`, `project` |
| Caring for a card | `new`, `set`, `ask`, `answer`, `note`, `move` |
| Checking and seeing | `check`, `board` |

`decizo --help` lists them all. To see one card go from the idea to Done by hand, follow [a first card](references/first-card.md).

## What it does not do

- **It is a record, not a lock.** An agent could still write a false line in a file. In Claude Code a hook refuses edits to card files, and `check` points to decisions no command wrote. That catches mistakes, not bad intent.
- **It does not run your tests.** The agent runs them, and decizo keeps the proof.
- **It is made for one person who decides.** There are no accounts, no roles and no cloud.
- **It is tested on macOS only.** Linux and Windows may work, but nobody has checked.

## From decizo 2.x

3.0 reads the same folder. No card is converted: each one takes the new form when it changes. The Library, personas and journeys left decizo, and their files stay where they are. See the [changelog](CHANGELOG.md).

## Documentation

The agent reads the [skill](skills/decizo/SKILL.md). For people, there are [the format of `.decizo/`](references/format.md), [a first card, by hand](references/first-card.md) and [how decizo is made, and why](DESIGN.md).

## Development

Run `node --test "scripts/**/*.test.mjs"`. There is nothing to install. The tests use temporary folders.

## License

[MIT](LICENSE)
