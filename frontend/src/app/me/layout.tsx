import { LegalText } from "@/legal/legal-text";
import { readLegal } from "@/legal/read";
import { TERMS_VERSION } from "@/legal/versions";

import { TermsGate } from "./terms-gate";

export default function CabinetLayout({ children }: LayoutProps<"/me">) {
  return (
    <TermsGate
      kind="DEVELOPER"
      version={TERMS_VERSION}
      text={<LegalText source={readLegal("terms", TERMS_VERSION)} heading="h2" />}
    >
      {children}
    </TermsGate>
  );
}
