# The on-chain demo script

`run.mjs` produced the run in `STUDIO_DEV_DEPLOY.md` (log: `docs/demo_run.log`); `gen_record.py` builds the
transaction table from that log. Run from a folder with `genlayer-js@2.0.0-rc.1` in `node_modules`:
`ADDR=0x037A89580b51b058F1B9163f1a8818dDd1e01363 node run.mjs` (v1, superseded). `lib.mjs` makes throwaway test keys (`key_*`, never
committed) and funds them from the Studio faucet.

`paging_and_duplicate.mjs` is the check for the steward fix (section "Steward fix: posts beyond 19 and duplicate
open" in `STUDIO_DEV_DEPLOY.md`): a campaign with 21 posts whose post 20 is ruled and claimed by its creator, and a
funded retry of the existing campaign id by the same sponsor, judged with the console's own `openOutcome`
(`OUTCOME=…/web/src/lib/outcome.ts`; Node 23+ runs the `.ts` file directly).

`roundlimit.mjs` and `unclear.mjs` are the check for the round-limit fix on v2 (section "Steward fix: the round limit"
in `STUDIO_DEV_DEPLOY.md`, log `docs/roundlimit_run.log`): `ADDR=0x5ED40940ECF4E76AaEeE341C9fDf162C7D477b5C node roundlimit.mjs`.
`gen_roundlimit.py docs/roundlimit_run.log` prints the transaction tables of that section.
