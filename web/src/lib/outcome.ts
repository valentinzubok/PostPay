/**
 * A transaction can be accepted by consensus and still not do what the user asked: the
 * contract refuses a campaign in its return value and books the money as a credit (a refused
 * payable call must not revert, or the value would be lost), and a ruling round may produce
 * no vote or a round may be rejected by validators who disagree. The console therefore never
 * reports success from the receipt alone. It reads the chain after the call and decides with
 * these functions, which are pure so they can be tested.
 */

export type Verdict = "done" | "refused" | "pending";

export type Outcome = {
  verdict: Verdict;
  title: string;
  detail: string;
  /** Wei the user can take back with withdraw_credit, when the call was refused. */
  credit?: string;
};

const ONE = BigInt(10) ** BigInt(18);
export const fmtGen = (wei: bigint) => {
  const whole = wei / ONE;
  const frac = (wei % ONE).toString().padStart(18, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac.slice(0, 6)}` : `${whole}`;
};

const WAIT: Outcome = {
  verdict: "pending",
  title: "Waiting for the chain",
  detail: "The transaction is accepted but its effect is not visible yet. Refresh after finalization.",
};

export type CampaignSeen = { sponsor: string; budget: string; created_at?: number } | null;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The id open_campaign will use: the contract strips surrounding whitespace. */
export const campaignKey = (id: string) => id.trim();

/**
 * After open_campaign. `before` is the campaign under this id read BEFORE the call, `after`
 * the one read after it. A campaign that is there afterwards is not proof that this call
 * opened it: the id may already have been taken (also by the same sponsor), in which case the
 * contract refuses, returns {"opened": false}, and books the whole value as a credit. So:
 *
 * 1. the credit grew by what was sent        -> NOT opened, show the credit
 * 2. the id already existed before the call  -> NOT opened (never a success)
 * 3. the id is new and now has our campaign  -> opened
 */
export function openOutcome(
  before: CampaignSeen,
  after: CampaignSeen,
  me: string,
  creditBefore: bigint,
  creditAfter: bigint,
  sent: bigint,
): Outcome {
  const gained = creditAfter - creditBefore;
  const existed = !!before;
  const mineBefore = !!before && same(before.sponsor, me);
  const why = !existed
    ? "The contract refused it"
    : mineBefore
      ? "A campaign with this id already exists and is yours; the contract did not open a new one"
      : "A campaign with this id already belongs to another account; the contract did not open it";
  if (sent > BigInt(0) && gained >= sent) {
    return {
      verdict: "refused",
      title: "The campaign was NOT opened",
      detail: `${why}. Your deposit of ${fmtGen(gained)} GEN was credited to you, not escrowed. Take it back with "take it back".`,
      credit: gained.toString(),
    };
  }
  if (existed) {
    return {
      verdict: "refused",
      title: "The campaign was NOT opened",
      detail: `${why}. ${sent > BigInt(0) ? `The ${fmtGen(sent)} GEN you sent is booked as a credit; it shows here once the chain reflects it.` : ""}`.trim(),
    };
  }
  if (after && same(after.sponsor, me)) {
    return {
      verdict: "done",
      title: "Campaign opened",
      detail: `${fmtGen(BigInt(after.budget))} GEN is escrowed under the brief you wrote. It can only go to approved posts or back to you after the final deadline.`,
    };
  }
  if (after) {
    return { verdict: "refused", title: "The campaign was NOT opened", detail: "A campaign with this id was opened by another account first." };
  }
  return WAIT;
}

/** After submit_post: is there now a post by this account? (A refused post reverts.) */
export function submitOutcome(indexBefore: number, indexAfter: number): Outcome {
  if (indexBefore >= 0) {
    return { verdict: "refused", title: "Post NOT submitted", detail: `You already have post ${indexBefore} in this campaign: one post per address.` };
  }
  if (indexAfter >= 0) {
    return {
      verdict: "done",
      title: `Post ${indexAfter} frozen`,
      detail: "The page is stored whole on chain. Its place in the budget queue is its submission order.",
    };
  }
  return {
    verdict: "pending",
    title: "Post not visible",
    detail: "No post by you is on chain. If the transaction failed, the reason is shown at the explorer link (wrong site, missing claim code, duplicate, deadline).",
  };
}

export type RoundSeen = { round: number; finding: string; outcome: string; reason: string; verdict: string } | null;

/** After rule_post: did a round land, and what did it do? */
export function roundOutcome(roundsBefore: number, round: RoundSeen): Outcome {
  if (!round || round.round <= roundsBefore) {
    return {
      verdict: "pending",
      title: "No round recorded",
      detail: "The chain shows no new round. Validators that disagree on `approved` record nothing; run the round again.",
    };
  }
  if (round.outcome === "final_approved") return { verdict: "done", title: "Post APPROVED", detail: "Every element of the brief is present. The creator can claim when the queue allows it." };
  if (round.outcome === "final_rejected") {
    return {
      verdict: "done",
      title: "Post REJECTED",
      detail:
        round.finding === "code"
          ? "The disclosure token is not in the post; decided in code, no model involved."
          : round.finding === "unclear"
            ? "This round produced no vote and the rounds left cannot reach an approval majority, so the post is final as rejected. No further round can be recorded."
            : "The post has no approval majority within the campaign's rounds: at least one element of the brief is missing.",
    };
  }
  if (round.outcome === "vote_approve" || round.outcome === "vote_reject") {
    return { verdict: "done", title: "Round counted", detail: `This round voted ${round.outcome === "vote_approve" ? "approve" : "reject"}; more rounds are needed for a majority.` };
  }
  return {
    verdict: "refused",
    title: "The round produced no vote",
    detail: `Validators could not judge the post${round.reason ? ` (${round.reason})` : ""}. The round is kept as evidence; it uses one of the post's rounds and is not an approval.`,
  };
}

