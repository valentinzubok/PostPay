/** Live PostPay deploy on GenLayer Studio Dev (chain 61997). Override via env. */
export const CONTRACT_ADDRESS = (process.env.NEXT_PUBLIC_POSTPAY_ADDRESS ||
  "0x037A89580b51b058F1B9163f1a8818dDd1e01363") as `0x${string}`;

/** Studio Dev / Studio Next — chain ID 61997. */
export const CHAIN_ID = 61997;
export const RPC_URL =
  process.env.NEXT_PUBLIC_GENLAYER_RPC || "https://studio-dev.genlayer.com/api";
export const EXPLORER_BASE =
  process.env.NEXT_PUBLIC_GENLAYER_EXPLORER || "https://explorer-studio-dev.genlayer.com";
export const EXPLORER = `${EXPLORER_BASE}/address/${CONTRACT_ADDRESS}`;
export const txUrl = (hash: string) => `${EXPLORER_BASE}/tx/${hash}`;

export const GITHUB = "https://github.com/valentinzubok/PostPay";

/** The campaign the on-chain demo ran (see STUDIO_DEV_DEPLOY.md). */
export const DEMO_CAMPAIGN = "postpay-launch";

export const DEMO_ELEMENTS = [
  "Links to the PostPay repository: https://github.com/valentinzubok/PostPay",
  "Explains in the creator's own words what PostPay does for sponsors or creators",
];
