// Steward fix check on Studio Dev: a campaign with 21 posts (post 20 is ruled and claimed by its
// creator) and a funded retry of an existing campaign id by the same sponsor (NOT opened,
// deposit credited). State-aware like run.mjs: every step is decided by reading the chain.
// Usage (from a scratch folder that holds the throwaway keys):
//   ADDR=0x... OUTCOME=/path/to/web/src/lib/outcome.ts node /path/to/scripts/chain/paging_and_duplicate.mjs
import fs from "fs";
import { createClient } from "genlayer-js";
import { studioDevnet } from "genlayer-js/chains";
import { acct, rpc, bal, fmt, read, call, retry, GEN } from "./lib.mjs";

const { openOutcome } = await import(process.env.OUTCOME || new URL("../../web/src/lib/outcome.ts", import.meta.url).href);

const CID = process.env.CID || "postpay-paging-21";
const N = 21;
const FIX = process.env.FIX || "./fixtures";
fs.mkdirSync(FIX, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (s) => JSON.parse(s);

const creators = Array.from({ length: N }, (_, i) => acct("c" + String(i).padStart(2, "0")));
const sponsor = acct("sponsor");
const stranger = acct("stranger");

function log(entry) {
  const line = { at: new Date().toISOString(), ...entry };
  console.log(JSON.stringify(line));
  fs.appendFileSync("run.log", JSON.stringify(line) + "\n");
}

async function errOf(hash) {
  try {
    const tx = await retry(() => createClient({ chain: studioDevnet }).getTransaction({ hash }));
    const s = JSON.stringify(tx, (k, v) => (typeof v === "bigint" ? v.toString() : v));
    const m = s.match(/"payload":"([^"]{0,600})/g) || [];
    return m.map((x) => x.replace(/^"payload":"/, "")).filter((x) => x && !/^0x/.test(x)).slice(0, 2).join(" | ");
  } catch (e) {
    return "could not read: " + String(e).slice(0, 80);
  }
}

async function send(step, who, account, fn, args = [], value = 0n, final = false) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await call(account, fn, args, value, final);
      const msg = r.exec === "ERROR" ? await errOf(r.hash) : "";
      log({ step, role: who, sender: account.address, fn, args: args.map((a) => String(a).slice(0, 80)), value: fmt(value), hash: r.hash, exec: r.exec, status: r.rec.statusName || r.rec.status, msg });
      return { ...r, msg };
    } catch (e) {
      log({ step, role: who, fn, note: "send/wait failed, attempt " + attempt, err: String(e).slice(0, 200) });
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
  const got = await retry(async () => (await fetch(u)).text());
  if (got !== text) throw new Error("httpbin did not echo " + name);
  return u;
}

const getPost = async (i) => J(await read("get_post", [CID, i]));
const sched = async () => J(await read("get_schedule", [CID]));
const campaignSeen = async (id) => {
  const c = J(await read("get_campaign", [id]));
  return c.campaign_id ? { sponsor: c.sponsor, budget: c.budget, created_at: c.created_at } : null;
};
const credit = async (a) => BigInt(await read("get_credit", [a]));

async function waitChainTime(ts, why) {
  log({ step: "wait", why, until: ts });
  while (true) {
    const s = await sched();
    if (s.now >= ts) return s;
    await sleep(Math.min(30000, Math.max(5000, (ts - s.now) * 1000)));
  }
}

// ---------------------------------------------------------------- accounts
for (const [k, a] of [["sponsor", sponsor], ["stranger", stranger], ...creators.map((a, i) => ["c" + i, a])]) {
  if ((await bal(a.address)) < 5n * GEN) await retry(() => rpc("sim_fundAccount", [a.address, 20e18]));
  log({ step: "account", role: k, address: a.address });
}

// ---------------------------------------------------------------- open
const REPO = "https://github.com/valentinzubok/PostPay";
const ELEMENTS = [
  "Links to the PostPay repository: https://github.com/valentinzubok/PostPay",
  "Explains in the creator's own words what PostPay does for sponsors or creators",
];
// payout 1 GEN, max 2 paid posts, 1 round per post, 60 s interval,
// submission window 2400 s, ruling window 600 s.
const OPEN_ARGS = [CID, "PostPay paging check", JSON.stringify(ELEMENTS), "#ad", "httpbin.org", (1n * GEN).toString(), "2", "2400", "600", "1", "60"];
if (!(await campaignSeen(CID))) await send("A1 open the 21-post campaign", "sponsor", sponsor, "open_campaign", OPEN_ARGS, 2n * GEN);
log({ step: "A1 read", campaign: J(await read("get_campaign", [CID])) });

