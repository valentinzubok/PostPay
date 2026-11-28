# The on-chain demo script

`run.mjs` produced the run in `STUDIO_DEV_DEPLOY.md` (log: `docs/demo_run.log`); `gen_record.py` builds the
transaction table from that log. Run from a folder with `genlayer-js@2.0.0-rc.1` in `node_modules`:
`ADDR=0x037A89580b51b058F1B9163f1a8818dDd1e01363 node run.mjs`. `lib.mjs` makes throwaway test keys (`key_*`, never
committed) and funds them from the Studio faucet.

`paging_and_duplicate.mjs` is the check for the steward fix (section "Steward fix: posts beyond 19 and duplicate
open" in `STUDIO_DEV_DEPLOY.md`): a campaign with 21 posts whose post 20 is ruled and claimed by its creator, and a
funded retry of the existing campaign id by the same sponsor, judged with the console's own `openOutcome`
(`OUTCOME=…/web/src/lib/outcome.ts`; Node 23+ runs the `.ts` file directly).
