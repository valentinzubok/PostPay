"""Build the transaction table of STUDIO_DEV_DEPLOY.md from run.log (never from memory)."""

import json
import sys

EXP = "https://explorer-studio-dev.genlayer.com"
rows = [json.loads(line) for line in open("run.log")]
txs = [r for r in rows if r.get("hash")]
rounds = {r["tx"]: r for r in rows if r.get("tx") and "finding" in r}
roles = {r["role"]: r["address"] for r in rows if r.get("step") == "account"}

out = []
out.append("| # | Call | Sender | Result | What happened | Tx |")
out.append("|---|------|--------|--------|---------------|----|")
for n, r in enumerate(txs, 1):
    step = r["step"]
    label = step.split(" ", 1)[1] if step[0].isdigit() else step
    fn = r["fn"]
    args = r["args"]
    shown = fn + "(" + ", ".join(a if len(a) < 30 else a[:22] + "…" for a in args[:2]) + ")"
    if r.get("value") and r["value"] != "0.0000":
        shown += " value " + r["value"].rstrip("0").rstrip(".") + " GEN"
    result = "SUCCESS" if r["exec"] == "SUCCESS" else "**ERROR**"
    what = label
    if r["exec"] == "ERROR":
        msg = r.get("msg", "").split(" | ")[0]
        what += ": **UserError** `" + msg + "`"
    rd = rounds.get(r["hash"])
    if rd:
        el = ", ".join("present" if e is True else "MISSING" if e is False else "-" for e in rd["elements"])
        what += " → finding `%s`%s, elements [%s], outcome `%s`" % (
            rd["finding"],
            (" (" + rd["reason"] + ")") if rd["reason"] else "",
            el,
            rd["outcome"],
        )
    h = r["hash"]
    out.append(
        "| %d | `%s` | %s | %s | %s | [`%s…%s`](%s/tx/%s) |"
        % (n, shown, r["role"], result, what, h[:10], h[-6:], EXP, h)
    )
print("\n".join(out))
print()
print("accounts:", json.dumps(roles))
sys.stderr.write("%d txs\n" % len(txs))
