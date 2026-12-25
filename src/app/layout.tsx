import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie — Dietary-Safe AI Food Ordering",
  description:
    "Order safe, verified meals with Genie AI, MCP tools, live order tracking, and real-time delivery maps.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#faf9f7] font-sans text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
