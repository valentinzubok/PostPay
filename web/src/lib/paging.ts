/**
 * Post paging for the console. The contract's `list_posts(id, offset, limit)` returns at most
 * one page; the console used to read only the first page (posts 0-19), so post 20 and later
 * could not be inspected, ruled or claimed from it. These helpers decide which page holds a
 * post and which buttons a post offers. They are pure so they can be tested.
 */

/** Posts per page the console asks `list_posts` for (the contract allows up to 50). */
export const POSTS_PER_PAGE = 20;

/** The offset of the page that contains post `index`. */
export function pageOffsetFor(index: number, size = POSTS_PER_PAGE): number {
  if (!Number.isFinite(index) || index < 0) return 0;
  return Math.floor(index / size) * size;
}

/** Every page offset for `total` posts: 21 posts -> [0, 20]. */
export function pageOffsets(total: number, size = POSTS_PER_PAGE): number[] {
  const out: number[] = [];
  for (let o = 0; o < Math.max(0, total); o += size) out.push(o);
  return out.length ? out : [0];
}

/** A requested offset moved onto a real page boundary inside [0, total). */
export function clampOffset(offset: number, total: number, size = POSTS_PER_PAGE): number {
  if (total <= 0) return 0;
  const last = pageOffsetFor(total - 1, size);
  return Math.min(Math.max(0, pageOffsetFor(offset, size)), last);
}

/** "posts 20-20 of 21" for the page at `offset`. */
export function pageLabel(offset: number, total: number, size = POSTS_PER_PAGE): string {
  if (total <= 0) return "no posts yet";
  const from = clampOffset(offset, total, size);
  const to = Math.min(total, from + size) - 1;
  return `posts ${from}–${to} of ${total}`;
}

/** A post index typed by a person, or -1 when it is not a post of this campaign. */
export function parsePostIndex(text: string, total: number): number {
  if (!/^\d+$/.test(text.trim())) return -1;
  const i = Number(text.trim());
  return i < total ? i : -1;
}

/** Which actions one post offers. The same rule for every post, on every page. */
export function postActions(a: {
  creator: string;
  verdict: string;
  me: string | null;
  payoutState?: string;
  canRule: boolean;
  /** Rounds recorded and rounds the campaign allows; no rule button once they are equal. */
  rounds?: number;
  roundsAllowed?: number;
}): { rule: boolean; claim: boolean } {
  const mine = !!a.me && a.creator.toLowerCase() === a.me.toLowerCase();
  const roundsLeft = a.roundsAllowed === undefined || (a.rounds ?? 0) < a.roundsAllowed;
  return { rule: !a.verdict && a.canRule && roundsLeft, claim: mine && a.payoutState === "claimable" };
}
