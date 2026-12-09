import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";
import { Nav } from "./ui/nav";

export const metadata: Metadata = {
  title: "Lookout",
  description: "One view of every WhatsApp group",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-[var(--background)]">
        <Suspense fallback={<div className="h-[49px] border-b border-slate-200 bg-white" />}>
          <Nav />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
