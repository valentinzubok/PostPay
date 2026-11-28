import type { Metadata } from "next";
import { WalletProvider } from "@/components/WalletProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "PostPay",
  description:
    "Pay-per-post sponsorship: the budget is escrowed, validators check each post against a fixed brief, approved posts are paid in submission order. GenLayer Studio Dev (chain 61997).",
  icons: { icon: `${process.env.NEXT_BASE_PATH || ""}/logo.png` },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProvider>{children}</WalletProvider>
      </body>
    </html>
  );
}
