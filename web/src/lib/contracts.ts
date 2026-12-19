import { once } from "./once";
import { emptyUnlessTransport } from "./readError";
import { CONTRACT_ADDRESS } from "./config";
import { type Address, type TxStage, parseJson, readContract, writeAndWait } from "./genlayer";

export type Campaign = {
  campaign_id: string;
  sponsor: string;
  title: string;
  elements: string[];
  disclosure: string;
  post_host: string;
  payout: string;
  max_posts: number;
  budget: string;
  rounds_required: number;
  round_interval: number;
  created_at: number;
  submission_deadline: number;
  final_deadline: number;
  post_count: number;
  decided_count: number;
  approved_count: number;
  paid_count: number;
  paid_out: string;
  refunded: string;
  refund_done: boolean;
  injection_flags: string[];
};

export type Post = {
  index: number;
  creator: string;
  url: string;
  url_key: string;
  text: string;
  content_hash: string;
  total_chars: number;
  submitted_at: number;
  claim_code: string;
  has_disclosure: boolean;
  rounds: number;
  last_round_at: number;
  approve_votes: number;
  reject_votes: number;
  /** Rounds that produced no vote: a used round that is never an approval. */
  unclear_votes?: number;
  verdict: "" | "approved" | "rejected";
  decided_by: string;
  /** approval_majority | rejection_majority | no_approval_majority | disclosure_missing */
  decided_reason?: string;
  decided_at: number;
  claimed: boolean;
  injection_flags: string[];
};

export type RoundRecord = {
  campaign_id: string;
  post: number;
  round: number;
  at: number;
  at_text: string;
  by: string;
  post_hash: string;
  finding: "judged" | "unclear" | "code";
  reason: string;
  approved: boolean;
  elements: (boolean | null)[];
  outcome: string;
  approve_votes: number;
  reject_votes: number;
  unclear_votes?: number;
  rounds_allowed?: number;
  verdict: string;
  injection_flags: string[];
};

export type PayoutState =
  | "pending"
  | "rejected"
  | "not_approved"
  | "paid"
  | "waiting_for_earlier"
  | "over_budget"
  | "claimable";

export type PostRow = {
  index: number;
  creator: string;
  url: string;
  verdict: string;
  rounds: number;
  approve_votes: number;
  reject_votes: number;
  unclear_votes?: number;
  rounds_allowed?: number;
  payout_state: PayoutState;
};

export type Schedule = {
  campaign_id: string;
  now: number;
  submission_deadline: number;
  final_deadline: number;
  can_submit: boolean;
  can_rule: boolean;
  can_refund: boolean;
  posts: number;
  pending: number;
  approved: number;
  slots_left: number;
  unspent_if_final: string;
};
export type Books = { balance: string; held: string; credits: string };
export type EventRow = { event: string; n: number; [key: string]: unknown };
export type PageOf<T> = { total: number; offset: number; items: T[] };

type OnStage = (stage: TxStage, hash: string) => void;
const read = (fn: string, args: (string | number)[] = []) =>
  readContract<string>(CONTRACT_ADDRESS, fn, args as never[]);

export const PAGE_SIZE = 20;

