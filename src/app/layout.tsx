import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";
import { Nav } from "./ui/nav";

export const metadata: Metadata = {
  title: "GroupWatch",
  description: "One view of every WhatsApp group",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-slate-50">
        <Suspense fallback={<div className="h-[57px] border-b border-slate-200 bg-white" />}>
          <Nav />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
