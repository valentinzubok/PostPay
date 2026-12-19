"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toWei } from "@/lib/amount";
import { registryPages } from "@/lib/registry";
import { CHAIN_ID, CONTRACT_ADDRESS, DEMO_CAMPAIGN, DEMO_ELEMENTS, EXPLORER, GITHUB, txUrl } from "@/lib/config";
import {
  budgetOf,
  claim,
  getBooks,
  getBrief,
  getCampaign,
  getClaimCode,
  getCredit,
  getPost,
  getPostOf,
  getRecentEvents,
  getRound,
  getSchedule,
  listCampaigns,
  listPosts,
  openCampaign,
  refundUnspent,
  rulePost,
  submitPost,
  withdrawCredit,
  type Books,
  type Campaign,
  type EventRow,
  type Post,
  type PostRow,
  type RoundRecord,
  type Schedule,
} from "@/lib/contracts";
import {
  PAYOUT_WORDS,
  actionsFor,
  campaignKey,
  claimOutcome,
  creditOutcome,
  fmtGen,
  openOutcome,
  refundOutcome,
  roundOutcome,
  submitOutcome,
  type Outcome,
} from "@/lib/outcome";
import { POSTS_PER_PAGE, clampOffset, pageLabel, pageOffsetFor, pageOffsets, parsePostIndex, postActions } from "@/lib/paging";
import { fundWithTestGen, getNativeBalance, type TxStage } from "@/lib/genlayer";
import { useWallet } from "./WalletProvider";

const short = (h: string, n = 10) => (h ? `${h.slice(0, n)}…${h.slice(-4)}` : "—");
const utc = (seconds: number) =>
  seconds ? `${new Date(seconds * 1000).toISOString().replace("T", " ").slice(0, 19)} UTC` : "—";
const gen = (wei: string | undefined) => {
  try {
    return fmtGen(BigInt(wei || "0"));
  } catch {
    return "0";
  }
};
const REASON: Record<string, string> = {
  disclosure_missing: "the disclosure token is not in the post (checked in code)",
  model_says_unjudgeable: "validators could not judge the post against the brief",
  model_failed: "the model did not answer",
  not_json: "the model did not answer in JSON",
  not_object: "the model answer was not an object",
  bad_elements: "the answer was not one boolean per element",
};

type Detail = {
  campaign: Campaign;
  brief: string[];
  schedule: Schedule | null;
  rows: PostRow[];
  posts: Post[];
  rounds: Record<number, RoundRecord[]>;
  /** Offset of the page of posts shown (list_posts offset). */
  offset: number;
  /** Index of the connected account's post in this campaign, or -1. */
  myIndex: number;
};

function Flow() {
  return (
    <div className="roundsbox" aria-hidden="true">
      <p className="q">Did this post do what the brief asked?</p>
      <div className="lane">
        <span>open</span>
        <span className="bar yes">payout × max posts escrowed · brief fixed</span>
      </div>
      <div className="lane">
        <span>submit</span>
        <span className="bar yes">the post is frozen whole · queue = submission order</span>
      </div>
      <div className="lane">
        <span>rule</span>
        <span className="bar no">per element present / missing · validators agree on approved</span>
      </div>
      <p className="gap">⋮ before the final deadline; unruled = not approved</p>
      <div className="lane">
        <span>pay</span>
        <span className="bar final">first max-posts approved are paid · rest back to the sponsor</span>
      </div>
    </div>
  );
}

