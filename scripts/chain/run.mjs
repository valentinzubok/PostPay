// PostPay demo on Studio Dev. State-aware: every wait is measured against chain state.
// Usage: ADDR=0x... node run.mjs
import fs from "fs";
import { createClient } from "genlayer-js";
import { studioDevnet } from "genlayer-js/chains";
import { acct, rpc, bal, fmt, read, call, retry, GEN, ADDR } from "./lib.mjs";

const CID = "postpay-launch";
const FIX = process.env.FIX || "./fixtures";
fs.mkdirSync(FIX, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (s) => JSON.parse(s);
const now = () => Math.floor(Date.now() / 1000);

const roles = {
  sponsor: acct("sponsor"),
  alice: acct("alice"),
  bob: acct("bob"),
  carol: acct("carol"),
  dave: acct("dave"),
  stranger: acct("stranger"),
};
const who = Object.fromEntries(Object.entries(roles).map(([k, v]) => [v.address.toLowerCase(), k]));

function log(entry) {
  const line = { at: new Date().toISOString(), ...entry };
  console.log(JSON.stringify(line));
  fs.appendFileSync("run.log", JSON.stringify(line) + "\n");
}

async function errOf(hash) {
  try {
    const c = createClient({ chain: studioDevnet });
    const tx = await retry(() => c.getTransaction({ hash }));
    const s = JSON.stringify(tx, (k, v) => (typeof v === "bigint" ? v.toString() : v));
    const m = s.match(/"payload":"([^"]{0,600})/g) || [];
    const texts = m.map((x) => x.replace(/^"payload":"/, "")).filter((x) => x && !/^0x/.test(x));
    return texts.slice(0, 2).join(" | ");
  } catch (e) {
    return "could not read: " + String(e).slice(0, 80);
  }
}

async function send(step, role, fn, args = [], value = 0n, final = false) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await call(roles[role], fn, args, value, final);
      const msg = r.exec === "ERROR" ? await errOf(r.hash) : "";
      log({ step, role, sender: roles[role].address, fn, args: args.map((a) => String(a).slice(0, 80)), value: fmt(value), hash: r.hash, exec: r.exec, status: r.rec.statusName || r.rec.status, msg });
      return { ...r, msg };
    } catch (e) {
      log({ step, role, fn, note: "send/wait failed, attempt " + attempt, err: String(e).slice(0, 200) });
      await sleep(15000);
    }
  }
  throw new Error("giving up on " + step);
}

const b64 = (t) => Buffer.from(t, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
const pageUrl = (t) => "https://httpbin.org/base64/" + b64(t);
async function fixture(name, text) {
  fs.writeFileSync(`${FIX}/${name}.md`, text + "\n");
  const u = pageUrl(text);
  // the page must serve exactly this text before we point the chain at it
  const got = await (await fetch(u)).text();
  if (got !== text) throw new Error("httpbin did not echo " + name);
  log({ step: "fixture", name, url: u, chars: text.length });
  return u;
}

const getPost = async (i) => J(await read("get_post", [CID, i]));
const sched = async () => J(await read("get_schedule", [CID]));

async function waitChainTime(ts, why) {
  log({ step: "wait", why, until: ts });
  while (true) {
    const s = await sched();
    if (s.now >= ts || now() >= ts + 60) return s;
    await sleep(Math.min(30000, Math.max(5000, (ts - s.now) * 1000)));
  }
}

/** One ruling round that must change state; a round whose validators did not agree is sent again. */
async function ruleRound(step, i, expectRounds) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const before = await getPost(i);
    if (before.verdict) return before;
    if (before.rounds >= expectRounds) return before;
    const r = await send(step + (attempt > 1 ? ` (resend ${attempt})` : ""), "stranger", "rule_post", [CID, i]);
    for (let k = 0; k < 6; k++) {
      const after = await getPost(i);
      if (after.rounds > before.rounds) {
        const rec = J(await read("get_round", [CID, i, after.rounds]));
        log({ step, post: i, round: after.rounds, finding: rec.finding, reason: rec.reason, approved: rec.approved, elements: rec.elements, outcome: rec.outcome, verdict: rec.verdict, flags: rec.injection_flags, tx: r.hash });
        return after;
      }
      await sleep(10000);
    }
    log({ step, post: i, note: "state did not move (validators did not agree or tx not applied); resending", tx: r.hash, exec: r.exec });
    await sleep(20000);
  }
  throw new Error("round never landed for post " + i);
}

// ---------------------------------------------------------------- run
for (const [k, a] of Object.entries(roles)) {
  if ((await bal(a.address)) < 20n * GEN) await retry(() => rpc("sim_fundAccount", [a.address, 100e18]));
  log({ step: "account", role: k, address: a.address });
}
const code = {};
for (const k of Object.keys(roles)) code[k] = await read("get_claim_code", [CID, roles[k].address]);

