import type { Metadata } from "next";
import { ConnectPanel } from "../ui/connect-panel";

export const metadata: Metadata = { title: "Connect WhatsApp · GroupWatch" };

export default function ConnectPage() {
  return <ConnectPanel />;
}