// ---------------------------------------------------------------- 21 posts, in order
for (let i = 0; i < N; i++) {
  const a = creators[i];
  for (let attempt = 1; attempt <= 4; attempt++) {
    if (Number(await read("get_post_of", [CID, a.address])) >= 0) break;
    const code = await read("get_claim_code", [CID, a.address]);
    const text = `#ad Paid post ${i} of the PostPay paging check. PostPay escrows a sponsor's budget before anyone posts, and GenLayer validators check each post against the brief, so a creator who did what was asked is paid without arguing. Repo: ${REPO} - claim ${code}`;
    const url = await fixture(`paging-${String(i).padStart(2, "0")}`, text);
    await send(`A2 creator c${i} submits post ${i}`, "c" + i, a, "submit_post", [CID, url]);
  }
  const at = Number(await read("get_post_of", [CID, a.address]));
  log({ step: "A2 read", creator: "c" + i, index: at });
}
const total = (await sched()).posts;
const p20 = await getPost(20);
log({ step: "A3 read", posts: total, page1: J(await read("list_posts", [CID, 0, 20])).items.length, page2: J(await read("list_posts", [CID, 20, 20])), post20_creator: p20.creator });
const owner20 = creators.find((a) => a.address.toLowerCase() === p20.creator.toLowerCase());

// ---------------------------------------------------------------- rule post 20
for (let attempt = 1; attempt <= 5; attempt++) {
  const before = await getPost(20);
  if (before.verdict) break;
  if (before.rounds > 0) await waitChainTime(before.last_round_at + 62, "interval for post 20");
  const r = await send(`A4 rule post 20${attempt > 1 ? ` (resend ${attempt})` : ""}`, "stranger", stranger, "rule_post", [CID, 20]);
  for (let k = 0; k < 6; k++) {
    const after = await getPost(20);
    if (after.rounds > before.rounds) {
      const rec = J(await read("get_round", [CID, 20, after.rounds]));
      log({ step: "A4 round", post: 20, round: after.rounds, finding: rec.finding, reason: rec.reason, approved: rec.approved, elements: rec.elements, outcome: rec.outcome, verdict: rec.verdict, tx: r.hash });
      break;
    }
    await sleep(10000);
  }
}
log({ step: "A4 read", post20: J(await read("list_posts", [CID, 20, 20])).items[0] });

// ---------------------------------------------------------------- duplicate open, funded
const beforeC = await campaignSeen(CID);
const creditBefore = await credit(sponsor.address);
const dup = await send("B1 the sponsor retries open_campaign with the same id, 2 GEN attached", "sponsor", sponsor, "open_campaign", OPEN_ARGS, 2n * GEN);
let afterC = await campaignSeen(CID);
let creditAfter = await credit(sponsor.address);
for (let k = 0; k < 6 && creditAfter - creditBefore < 2n * GEN; k++) {
  await sleep(10000);
  creditAfter = await credit(sponsor.address);
  afterC = await campaignSeen(CID);
}
const verdict = openOutcome(beforeC, afterC, sponsor.address, creditBefore, creditAfter, 2n * GEN);
log({ step: "B1 read", tx: dup.hash, same_campaign: beforeC?.created_at === afterC?.created_at, credit_before: creditBefore.toString(), credit_after: creditAfter.toString(), console_says: verdict });

// ---------------------------------------------------------------- claim post 20
let s = await sched();
await waitChainTime(s.final_deadline + 2, "final deadline (undecided earlier posts now count as not approved)");
log({ step: "C1 read", post20: J(await read("list_posts", [CID, 20, 20])).items[0] });
await send("C2 the creator of post 20 claims", "post20-creator", owner20, "claim", [CID, 20], 0n, true);
log({ step: "C2 read", post20: J(await read("list_posts", [CID, 20, 20])).items[0] });
await send("C3 the sponsor takes the unspent budget back", "sponsor", sponsor, "refund_unspent", [CID], 0n, true);
await send("C4 the sponsor withdraws the credit from B1", "sponsor", sponsor, "withdraw_credit", [], 0n, true);
log({ step: "end", campaign: J(await read("get_campaign", [CID])), credit: (await credit(sponsor.address)).toString(), balance: J(await read("get_balance", [])) });
