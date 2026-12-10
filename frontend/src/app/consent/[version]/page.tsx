import type { Metadata } from "next";

import { LegalPage } from "@/components/legal-page";
import { legalVersions, readLegal } from "@/legal/read";

export const metadata: Metadata = {
  title: "Согласие на распространение данных — Developer Profile Platform",
};

// Every version stays readable: a consent in force may be of an older one (ADR-0030, п. 7).
export const dynamicParams = false;

export function generateStaticParams() {
  return legalVersions("distribution").map((version) => ({ version }));
}

export default async function ConsentTextPage({ params }: PageProps<"/consent/[version]">) {
  const { version } = await params;
  return (
    <LegalPage
      title="Согласие на распространение данных"
      version={version}
      source={readLegal("distribution", version)}
    />
  );
}
