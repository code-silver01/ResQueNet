import React from "react";
import type { Metadata } from "next";
import LandingPoster from "@/components/landing/LandingPoster";

export const metadata: Metadata = {
  title: "RESQNET — One Report. Every Portal.",
  description:
    "Supervised browser-agent disaster response coordination. Searches official sources, pre-fills rescue portals, waits for human approval, and tracks live NGO/District status.",
};

export default function HomePage() {
  return <LandingPoster />;
}
