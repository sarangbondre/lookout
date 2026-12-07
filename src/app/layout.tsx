import type { Metadata } from "next";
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
        <Nav />
        {children}
      </body>
    </html>
  );
}
