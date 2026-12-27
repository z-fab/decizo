# A first card, by hand

Your agent runs these commands for you. This is the whole way of one card, from the idea to Done, to see what happens underneath. Run it in an empty folder.

```bash
alias decizo='node <folder of the plugin>/scripts/decizo.mjs'
git init -q && decizo init --lang en --git yes --user-said "in English, and in Git"

decizo new open-reading --title "Open reading" --summary "Read any chapter without an account"
decizo move open-reading shaping
decizo ask open-reading "Is reading free?" --option "Yes" --option "Only the first chapter"
decizo answer open-reading "Yes" --user-said "yes, free" --json | tee answer.json
ID=$(sed -n 's/.*"memoryId": *"\([a-z0-9]*\)".*/\1/p' answer.json)

cat > .decizo/cards/open-reading/design.md <<END
Anyone opens a chapter and reads. An account only saves the progress (^$ID).

## Out of scope
- Payments
END
decizo set open-reading --design-ok --user-said "good, write the plan"

cat > .decizo/cards/open-reading/plan.md <<END
---
plan_seq: 1
---
## Goal
Any chapter opens without an account.
## Tasks
- [ ] Remove the login from the chapters
## Tests
- [ ] A chapter opens without an account
## Try it
1. Open a chapter in a private window
END

decizo check open-reading   # it goes to ready by itself
decizo move open-reading building --user-said "go ahead and build it"

echo "open to all" > chapter.txt && git add -A && git commit -qm "Open reading"
sed -i.bak -e 's/- \[ \] Remove/- [x] Remove/' -e 's/- \[ \] A chapter.*/- [x] A chapter opens without an account — evidence: cat chapter.txt → open to all/' .decizo/cards/open-reading/plan.md && rm .decizo/cards/open-reading/plan.md.bak

decizo move open-reading review --ref commit:$(git rev-parse HEAD) --note "Chapters open without an account" --json | tee delivery.json
DELIVERY=$(sed -n 's/.*"delivery": *"\([0-9a-f]*\)".*/\1/p' delivery.json)
decizo move open-reading done --delivery $DELIVERY --user-said "approved"
decizo status
```
