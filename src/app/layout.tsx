import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Quqoo — AI Quota & Rate-Limit Workbench",
  description:
    "Universal AI quota, rate-limit, and credit tracker across all your AI tools and accounts.",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("quqoo:theme");document.documentElement.dataset.theme=t==="light"?"light":"dark";}catch(e){document.documentElement.dataset.theme="dark";}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
