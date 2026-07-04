import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Star — Portfolio Dashboard",
  description: "Everything delivered, across every project.",
};

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/projects", label: "Projects" },
  { href: "/tech", label: "Technologies" },
  { href: "/search", label: "Search" },
];

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <header className="sticky top-0 z-20 border-b border-hairline bg-page/85 backdrop-blur">
          <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-8 px-6">
            <Link href="/" className="flex items-center gap-2.5 text-ink">
              <span className="grid size-6 place-items-center rounded-md bg-accent-soft text-accent text-sm">✦</span>
              <span className="text-[15px] font-semibold tracking-tight">Star</span>
              <span className="hidden text-xs text-ink-3 sm:inline">portfolio dashboard</span>
            </Link>
            <nav className="ml-auto flex items-center gap-1">
              {NAV.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className="rounded-md px-3 py-1.5 text-sm text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
                >
                  {n.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">{children}</main>
        <footer className="border-t border-hairline">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-4 text-xs text-ink-3">
            <span>Built from .planning/sessions across _Dev &amp; _PRJ</span>
            <span className="font-mono">local · sqlite · lm studio</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