function PostView({
  d,
  p,
  row,
  rounds,
  me,
  disabled,
  canRule,
  onRule,
  onClaim,
}: {
  d: Detail;
  p: Post;
  row?: PostRow;
  rounds: RoundRecord[];
  me: string | null;
  disabled: boolean;
  canRule: boolean;
  onRule: () => void;
  onClaim: () => void;
}) {
  const [open, setOpen] = useState(false);
  const acts = postActions({
    creator: p.creator,
    verdict: p.verdict,
    me,
    payoutState: row?.payout_state,
    canRule,
    rounds: p.rounds,
    roundsAllowed: d.campaign.rounds_required,
  });
  const nextAt = p.rounds > 0 ? p.last_round_at + d.campaign.round_interval : 0;
  const ready = !!d.schedule && d.schedule.now >= nextAt;
  return (
    <li className={p.verdict === "rejected" ? "broken" : p.verdict === "approved" ? "material" : ""}>
      <strong>
        post {p.index} · {p.verdict || "undecided"}
      </strong>{" "}
      <span className="muted">
        by {short(p.creator)} · {utc(p.submitted_at)} · round {p.rounds} of {d.campaign.rounds_required} · votes {p.approve_votes} approve / {p.reject_votes} reject
        {p.unclear_votes ? ` / ${p.unclear_votes} no vote` : ""} ·{" "}
        {row ? PAYOUT_WORDS[row.payout_state] || row.payout_state : ""}
      </span>
      <p className="hashline">
        <a href={p.url}>{short(p.url, 40)}</a> · sha-256 {p.content_hash.slice(0, 12)}… · {p.total_chars} chars · claim code{" "}
        {p.claim_code} · disclosure {p.has_disclosure ? "found" : "MISSING"}{" "}
        <button className="ghost tiny" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "hide the frozen post" : "show the frozen post"}
        </button>
      </p>
      {open && (
        <div className="hashline" style={{ whiteSpace: "pre-wrap" }}>
          {p.text}
        </div>
      )}
      {p.injection_flags.length > 0 && <p className="msg">Instruction-like phrasing in this post: {p.injection_flags.join(", ")}.</p>}
      {rounds.length > 0 && (
        <ul className="timeline">
          {rounds.map((r) => (
            <li key={r.round} className={r.outcome.includes("reject") ? "broken" : ""}>
              round {r.round}: {r.finding === "unclear" ? "no vote" : r.approved ? "approve" : "reject"}{" "}
              <span className="muted">
                ({r.outcome}
                {r.reason ? ` · ${REASON[r.reason] || r.reason}` : ""}) · {r.at_text} · by {short(r.by)}
              </span>
              {r.elements.length > 0 && (
                <div className="hashline">
                  {d.brief.map((e, i) => (
                    <div key={i}>
                      {r.elements[i] === true ? "present" : r.elements[i] === false ? "MISSING" : "not checked"} · {e}
                    </div>
                  ))}
                </div>
              )}
              {r.injection_flags.length > 0 && <div className="muted">flagged: {r.injection_flags.join(", ")}</div>}
            </li>
          ))}
        </ul>
      )}
      {acts.rule && (
        <button className="ghost tiny" disabled={disabled || !ready} onClick={onRule}>
          {ready ? "run a ruling round" : `next round from ${utc(nextAt)}`}
        </button>
      )}
      {acts.claim && (
        <button className="tiny" style={{ marginLeft: "0.5rem" }} disabled={disabled} onClick={onClaim}>
          claim {gen(d.campaign.payout)} GEN
        </button>
      )}
    </li>
  );
}

