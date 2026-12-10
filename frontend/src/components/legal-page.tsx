import Link from "next/link";

import { BrandMark } from "@/components/brand-mark";
import { LegalText } from "@/legal/legal-text";

/** A legal text on a page of its own: /terms and /consent/[version]. */
export function LegalPage({
  title,
  version,
  source,
}: {
  title: string;
  version: string;
  source: string;
}) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 p-6">
      <header>
        <Link href="/" aria-label="На главную">
          <BrandMark />
        </Link>
      </header>
      <main className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="font-heading text-xl leading-relaxed break-words uppercase sm:text-2xl">
            {title}
          </h1>
          <p className="text-text-muted">Версия {version}</p>
        </div>
        <div className="bg-panel px-8 py-6 shadow-panel">
          <LegalText source={source} heading="h2" />
        </div>
      </main>
    </div>
  );
}
