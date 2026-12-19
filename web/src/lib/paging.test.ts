import { describe, expect, it } from "vitest";
import { POSTS_PER_PAGE, clampOffset, pageLabel, pageOffsetFor, pageOffsets, parsePostIndex, postActions } from "./paging";

const ME = "0xAbC0000000000000000000000000000000000001";
const OTHER = "0x0000000000000000000000000000000000000002";

describe("posts beyond index 19", () => {
  it("a campaign with 21 posts has two pages and post 20 is on the second", () => {
    expect(POSTS_PER_PAGE).toBe(20);
    expect(pageOffsets(21)).toEqual([0, 20]);
    expect(pageOffsetFor(19)).toBe(0);
    expect(pageOffsetFor(20)).toBe(20);
    expect(pageLabel(20, 21)).toBe("posts 20–20 of 21");
  });
  it("every post of a large campaign is on exactly one page", () => {
    const total = 100;
    const seen = new Set<number>();
    for (const o of pageOffsets(total)) {
      for (let i = o; i < Math.min(total, o + POSTS_PER_PAGE); i++) {
        expect(seen.has(i)).toBe(false);
        expect(pageOffsetFor(i)).toBe(o);
        seen.add(i);
      }
    }
    expect(seen.size).toBe(total);
  });
  it("offsets are clamped onto real pages", () => {
    expect(clampOffset(40, 21)).toBe(20);
    expect(clampOffset(-20, 21)).toBe(0);
    expect(clampOffset(25, 21)).toBe(20);
    expect(clampOffset(20, 0)).toBe(0);
    expect(pageOffsets(0)).toEqual([0]);
    expect(pageLabel(0, 0)).toBe("no posts yet");
  });
  it("a typed post number is accepted only when that post exists", () => {
    expect(parsePostIndex("20", 21)).toBe(20);
    expect(parsePostIndex(" 20 ", 21)).toBe(20);
    expect(parsePostIndex("21", 21)).toBe(-1);
    expect(parsePostIndex("-1", 21)).toBe(-1);
    expect(parsePostIndex("abc", 21)).toBe(-1);
  });
  it("the creator of post 20 gets the ruling and the claim action like post 0", () => {
    // Undecided, ruling open: anyone may run a round.
    expect(postActions({ creator: ME, verdict: "", me: ME, payoutState: "pending", canRule: true })).toEqual({ rule: true, claim: false });
    expect(postActions({ creator: ME, verdict: "", me: ME, payoutState: "pending", canRule: true, rounds: 1, roundsAllowed: 3 }).rule).toBe(true);
    // never offer a round beyond the campaign's round limit
    expect(postActions({ creator: ME, verdict: "", me: ME, payoutState: "pending", canRule: true, rounds: 1, roundsAllowed: 1 }).rule).toBe(false);
    // Approved and claimable: only its creator sees the claim button.
    expect(postActions({ creator: ME.toLowerCase(), verdict: "approved", me: ME, payoutState: "claimable", canRule: false })).toEqual({ rule: false, claim: true });
    expect(postActions({ creator: OTHER, verdict: "approved", me: ME, payoutState: "claimable", canRule: false }).claim).toBe(false);
    expect(postActions({ creator: ME, verdict: "approved", me: null, payoutState: "claimable", canRule: false }).claim).toBe(false);
    expect(postActions({ creator: ME, verdict: "approved", me: ME, payoutState: "waiting_for_earlier", canRule: true })).toEqual({ rule: false, claim: false });
  });
});