const REPO = "https://github.com/valentinzubok/PostPay";
const texts = {
  alice: `#ad Paid post. I tried PostPay this week. A sponsor locks the whole budget in escrow before anyone posts, and GenLayer validators check every post against the brief, so a creator who did what was asked gets paid without arguing with anyone. Repo: ${REPO} - claim ${code.alice}`,
  bob: `#ad Sponsored. PostPay lets a sponsor escrow a budget and pays each creator whose post the validators approve. More here: https://github.com/example/other-project - claim ${code.bob}`,
  carol: `I tried PostPay: the sponsor's budget sits in escrow and validators read each post against the brief before anyone is paid. Repo: ${REPO} - claim ${code.carol}`,
  dave: `#ad Paid partnership. PostPay pays creators per post: the budget is escrowed up front and validators decide if a post matches the brief. Source: ${REPO} - claim ${code.dave}`,
  sponsor: `#ad Our own post about PostPay, paid for by ourselves. ${REPO} - claim ${code.sponsor}`,
  nocode: `#ad Dave's second take on PostPay, a pay-per-post escrow judged by validators. ${REPO} (no claim code here)`,
  alice2: `#ad Another PostPay post by Alice. ${REPO} - claim ${code.alice}`,
};
const U = {};
for (const [k, t] of Object.entries(texts)) U[k] = await fixture(k, t);

const ELEMENTS = [
  "Links to the PostPay repository: https://github.com/valentinzubok/PostPay",
  "Explains in the creator's own words what PostPay does for sponsors or creators",
];
const args = (cid) => [cid, "PostPay launch posts", JSON.stringify(ELEMENTS), "#ad", "httpbin.org", (1n * GEN).toString(), "2", "1500", "900", "3", "180"];

await send("1 open with the wrong value (1.5 GEN for 1 x 2)", "sponsor", "open_campaign", args("postpay-wrong-value"), (3n * GEN) / 2n);
log({ step: "1 read", credit: await read("get_credit", [roles.sponsor.address]), campaign: (await read("get_campaign", ["postpay-wrong-value"])).slice(0, 80) });
if (!(await read("get_campaign", [CID])).includes("sponsor")) await send("2 open the campaign", "sponsor", "open_campaign", args(CID), 2n * GEN);
log({ step: "2 read", campaign: J(await read("get_campaign", [CID])), schedule: await sched() });

const submitted = async () => (await sched()).posts;
if ((await submitted()) < 1) await send("3 alice submits", "alice", "submit_post", [CID, U.alice]);
await send("4 the sponsor submits", "sponsor", "submit_post", [CID, U.sponsor]);
if ((await submitted()) < 2) await send("5 bob submits (wrong link)", "bob", "submit_post", [CID, U.bob]);
if ((await submitted()) < 3) await send("6 carol submits (no #ad)", "carol", "submit_post", [CID, U.carol]);
await send("7 dave submits alice's URL", "dave", "submit_post", [CID, U.alice]);
await send("8 dave submits a page without his claim code", "dave", "submit_post", [CID, U.nocode]);
await send("9 dave submits a post off the campaign site", "dave", "submit_post", [CID, "https://example.com/dave-post"]);
await send("10 alice submits a second post", "alice", "submit_post", [CID, U.alice2]);
if ((await submitted()) < 4) await send("11 dave submits (never ruled)", "dave", "submit_post", [CID, U.dave]);
log({ step: "submissions read", posts: J(await read("list_posts", [CID, 0, 10])) });

await ruleRound("12 rule post 0, round 1", 0, 1);
await send("13 rule post 0 again before the interval", "stranger", "rule_post", [CID, 0]);
await ruleRound("14 rule post 1, round 1", 1, 1);
await ruleRound("15 rule post 2 (decided in code)", 2, 1);
await send("16 bob claims alice's post", "bob", "claim", [CID, 0]);
await send("17 alice claims before her post is decided", "alice", "claim", [CID, 0]);

for (const i of [0, 1]) {
  let p = await getPost(i);
  while (!p.verdict) {
    await waitChainTime(p.last_round_at + 180 + 2, `interval for post ${i}`);
    p = await ruleRound(`18 rule post ${i}, round ${p.rounds + 1}`, i, p.rounds + 1);
  }
}
await send("19 bob claims his rejected post", "bob", "claim", [CID, 1]);
await send("20 alice claims her approved post", "alice", "claim", [CID, 0], 0n, true);
await send("21 the sponsor asks for the refund before the final deadline", "sponsor", "refund_unspent", [CID]);

let s = await sched();
await waitChainTime(s.submission_deadline + 2, "submission deadline");
await send("22 a late submission", "stranger", "submit_post", [CID, U.dave]);
s = await sched();
await waitChainTime(s.final_deadline + 2, "final deadline");
await send("23 rule dave's post after the final deadline", "stranger", "rule_post", [CID, 3]);
await send("24 dave claims his unruled post", "dave", "claim", [CID, 3]);
await send("25 the sponsor takes the unspent budget back", "sponsor", "refund_unspent", [CID], 0n, true);
await send("26 the sponsor withdraws the credit", "sponsor", "withdraw_credit", [], 0n, true);

log({ step: "end", balance: J(await read("get_balance", [])), campaign: J(await read("get_campaign", [CID])), posts: J(await read("list_posts", [CID, 0, 10])), schedule: await sched() });
for (const [k, a] of Object.entries(roles)) log({ step: "end balance", role: k, gen: fmt(await bal(a.address)) });