/** After claim: is the post marked paid? */
export function claimOutcome(claimed: boolean, payout: bigint): Outcome {
  return claimed
    ? { verdict: "done", title: "Payout claimed", detail: `${fmtGen(payout)} GEN is on its way to the creator; it lands when the transaction is finalized.` }
    : { verdict: "pending", title: "NOT paid", detail: "The post is not marked paid. The explorer link shows why (not approved, waiting for an earlier post, over budget)." };
}

/** After refund_unspent: is the refund marked done? */
export function refundOutcome(done: boolean, amount: string): Outcome {
  return done
    ? { verdict: "done", title: "Unspent budget returned", detail: `${fmtGen(BigInt(amount || "0"))} GEN is on its way to the sponsor.` }
    : { verdict: "pending", title: "NOT refunded", detail: "The refund opens only at the final deadline, once, for the sponsor." };
}

/** After withdraw_credit: did the credit go to zero? */
export function creditOutcome(creditBefore: bigint, creditAfter: bigint): Outcome {
  if (creditBefore > BigInt(0) && creditAfter === BigInt(0)) {
    return { verdict: "done", title: "Credit withdrawn", detail: `${fmtGen(creditBefore)} GEN is on its way to your wallet; it lands when the transaction is finalized.` };
  }
  return { verdict: "pending", title: "Waiting for the chain", detail: "The credit is still shown. Refresh after finalization." };
}

/** Words for the payout state the contract computes per post. */
export const PAYOUT_WORDS: Record<string, string> = {
  pending: "not decided yet",
  rejected: "rejected · not paid",
  not_approved: "never decided · counts as not approved",
  paid: "paid",
  waiting_for_earlier: "approved · waits for an earlier post to be decided",
  over_budget: "approved · over budget (earlier approved posts took every slot)",
  claimable: "approved · the creator can claim",
};

/** Which buttons may show for a campaign right now. Ruling and refund never both. */
export function actionsFor(s: { now: number; submission_deadline: number; final_deadline: number; can_refund: boolean }) {
  const beforeFinal = s.now < s.final_deadline;
  return { submit: s.now < s.submission_deadline, rule: beforeFinal, refund: !beforeFinal && s.can_refund };
}
