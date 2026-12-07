import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Quqoo — AI Quota & Rate-Limit Tracker",
  description:
    "Universal AI quota, rate-limit, and credit tracker across all your AI tools and accounts.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
