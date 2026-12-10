import type { Metadata } from "next";

import { LegalPage } from "@/components/legal-page";
import { readLegal } from "@/legal/read";
import { TERMS_VERSION } from "@/legal/versions";

export const metadata: Metadata = {
  title: "Пользовательское соглашение — Developer Profile Platform",
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Пользовательское соглашение"
      version={TERMS_VERSION}
      source={readLegal("terms", TERMS_VERSION)}
    />
  );
}