function CampaignCard({
  d,
  me,
  disabled,
  onPick,
  onRule,
  onClaim,
  onRefund,
  onPage,
  loading,
}: {
  d: Detail;
  me: string | null;
  disabled: boolean;
  loading: boolean;
  onPage: (offset: number) => void;
  onPick: () => void;
  onRule: (i: number) => void;
  onClaim: (i: number) => void;
  onRefund: () => void;
}) {
  const c = d.campaign;
  const s = d.schedule;
  const acts = s ? actionsFor(s) : { submit: false, rule: false, refund: false };
  const sponsor = !!me && c.sponsor.toLowerCase() === me.toLowerCase();
  const rowOf = (i: number) => d.rows.find((r) => r.index === i);
  const [jump, setJump] = useState("");
  const total = c.post_count;
  const pages = pageOffsets(total);
  const jumpTo = parsePostIndex(jump, total);
  return (
    <article className="card" style={{ marginTop: "1rem" }}>
      <div className="head">
        <span className="id">{c.campaign_id}</span>
        <span className="muted">
          {acts.submit ? "open for posts" : acts.rule ? "posts closed · ruling" : "final deadline passed"}
        </span>
      </div>
      {c.campaign_id === "postpay-paging-21" && (
        <p className="muted">Paging test: 21 posts, only post #20 was ruled and paid, on purpose.</p>
      )}
      <p className="claimtext">{c.title}</p>
      <p className="hashline">
        sponsor {short(c.sponsor)} · {gen(c.payout)} GEN per approved post · {c.max_posts} posts · budget {gen(c.budget)} GEN · posts on{" "}
        {c.post_host} · disclosure <b>{c.disclosure}</b>
      </p>
      <p className="hashline">
        posts until {utc(c.submission_deadline)} · final deadline {utc(c.final_deadline)} · {c.rounds_required} round
        {c.rounds_required === 1 ? "" : "s"} per post (majority), {c.round_interval}s apart
      </p>
      <div className="hashline">
        brief validators check, element by element:
        <ol style={{ margin: "0.3rem 0 0 1.2rem", padding: 0 }}>
          {d.brief.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ol>
      </div>
      <p className="hashline">
        payouts: {c.approved_count} approved · {c.paid_count} paid ({gen(c.paid_out)} GEN) · slots left {s?.slots_left ?? "?"} ·{" "}
        {c.refund_done ? `unspent ${gen(c.refunded)} GEN returned to the sponsor` : `unspent if it ended now ${gen(s?.unspent_if_final)} GEN`}
      </p>
      <p>
        <button className="ghost tiny" onClick={onPick}>
          use this campaign in the post form
        </button>
        {sponsor && acts.refund && (
          <button className="ghost tiny" style={{ marginLeft: "0.5rem" }} disabled={disabled} onClick={onRefund}>
            take the unspent budget back ({gen(s?.unspent_if_final)} GEN)
          </button>
        )}
      </p>
      {total > 0 && (
        <div className="hashline pager">
          <span>{pageLabel(d.offset, total)}</span>{" "}
          {pages.length > 1 && (
            <>
              <button className="ghost tiny" disabled={loading || d.offset === 0} onClick={() => onPage(d.offset - POSTS_PER_PAGE)}>
                ← previous {POSTS_PER_PAGE}
              </button>{" "}
              {pages.map((o) => (
                <button key={o} className="ghost tiny" style={{ marginRight: "0.3rem" }} disabled={loading || o === d.offset} aria-current={o === d.offset ? "page" : undefined} onClick={() => onPage(o)}>
                  {o}–{Math.min(total, o + POSTS_PER_PAGE) - 1}
                </button>
              ))}{" "}
              <button className="ghost tiny" disabled={loading || d.offset + POSTS_PER_PAGE >= total} onClick={() => onPage(d.offset + POSTS_PER_PAGE)}>
                next {POSTS_PER_PAGE} →
              </button>{" "}
            </>
          )}
          <label htmlFor={`jump-${c.campaign_id}`} style={{ display: "inline", margin: "0 0.3rem" }}>
            post #
          </label>
          <input
            id={`jump-${c.campaign_id}`}
            value={jump}
            inputMode="numeric"
            style={{ width: "4.5rem", display: "inline-block" }}
            onChange={(e) => setJump(e.target.value)}
          />{" "}
          <button className="ghost tiny" disabled={loading || jumpTo < 0} onClick={() => onPage(pageOffsetFor(jumpTo))}>
            show
          </button>
          {d.myIndex >= 0 && (
            <>
              {" "}
              <button className="ghost tiny" disabled={loading || pageOffsetFor(d.myIndex) === d.offset} onClick={() => onPage(pageOffsetFor(d.myIndex))}>
                my post (#{d.myIndex})
              </button>
            </>
          )}
        </div>
      )}
      {d.posts.length > 0 && (
        <ul className="timeline">
          {d.posts.map((p) => (
            <PostView
              key={p.index}
              d={d}
              p={p}
              row={rowOf(p.index)}
              rounds={d.rounds[p.index] || []}
              me={me}
              disabled={disabled}
              canRule={acts.rule}
              onRule={() => onRule(p.index)}
              onClaim={() => onClaim(p.index)}
            />
          ))}
        </ul>
      )}
    </article>
  );
}

/** One campaign with ONE page of its posts, starting at `offset` (any page, not only the first). */
async function loadDetail(id: string, offset = 0, me: string | null = null): Promise<Detail | null> {
  const campaign = await getCampaign(id);
  if (!campaign) return null;
  const start = clampOffset(offset, campaign.post_count);
  const [brief, schedule, page, myIndex] = await Promise.all([
    getBrief(id),
    getSchedule(id),
    listPosts(id, start, POSTS_PER_PAGE),
    me ? getPostOf(id, me).catch(() => -1) : Promise.resolve(-1),
  ]);
  const posts = (await Promise.all(page.items.map((r) => getPost(id, r.index)))).filter(Boolean) as Post[];
  const rounds: Record<number, RoundRecord[]> = {};
  for (const p of posts) {
    rounds[p.index] = (await Promise.all(Array.from({ length: p.rounds }, (_, k) => getRound(id, p.index, k + 1)))).filter(Boolean) as RoundRecord[];
  }
  return { campaign, brief, schedule, rows: page.items, posts, rounds, offset: start, myIndex };
}

export function PostPayApp() {
  const { address, provider, connect, error: walletError } = useWallet();
  const [details, setDetails] = useState<Detail[]>([]);
  const [total, setTotal] = useState(0);
  const [shown, setShown] = useState(5);
  const [books, setBooks] = useState<Books | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [credit, setCredit] = useState(BigInt(0));
  const [balance, setBalance] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [err, setErr] = useState("");
  const [tx, setTx] = useState("");
  const [stage, setStage] = useState<TxStage | "">("");

  const [cid, setCid] = useState("my-campaign");
  const [title, setTitle] = useState("Launch posts");
  const [elements, setElements] = useState(DEMO_ELEMENTS.join("\n"));
  const [disclosure, setDisclosure] = useState("#ad");
  const [host, setHost] = useState("x.com");
  const [payoutGen, setPayoutGen] = useState("1");
  const [maxPosts, setMaxPosts] = useState("2");
  const [subWindow, setSubWindow] = useState("3600");
  const [ruleWindow, setRuleWindow] = useState("3600");
  const [rounds, setRounds] = useState("1");
  const [interval, setIntervalSeconds] = useState("120");
  const [taken, setTaken] = useState<Campaign | null>(null);
  /** Which page of posts each campaign card shows; kept across refreshes. */
  const offsets = useRef<Record<string, number>>({});

  const [postCid, setPostCid] = useState(DEMO_CAMPAIGN);
  const [postUrl, setPostUrl] = useState("");
  const [myCode, setMyCode] = useState("");

  const refresh = useCallback(
    async (count = shown) => {
      setLoading(true);
      try {
        const [ev, b, head] = await Promise.all([getRecentEvents(10), getBooks(), listCampaigns(0, 1)]);
        setBooks(b);
        setEvents(ev);
        setTotal(head.total);
        // Newest first, one page at a time: the console never reads the whole registry.
        const pages = await Promise.all(registryPages(head.total, count).map((p) => listCampaigns(p.start, p.limit)));
        const listed = pages.flatMap((page) => page.items.map((x) => x[0])).reverse();
        // The main demo first (when it is among the loaded ones), then newest first.
        const ids = listed.includes(DEMO_CAMPAIGN) ? [DEMO_CAMPAIGN, ...listed.filter((x) => x !== DEMO_CAMPAIGN)] : listed;
        const ds: Detail[] = [];
        for (const id of ids) {
          const d = await loadDetail(id, offsets.current[id] ?? 0, address);
          if (d) {
            ds.push(d);
            // Draw what is already read: one slow or failed read must not hide the rest.
            setDetails((previous) => (previous.length > ds.length ? previous : [...ds]));
          }
        }
        setDetails(ds);
        if (address) {
          setBalance(await getNativeBalance(address));
          setCredit(await getCredit(address));
        }
        setErr((previous) => (previous.startsWith("Read failed:") ? "" : previous));
      } catch (e) {
        setErr(`Read failed: ${e instanceof Error ? e.message : "no answer"}. Studio Dev allows about 30 reads a minute; press refresh to try again.`);
      } finally {
        setLoading(false);
      }
    },
    [address, shown],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the chain on mount or on input
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, shown]);

  /** Show another page of one campaign's posts without re-reading every campaign. */
  const showPosts = async (id: string, offset: number) => {
    offsets.current[id] = Math.max(0, offset);
    setLoading(true);
    try {
      const d = await loadDetail(id, offsets.current[id], address);
      if (d) {
        offsets.current[id] = d.offset;
        setDetails((prev) => prev.map((x) => (x.campaign.campaign_id === id ? d : x)));
      }
      setErr((previous) => (previous.startsWith("Read failed:") ? "" : previous));
    } catch (e) {
      setErr(`Read failed: ${e instanceof Error ? e.message : "no answer"}. Studio Dev allows about 30 reads a minute; press refresh to try again.`);
    } finally {
      setLoading(false);
    }
  };

  // Warn before a funded call that the id is already taken (the contract would refuse it).
  useEffect(() => {
    const id = campaignKey(cid);
    if (!id) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the chain on mount or on input
      setTaken(null);
      return;
    }
    const t = setTimeout(() => {
      getCampaign(id)
        .then(setTaken)
        .catch(() => setTaken(null));
    }, 600);
    return () => clearTimeout(t);
  }, [cid]);

  useEffect(() => {
    if (!address || !postCid) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the chain on mount or on input
      setMyCode("");
      return;
    }
    getClaimCode(postCid.trim(), address)
      .then(setMyCode)
      .catch(() => setMyCode(""));
  }, [address, postCid]);

  // A finalization arrives minutes later: read with the list size and account of that moment.
  const latestRefresh = useRef(refresh);
  useEffect(() => {
    latestRefresh.current = refresh;
  });

  const onStage = (next: TxStage, hash: string) => {
    setTx(hash);
    setStage(next);
    if (next === "finalized") void latestRefresh.current();
  };

  /** Send, then decide success from chain state - never from the receipt alone. */
  const run = async (name: string, fn: () => Promise<string | void>, check?: () => Promise<Outcome>) => {
    if (!address || !provider) {
      setErr("Connect MetaMask for writes");
      return;
    }
    setBusy(name);
    setErr("");
    setOutcome(null);
    setStage("");
    let sent = false;
    try {
      const hash = await fn();
      if (hash) setTx(hash);
      sent = !!hash;
      if (check) setOutcome(await check());
      await refresh();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // The transaction went through and only reading its effect failed: resending would repeat it.
      setErr(sent ? `The transaction was accepted, but reading its result failed (${message}). Do not send it again: press refresh.` : `Error: ${message}`);
    } finally {
      setBusy("");
    }
  };

  const acct = address as `0x${string}`;
  const disabled = !!busy || !address;
  const payoutWei = toWei(payoutGen);
  const elementList = elements
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  const budget = payoutWei ? budgetOf({ payout: payoutWei, maxPosts }) : BigInt(0);

  const doOpen = async () => {
    const id = campaignKey(cid);
    // Snapshot BEFORE the call: an id that already exists (even our own) cannot be "opened".
    const [campaignBefore, creditBefore] = await Promise.all([getCampaign(id), getCredit(acct)]);
    void run(
      "open_campaign",
      () =>
        openCampaign(
          acct,
          provider,
          { id, title, elements: elementList, disclosure, host, payout: payoutWei, maxPosts, submissionWindow: subWindow, rulingWindow: ruleWindow, rounds, interval },
          onStage,
        ),
      async () => openOutcome(campaignBefore, await getCampaign(id), acct, creditBefore, await getCredit(acct), budget),
    );
  };

  const doSubmit = async () => {
    const id = postCid.trim();
    const before = address ? await getPostOf(id, address) : -1;
    void run(
      "submit_post",
      () => submitPost(acct, provider, id, postUrl.trim(), onStage),
      async () => submitOutcome(before, await getPostOf(id, acct)),
    );
  };

  const doRule = (d: Detail, i: number) => {
    const before = d.posts.find((p) => p.index === i)?.rounds ?? 0;
    void run(
      "rule_post",
      () => rulePost(acct, provider, d.campaign.campaign_id, i, onStage),
      async () => {
        const p = await getPost(d.campaign.campaign_id, i);
        return roundOutcome(before, p && p.rounds > before ? await getRound(d.campaign.campaign_id, i, p.rounds) : null);
      },
    );
  };

  const doClaim = (d: Detail, i: number) =>
    void run(
      "claim",
      () => claim(acct, provider, d.campaign.campaign_id, i, onStage),
      async () => claimOutcome(!!(await getPost(d.campaign.campaign_id, i))?.claimed, BigInt(d.campaign.payout)),
    );

  const doRefund = (d: Detail) =>
    void run("refund_unspent", () => refundUnspent(acct, provider, d.campaign.campaign_id, onStage), async () => {
      const c = await getCampaign(d.campaign.campaign_id);
      return refundOutcome(!!c?.refund_done, c?.refunded || "0");
    });

  return (
    <main className="wrap">
      <section className="hero">
        <div>
          <h1>
            Post<span className="accent">Pay</span>
          </h1>
          <p className="lede">
            A sponsor pays creators per post. Nobody argues afterwards about a missing <strong>#ad</strong> or a wrong
            link: the budget is <strong>escrowed up front</strong>, the brief is <strong>fixed at creation</strong>,
            each post is <strong>frozen whole on chain</strong>, and validators answer per element whether it is
            present. They must agree on the one bit that moves money: <strong>approved or not</strong>.
          </p>
          <div className="chips">
            <span className="chip">
              chain <b>{CHAIN_ID}</b>
            </span>
            <span className="chip">
              campaigns <b>{total}</b>
            </span>
            {books && (
              <span className="chip">
                held now <b>{gen(books.balance)} GEN</b>
              </span>
            )}
          </div>
          <p className="muted" style={{ marginTop: "0.8rem" }}>
            Contract <a href={EXPLORER}>{short(CONTRACT_ADDRESS, 12)}</a> · no owner, no setters · <a href={GITHUB}>source</a>
          </p>
          <div>
            {!address ? (
              <button onClick={() => void connect()}>Connect MetaMask</button>
            ) : (
              <span className="pill">
                <span className="dot" /> {short(address)} · {balance || "?"} GEN
              </span>
            )}
            {address && (
              <button
                className="ghost"
                style={{ marginLeft: "0.5rem" }}
                disabled={!!busy}
                onClick={() =>
                  void run("Get test GEN", async () => {
                    await fundWithTestGen(acct);
                  })
                }
              >
                Get test GEN
              </button>
            )}
          </div>
          {address && credit > BigInt(0) && (
            <p className="verdictbox">
              The contract holds <strong>{gen(credit.toString())} GEN</strong> for you from a campaign it refused.{" "}
              <button
                className="ghost tiny"
                disabled={!!busy}
                onClick={() => {
                  let before = BigInt(0);
                  void run(
                    "withdraw_credit",
                    async () => {
                      before = await getCredit(acct);
                      return withdrawCredit(acct, provider, onStage);
                    },
                    async () => creditOutcome(before, await getCredit(acct)),
                  );
                }}
              >
                take it back
              </button>
            </p>
          )}
          {outcome && (
            <p className={outcome.verdict === "done" ? "okmsg" : "msg"} role="status">
              <strong>{outcome.title}.</strong> {outcome.detail}
            </p>
          )}
          {busy && (
            <p className="muted" role="status">
              In progress: {busy}. A transaction can take a minute or more; keep this tab open.
            </p>
          )}
          {!address && <p className="muted">Reading works without a wallet. Connect MetaMask to send a transaction.</p>}
          {walletError && <p className="msg" role="alert">{walletError}</p>}
          {err && <p className="msg" role="alert">{err}</p>}
          {tx && (
            <p className="tx muted">
              last tx <a href={txUrl(tx)}>{short(tx, 14)}</a>{" "}
              {stage === "finalized" ? (
                <span className="stagepill final">finalized · payouts have landed</span>
              ) : (
                <span className="stagepill accepted">accepted — awaiting finalization</span>
              )}
            </p>
          )}
        </div>
        <Flow />
      </section>

      {/* Static on purpose: readable at once, whatever the RPC limit does. Amounts are from the deploy record. */}
      <section className="card" aria-label="Demo run">
        <h2>Demo run, recorded on chain</h2>
        <p>
          <code>postpay-roundlimit</code>: 1 GEN escrowed, 1 ruling round per post, 1 paid slot. Post 0 was ruled once and rejected; a second
          round on it, sent 925 s before the final deadline, was refused (&quot;the round limit is reached&quot;). The later post 1 was approved and
          took the slot: 1 GEN paid. The v1 demo <code>postpay-launch</code> ran on the superseded contract.
        </p>
        <p className="muted">
          Every transaction: <a href={`${GITHUB}/blob/main/STUDIO_DEV_DEPLOY.md`}>deploy record</a> · the same records are read live below.
        </p>
      </section>

      <section className="card" style={{ marginTop: "1rem" }}>
        <h2>Before you commit a budget or a post: what is fixed, and what you trust</h2>
        <ul className="decide">
          <li>
            <span className="tag">the money</span> payout × max posts is escrowed when the campaign opens. It can only
            go to the creator of an approved post or, after the final deadline, back to the sponsor. No owner, no setters.
          </li>
          <li>
            <span className="tag">the brief</span> the required elements, the disclosure token and the site posts must
            live on are fixed at creation. Creators read them before they post; you trust that the sponsor wrote a fair
            brief.
          </li>
          <li>
            <span className="tag">the post</span> is frozen whole (at most 2000 characters) at submission and must carry
            the creator&apos;s claim code, so nobody can submit someone else&apos;s post. Edits or deletion later change
            nothing on chain (the contract does not check that the post stays up).
          </li>
          <li>
            <span className="tag">the verdict</span> a missing disclosure is decided in code. Everything else: validators
            answer per element and must agree on <em>approved</em>; a disagreement records nothing. Malformed answers
            count for nothing. You trust that validators read the post honestly.
          </li>
          <li>
            <span className="tag">the queue</span> the first max-posts approved posts <em>in submission order</em> are
            paid, never in ruling order. Ruling ends at the final deadline; from then on an unruled post counts as not
            approved and only the refund opens. Transaction order cannot choose who is paid.
          </li>
        </ul>
      </section>

      <div className="row">
        <section className="card">
          <h2>Open a campaign (sponsor)</h2>
          <label htmlFor="cid">Campaign id</label>
          <input id="cid" maxLength={64} value={cid} onChange={(e) => setCid(e.target.value)} />
          <label htmlFor="title">Title</label>
          <input id="title" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
          <label htmlFor="elements">Required elements, one per line (1–5)</label>
          <textarea id="elements" rows={4} value={elements} onChange={(e) => setElements(e.target.value)} />
          <div className="grid2">
            <div>
              <label htmlFor="disc">Disclosure token</label>
              <input id="disc" maxLength={24} value={disclosure} onChange={(e) => setDisclosure(e.target.value)} />
            </div>
            <div>
              <label htmlFor="host">Posts must be on (host)</label>
              <input id="host" maxLength={100} value={host} onChange={(e) => setHost(e.target.value)} />
            </div>
            <div>
              <label htmlFor="payout">Payout per approved post (GEN)</label>
              <input id="payout" inputMode="decimal" value={payoutGen} onChange={(e) => setPayoutGen(e.target.value)} />
            </div>
            <div>
              <label htmlFor="max">Max posts paid (1–100)</label>
              <input id="max" inputMode="numeric" value={maxPosts} onChange={(e) => setMaxPosts(e.target.value)} />
            </div>
            <div>
              <label htmlFor="sw">Submission window (s)</label>
              <input id="sw" inputMode="numeric" value={subWindow} onChange={(e) => setSubWindow(e.target.value)} />
            </div>
            <div>
              <label htmlFor="rw">Ruling window after it (s)</label>
              <input id="rw" inputMode="numeric" value={ruleWindow} onChange={(e) => setRuleWindow(e.target.value)} />
            </div>
            <div>
              <label htmlFor="rounds">Rounds per post (1 or 3)</label>
              <input id="rounds" inputMode="numeric" value={rounds} onChange={(e) => setRounds(e.target.value)} />
            </div>
            <div>
              <label htmlFor="int">Interval between rounds (s)</label>
              <input id="int" inputMode="numeric" value={interval} onChange={(e) => setIntervalSeconds(e.target.value)} />
            </div>
          </div>
          <button disabled={disabled || !cid || !title || elementList.length === 0 || !payoutWei} onClick={() => void doOpen()}>
            {busy === "open_campaign" ? (
              <span className="working">
                <span className="spinner" /> opening…
              </span>
            ) : (
              `escrow ${gen(budget.toString())} GEN (payout × max posts)`
            )}
          </button>
          {taken && (
            <p className="msg">
              The id <b>{taken.campaign_id}</b> is already taken
              {!address ? "" : taken.sponsor.toLowerCase() === address.toLowerCase() ? " by a campaign of yours" : " by another account"} (opened{" "}
              {utc(taken.created_at)}). Sending will NOT open a campaign: the contract refuses it and credits the deposit to you.
            </p>
          )}
          <p className="muted">
            A campaign the contract refuses, including an id that already exists (yours too), is shown as NOT opened, with
            the credited deposit and a button to take it back. The console compares the campaign and your credit before
            and after the call; it never reads success from the receipt.
          </p>
        </section>

        <section className="card">
          <h2>Submit a post (creator)</h2>
          <label htmlFor="pcid">Campaign id</label>
          <input id="pcid" maxLength={64} value={postCid} onChange={(e) => setPostCid(e.target.value)} />
          <p className="hashline">
            {address ? (
              <>
                Your claim code for this campaign: <b>{myCode || "…"}</b>. Put it in the post so the contract can tell it
                is yours.
              </>
            ) : (
              "Connect a wallet to see your claim code for this campaign."
            )}
          </p>
          <label htmlFor="purl">Post URL (https, on the campaign&apos;s site, at most 2000 characters of text)</label>
          <input id="purl" maxLength={2048} value={postUrl} placeholder="https://…" onChange={(e) => setPostUrl(e.target.value)} />
          <button disabled={disabled || !postUrl || !postCid} onClick={() => void doSubmit()}>
            {busy === "submit_post" ? (
              <span className="working">
                <span className="spinner" /> freezing the post…
              </span>
            ) : (
              "submit the post"
            )}
          </button>
          <ol className="decide">
            <li>The sponsor opens a campaign and escrows the budget.</li>
            <li>Creators post (with the disclosure and their claim code) and submit the URL before the deadline.</li>
            <li>Anyone runs ruling rounds per post, a full interval apart.</li>
            <li>Creators of approved posts in the paid part of the queue claim; after the final deadline the sponsor takes the rest back.</li>
          </ol>
        </section>
      </div>

      <section style={{ marginTop: "2rem" }}>
        <div className="head">
          <h2>Campaigns on chain (demo first, then newest)</h2>
          <button className="ghost" disabled={loading} onClick={() => void refresh()}>
            {loading ? "reading…" : "refresh"}
          </button>
        </div>
        {details.length === 0 && !loading && !err && <p className="muted">No campaigns yet.</p>}
        {details.map((d) => (
          <CampaignCard
            key={d.campaign.campaign_id}
            d={d}
            me={address}
            disabled={disabled}
            onPick={() => setPostCid(d.campaign.campaign_id)}
            onRule={(i) => doRule(d, i)}
            onClaim={(i) => doClaim(d, i)}
            onRefund={() => doRefund(d)}
            onPage={(o) => void showPosts(d.campaign.campaign_id, o)}
            loading={loading}
          />
        ))}
        {shown < total && (
          <button className="ghost" style={{ marginTop: "1rem" }} disabled={loading} onClick={() => setShown(shown + 5)}>
            load older campaigns ({total - shown} not shown)
          </button>
        )}
      </section>

      <section style={{ marginTop: "2rem" }}>
        <h2>Recent events</h2>
        {events.length === 0 ? (
          <p className="muted">No events yet.</p>
        ) : (
          <ul className="timeline">
            {events.map((e) => (
              <li key={e.n}>
                <strong>{String(e.event)}</strong>{" "}
                <span className="muted">
                  {[
                    e.campaign_id,
                    e.index !== undefined ? `post ${e.index}` : null,
                    e.post !== undefined ? `post ${e.post}` : null,
                    e.round ? `round ${e.round}` : null,
                    e.finding,
                    e.outcome,
                    e.budget ? `${gen(String(e.budget))} GEN` : null,
                    e.amount ? `${gen(String(e.amount))} GEN` : null,
                  ]
                    .filter((x) => x !== null && x !== undefined && x !== "")
                    .map(String)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="foot">
        PostPay on GenLayer Studio Dev (chain {CHAIN_ID}). Reads work without a wallet; writes need MetaMask and test
        GEN. The demo posts are text pages whose content is recorded in the repository (fixtures/posts).
      </footer>
    </main>
  );
}
