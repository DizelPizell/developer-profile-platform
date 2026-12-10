import { SectionHeading } from "@/components/section-heading";
import type { Restrictions } from "@/lib/api";

import { AuthorMark } from "./public-parts";

/**
 * «Условия распространения», always the last section of the profile (consent.png, F):
 * the law wants the conditions published with the data (ADR-0030, п. 14).
 */
export function DistributionTerms({ restrictions }: { restrictions: Restrictions }) {
  return (
    <section aria-labelledby="distribution-title" className="flex flex-col gap-4">
      <SectionHeading id="distribution-title" marker="muted" aside={<AuthorMark />}>
        Условия распространения
      </SectionHeading>
      <div className="flex flex-col gap-3 bg-panel px-8 py-6 text-lg leading-relaxed shadow-panel">
        {restrictions.mode === "NONE" ? (
          <p>Автор не установил ограничений на распространение данных этой страницы.</p>
        ) : (
          <SetTerms restrictions={restrictions} />
        )}
        <p className="text-base text-text-muted">
          Данные опубликованы с согласия автора на распространение персональных данных.
        </p>
      </div>
    </section>
  );
}

function SetTerms({ restrictions }: { restrictions: Extract<Restrictions, { mode: "SET" }> }) {
  const bans = [
    restrictions.no_transfer &&
      "запрещена передача данных третьим лицам, кроме предоставления доступа",
    restrictions.no_processing &&
      "запрещена обработка данных неопределённым кругом лиц, кроме получения доступа",
  ].filter((ban) => ban !== false);
  return (
    <>
      {bans.length > 0 && (
        <>
          <p>Автор установил ограничения:</p>
          <ul className="flex list-disc flex-col gap-2 pl-6">
            {bans.map((ban, index) => (
              <li key={ban}>{ban + (index < bans.length - 1 ? ";" : ".")}</li>
            ))}
          </ul>
        </>
      )}
      {restrictions.conditions && (
        <>
          <p className="text-text-muted">Условия автора:</p>
          <p className="max-w-[70ch] break-words whitespace-pre-line">{restrictions.conditions}</p>
        </>
      )}
    </>
  );
}
