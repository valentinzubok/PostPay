# The on-chain demo script

`run.mjs` produced the run in `STUDIO_DEV_DEPLOY.md` (log: `docs/demo_run.log`); `gen_record.py` builds the
transaction table from that log. Run from a folder with `genlayer-js@2.0.0-rc.1` in `node_modules`:
`ADDR=0x037A89580b51b058F1B9163f1a8818dDd1e01363 node run.mjs`. `lib.mjs` makes throwaway test keys (`key_*`, never
committed) and funds them from the Studio faucet.
