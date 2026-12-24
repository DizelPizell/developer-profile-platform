import { TermsGate } from "@/app/me/terms-gate";
import { LegalText } from "@/legal/legal-text";
import { readLegal } from "@/legal/read";
import { TERMS_VERSION } from "@/legal/versions";

export default function RecruiterLayout({ children }: LayoutProps<"/recruiter">) {
  return (
    <TermsGate
      kind="RECRUITER"
      version={TERMS_VERSION}
      text={<LegalText source={readLegal("terms", TERMS_VERSION)} heading="h2" />}
    >
      {children}
    </TermsGate>
  );
}