/** One page of [campaign_id, post_count]. Never the whole registry. */
export async function listCampaigns(offset: number, limit = PAGE_SIZE): Promise<PageOf<[string, number]>> {
  return parseJson(await read("list_campaigns", [offset, limit]), { total: 0, offset, items: [] });
}
export async function getCampaign(id: string): Promise<Campaign | null> {
  try {
    const c = parseJson<Campaign>(await read("get_campaign", [id]), {} as Campaign);
    return c.campaign_id ? c : null;
  } catch (e) {
    return emptyUnlessTransport(e, null);
  }
}
export async function getBrief(id: string): Promise<string[]> {
  return parseJson<{ brief?: string[] }>(await read("get_brief", [id]), {}).brief || [];
}
export async function getPost(id: string, i: number): Promise<Post | null> {
  try {
    const p = parseJson<Post>(await read("get_post", [id, i]), {} as Post);
    return p.creator ? p : null;
  } catch (e) {
    return emptyUnlessTransport(e, null);
  }
}
/** One page of posts with their payout state, computed by the contract at read time. */
export async function listPosts(id: string, offset: number, limit = PAGE_SIZE): Promise<PageOf<PostRow>> {
  return parseJson(await read("list_posts", [id, offset, limit]), { total: 0, offset, items: [] });
}
export async function getRound(id: string, i: number, k: number): Promise<RoundRecord | null> {
  return once(["round", id, i, k].join("#"), async () => {
    try {
      const r = parseJson<RoundRecord>(await read("get_round", [id, i, k]), {} as RoundRecord);
      return r.campaign_id ? r : null;
    } catch (e) {
      return emptyUnlessTransport(e, null);
    }
  });
}
export async function getSchedule(id: string): Promise<Schedule | null> {
  const s = parseJson<Schedule>(await read("get_schedule", [id]), {} as Schedule);
  return s.campaign_id ? s : null;
}
export async function getClaimCode(id: string, creator: string): Promise<string> {
  return String(await read("get_claim_code", [id, creator]));
}
export async function getPostOf(id: string, creator: string): Promise<number> {
  return Number(await read("get_post_of", [id, creator]));
}
export async function getBooks(): Promise<Books | null> {
  return parseJson<Books | null>(await read("get_balance"), null);
}
/** The newest events: the last page of the paged event log. */
export async function getRecentEvents(count = 10): Promise<EventRow[]> {
  const head = parseJson<PageOf<EventRow>>(await read("get_events", [0, 1]), { total: 0, offset: 0, items: [] });
  const start = Math.max(0, head.total - count);
  const page = parseJson<PageOf<EventRow>>(await read("get_events", [start, count]), { total: 0, offset: 0, items: [] });
  return page.items.slice().reverse();
}
export async function getCredit(address: string): Promise<bigint> {
  try {
    return BigInt((await read("get_credit", [address])) || "0");
  } catch (e) {
    return emptyUnlessTransport(e, BigInt(0));
  }
}

export type NewCampaign = {
  id: string;
  title: string;
  elements: string[];
  disclosure: string;
  host: string;
  /** Wei per approved post. */
  payout: string;
  maxPosts: string;
  submissionWindow: string;
  rulingWindow: string;
  rounds: string;
  interval: string;
};

/** The exact budget the contract expects as value: payout x max posts, in wei. */
export function budgetOf(p: Pick<NewCampaign, "payout" | "maxPosts">): bigint {
  try {
    return BigInt(p.payout || "0") * BigInt(p.maxPosts || "0");
  } catch {
    return BigInt(0);
  }
}

export async function openCampaign(account: Address, provider: unknown, p: NewCampaign, on?: OnStage) {
  return writeAndWait(
    account,
    provider,
    CONTRACT_ADDRESS,
    "open_campaign",
    [
      p.id,
      p.title,
      JSON.stringify(p.elements),
      p.disclosure,
      p.host,
      p.payout,
      p.maxPosts,
      p.submissionWindow,
      p.rulingWindow,
      p.rounds,
      p.interval,
    ],
    on,
    budgetOf(p),
  );
}

export async function submitPost(account: Address, provider: unknown, id: string, url: string, on?: OnStage) {
  return writeAndWait(account, provider, CONTRACT_ADDRESS, "submit_post", [id, url], on);
}
export async function rulePost(account: Address, provider: unknown, id: string, i: number, on?: OnStage) {
  return writeAndWait(account, provider, CONTRACT_ADDRESS, "rule_post", [id, i], on);
}
export async function claim(account: Address, provider: unknown, id: string, i: number, on?: OnStage) {
  return writeAndWait(account, provider, CONTRACT_ADDRESS, "claim", [id, i], on);
}
export async function refundUnspent(account: Address, provider: unknown, id: string, on?: OnStage) {
  return writeAndWait(account, provider, CONTRACT_ADDRESS, "refund_unspent", [id], on);
}
export async function withdrawCredit(account: Address, provider: unknown, on?: OnStage) {
  return writeAndWait(account, provider, CONTRACT_ADDRESS, "withdraw_credit", [], on);
}
