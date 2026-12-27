# How to write the Design and the Plan

The Design is agreed with the user first. The Plan is written once, from a Design that stopped changing.

## The Design

It says what will be made and why, to someone who will not read the code. In this order:

1. **The problem and the result.** Two or three sentences: what bothers today, and what will be true when this is done.
2. **`## Overview`**, with a diagram (Mermaid flowchart) when there is a flow. One for each part in a large card.
3. **`## How it works`:** what each person sees and does, step by step, including when something goes wrong.
4. **`## Prototype`**, when there is a screen.
5. **`## Decisions`:** first what the user decided, each with its id (`^ab12`), the reason and what was discarded. Then, apart, **what you chose** and why. The user must see at a glance which choices were not theirs.
6. **`## Out of scope`:** what someone could expect and will not come.

- Short sentences and common words. Say "the page opens without an account", not "remove the auth middleware". Names of files, functions and fields go in the Plan, unless the subject is code.
- Say things that can be checked: "up to 50 lines", not "a reasonable limit".
- Rewrite it in place. It is what holds now, not the history of the conversation. Long material goes to `refs/`.
- Before you show it, look for two parts that disagree, a word that can be read in two ways, and a choice you made and did not say.

## The Plan

It is the specification of the implementation: an agent that did not see the conversation can build from it, without asking and without inventing. Read the code first, so that every name in it is real.

| Section | What it has | When |
|---|---|---|
| `## Goal` | One or two sentences | always |
| `## Approach` | How it will be built and why this way, in a few lines | when there was a choice |
| `## Files` | Each file to read, change or create, and its role | when there is code |
| `## Interfaces` | What one task makes and another uses: names, inputs, outputs, formats | when tasks depend on each other |
| `## Limits` | Rules that hold for every task, with the exact values of the Design | when there are any |
| `## Tasks` | Each one ends in something that can be tested alone | always |
| `## Tests` | What must hold, one per line, and the cases that usually break: empty, twice, too large, without permission, old data. For work without code, `## How to check` instead, and why there is no automated test | always |
| `## Screens` | One line for each screen to compare with the prototype | when there is a prototype |
| `## Try it` | Steps for the user, in plain words | always; decizo only asks for it at the delivery |

- Below a task, an indented line may name its files and the test that proves it.
- No finished code: it gets old and hides the reason. A signature or a short format is enough.
- No vague line: "handle errors", "add tests" and "adjust as needed" leave the decision to whoever builds. Say which error, which test, which value.
- The size follows the card. A small one has a goal, two tasks, two tests and the steps to try.
- Before `decizo check`, read the Design again, part by part: each one has a task and a test, and no task goes beyond the Design. decizo checks the form. Whether the Plan is good is up to you.
- **Work that another agent will do**, with a tool that has its own contract: the Plan keeps the goal, the tasks and what must hold. The commands, the exact paths, the model and the hidden tests go in that contract, and not here. Never name a hidden test in the Design or in the Plan: that agent reads them. The tests here are the minimum, and one that was added later comes in with its proof.
- Found a doubt that changes the Design? Stop and ask. The Plan waits.

## Example

The Design:

```markdown
Whoever wants to use the numbers of a report copies them by hand. With this, one button downloads the report as a spreadsheet.

## How it works
The button is next to "Print". It downloads what is on the screen, with the filters applied. A report with no line shows "Nothing to export", and nothing is downloaded.

## Decisions
- Only admins export (^k3d9): the reports have salaries.

What I chose:
- The file has the name of the report and the date, so that two downloads do not get mixed up.

## Out of scope
- Sending by email
```

The Plan:

```markdown
---
plan_seq: 1
---
## Goal
An admin downloads the report on the screen as a CSV file.
## Files
- Change `src/reports/page.ts`: the button, only for admins.
- Create `src/reports/csv.ts`: turns the lines into text.
- Read `src/reports/filters.ts`: how the filters are applied.
## Interfaces
- `toCsv(rows: Row[]): string`, with the header in the first line.
## Limits
- Name of the file: `<report>-<YYYY-MM-DD>.csv`. UTF-8, separated by commas.
- The server also refuses who is not an admin.
## Tasks
- [ ] `toCsv`, with commas, quotes and line breaks inside a cell
- [ ] The download route, with the filters of the screen
- [ ] The button and the message for an empty report
## Tests
- [ ] A cell with a comma, a quote and a line break is read back the same
- [ ] A filtered report exports only its lines
- [ ] Who is not an admin gets 403 and sees no button
- [ ] An empty report downloads nothing and shows the message
## Try it
1. Open a report, filter by one month and press "Export"
```
