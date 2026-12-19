import { describe, expect, it } from "vitest";
import { budgetOf } from "./contracts";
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
} from "./outcome";

const ME = "0xAbC0000000000000000000000000000000000001";
const GEN = BigInt(10) ** BigInt(18);

describe("open_campaign", () => {
  const TWO = BigInt(2) * GEN;
  const mine = { sponsor: ME.toLowerCase(), budget: TWO.toString(), created_at: 100 };
  const theirs = { sponsor: "0x0000000000000000000000000000000000000002", budget: "1", created_at: 100 };
  it("reports success only when the id was free before and the campaign is ours after", () => {
    const o = openOutcome(null, mine, ME, BigInt(0), BigInt(0), TWO);
    expect(o.verdict).toBe("done");
    expect(o.detail).toContain("2 GEN");
  });
  it("an accepted but refused campaign is reported as NOT opened, with the credit", () => {
    const o = openOutcome(null, null, ME, BigInt(0), (BigInt(3) * GEN) / BigInt(2), (BigInt(3) * GEN) / BigInt(2));
    expect(o.verdict).toBe("refused");
    expect(o.title).toContain("NOT opened");
    expect(o.credit).toBe(((BigInt(3) * GEN) / BigInt(2)).toString());
    expect(o.detail).toContain("1.5 GEN");
  });
  it("retrying an existing id of the same sponsor with a funded call is NOT opened and shows the credited deposit", () => {
    // The campaign is there before and after and it is ours: that is not a success.
    const o = openOutcome(mine, mine, ME, BigInt(0), TWO, TWO);
    expect(o.verdict).toBe("refused");
    expect(o.title).toContain("NOT opened");
    expect(o.detail).toContain("already exists and is yours");
    expect(o.detail).toContain("2 GEN was credited");
    expect(o.credit).toBe(TWO.toString());
  });
  it("an existing id of the same sponsor is NOT opened even before the credit is visible", () => {
    const o = openOutcome(mine, mine, ME, BigInt(0), BigInt(0), TWO);
    expect(o.verdict).toBe("refused");
    expect(o.title).toContain("NOT opened");
    expect(o.credit).toBeUndefined();
  });
  it("an existing credit plus the new one reports only the new deposit", () => {
    const o = openOutcome(mine, mine, ME, GEN, GEN + TWO, TWO);
    expect(o.verdict).toBe("refused");
    expect(o.credit).toBe(TWO.toString());
  });
  it("an id taken by someone else is not a success", () => {
    const o = openOutcome(theirs, theirs, ME, BigInt(0), BigInt(0), GEN);
    expect(o.verdict).toBe("refused");
    expect(o.detail).toContain("another account");
    expect(openOutcome(theirs, theirs, ME, BigInt(0), GEN, GEN).credit).toBe(GEN.toString());
  });
  it("an id someone else opened during the call is not a success", () => {
    expect(openOutcome(null, theirs, ME, BigInt(0), BigInt(0), GEN).verdict).toBe("refused");
  });
  it("before the effect is visible nothing is claimed", () => {
    expect(openOutcome(null, null, ME, BigInt(0), BigInt(0), GEN).verdict).toBe("pending");
  });
  it("a credit that was already there is not mistaken for a new refusal", () => {
    expect(openOutcome(null, null, ME, GEN, GEN, GEN).verdict).toBe("pending");
  });
  it("the id is read the way the contract reads it", () => {
    expect(campaignKey("  my-campaign ")).toBe("my-campaign");
  });
  it("the budget sent is payout x max posts", () => {
    expect(budgetOf({ payout: GEN.toString(), maxPosts: "3" })).toBe(BigInt(3) * GEN);
    expect(budgetOf({ payout: "abc", maxPosts: "3" })).toBe(BigInt(0));
  });
});

describe("submit_post", () => {
  it("counts only when a post by this account appears", () => {
    expect(submitOutcome(-1, 0).verdict).toBe("done");
    expect(submitOutcome(-1, -1).verdict).toBe("pending");
  });
  it("a second post by the same account is refused", () => {
    expect(submitOutcome(2, 2).verdict).toBe("refused");
  });
});

describe("rule_post", () => {
  it("a round that left no record is not a success", () => {
    expect(roundOutcome(1, { round: 1, finding: "judged", outcome: "vote_approve", reason: "", verdict: "" }).verdict).toBe("pending");
    expect(roundOutcome(0, null).verdict).toBe("pending");
  });
  it("final verdicts are named", () => {
    expect(roundOutcome(0, { round: 1, finding: "judged", outcome: "final_approved", reason: "", verdict: "approved" }).title).toContain("APPROVED");
    const code = roundOutcome(0, { round: 1, finding: "code", outcome: "final_rejected", reason: "disclosure_missing", verdict: "rejected" });
    expect(code.title).toContain("REJECTED");
    expect(code.detail).toContain("decided in code");
  });
  it("a vote that is not final says more rounds are needed", () => {
    expect(roundOutcome(0, { round: 1, finding: "judged", outcome: "vote_reject", reason: "", verdict: "" }).detail).toContain("more rounds");
  });
  it("an unclear round uses a round and is not an approval", () => {
    const o = roundOutcome(0, { round: 1, finding: "unclear", outcome: "no_vote", reason: "bad_elements", verdict: "" });
    expect(o.verdict).toBe("refused");
    expect(o.detail).toContain("bad_elements");
    expect(o.detail).toContain("not an approval");
  });
  it("an unclear last round rejects the post for good", () => {
    const o = roundOutcome(0, { round: 1, finding: "unclear", outcome: "final_rejected", reason: "model_says_unjudgeable", verdict: "rejected" });
    expect(o.title).toContain("REJECTED");
    expect(o.detail).toContain("No further round");
  });
});

describe("claim, refund, credit", () => {
  it("a claim is a success only when the chain marks the post paid", () => {
    expect(claimOutcome(true, GEN).verdict).toBe("done");
    expect(claimOutcome(false, GEN).title).toContain("NOT paid");
  });
  it("a refund is a success only when the chain marks it done", () => {
    expect(refundOutcome(true, GEN.toString()).detail).toContain("1 GEN");
    expect(refundOutcome(false, "0").verdict).toBe("pending");
  });
  it("a credit is withdrawn only when it went to zero", () => {
    expect(creditOutcome(GEN, BigInt(0)).verdict).toBe("done");
    expect(creditOutcome(GEN, GEN).verdict).toBe("pending");
    expect(creditOutcome(BigInt(0), BigInt(0)).verdict).toBe("pending");
  });
});

describe("schedule", () => {
  it("never offers ruling and refund at the same second", () => {
    const sub = 1000;
    const fin = 2000;
    for (let now = 900; now < 2100; now++) {
      const a = actionsFor({ now, submission_deadline: sub, final_deadline: fin, can_refund: true });
      expect(a.rule && a.refund).toBe(false);
      expect(a.refund).toBe(now >= fin);
      expect(a.submit).toBe(now < sub);
    }
  });
  it("no refund once every slot is used", () => {
    expect(actionsFor({ now: 3000, submission_deadline: 1000, final_deadline: 2000, can_refund: false }).refund).toBe(false);
  });
  it("every payout state the contract returns has words", () => {
    for (const k of ["pending", "rejected", "not_approved", "paid", "waiting_for_earlier", "over_budget", "claimable"]) {
      expect(PAYOUT_WORDS[k]).toBeTruthy();
    }
  });
  it("formats wei as GEN", () => {
    expect(fmtGen(GEN / BigInt(2))).toBe("0.5");
    expect(fmtGen(BigInt(2) * GEN)).toBe("2");
  });
});
