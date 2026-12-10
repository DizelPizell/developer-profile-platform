import type { Metadata } from "next";

import { LegalText } from "@/legal/legal-text";
import { readLegal } from "@/legal/read";
import { DISTRIBUTION_VERSION } from "@/legal/versions";

import { CabinetScreen } from "./cabinet-screen";

export const metadata: Metadata = {
  title: "Кабинет — Developer Profile Platform",
};

export default function MePage() {
  return (
    <CabinetScreen
      consentVersion={DISTRIBUTION_VERSION}
      consentText={
        <LegalText source={readLegal("distribution", DISTRIBUTION_VERSION)} heading="h3" />
      }
    />
  );
}
