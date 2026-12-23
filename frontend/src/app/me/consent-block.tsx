"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";

import { SectionHeading } from "@/components/section-heading";
import { Button } from "@/components/ui/button";
import {
  CONSENT_CATEGORIES,
  type ConsentCategory,
  type OwnProfileResponse,
  type Restrictions,
} from "@/lib/api";

import { CATEGORY_NAME } from "./consent-dialog";
import { RevokeConsentButton } from "./revoke-consent";

// The day in the user's time zone.
const DATE_FORMAT = new Intl.DateTimeFormat("ru-RU");

/** «Согласие на распространение» under the profile form (consent.png, C and E). */
export function ConsentBlock({
  profile,
  dirty,
  disabled,
  onChange,
  onRevoked,
}: {
  /** The stored profile. */
  profile: OwnProfileResponse;
  /** The form has unsaved edits: the consent is about the stored data. */
  dirty: boolean;
  disabled: boolean;
  onChange: () => void;
  onRevoked: (profile: OwnProfileResponse) => void;
}) {
  const section = useRef<HTMLElement>(null);
  const published = profile.status === "PUBLISHED";
  const consent = published ? profile.distribution : null;
  const withheld = consent && names((c) => !consent.categories.includes(c));
  const inCatalog = consent?.categories.includes("CATALOG");

  useEffect(() => {
    // The block appears only after the profile has loaded, too late for the browser.
    if (window.location.hash === "#consent") {
      section.current?.scrollIntoView();
    }
  }, []);

  return (
    <section
      ref={section}
      id="consent"
      // Takes the focus when the button that opened a dialog is gone.
      tabIndex={-1}
      aria-labelledby="consent-heading"
      className="flex scroll-mt-6 flex-col gap-4"
    >
      <SectionHeading id="consent-heading" marker="label">
        Согласие на распространение
      </SectionHeading>
      <div className="flex flex-col gap-5 bg-panel px-5 py-6 shadow-panel sm:px-8 sm:py-8">
        {consent ? (
          <dl className="flex flex-col gap-4">
            <Fact name="Публикуется">{names((c) => consent.categories.includes(c))}</Fact>
            {withheld && <Fact name="Не публикуется">{withheld}</Fact>}
            <Fact name="Каталог">
              {inCatalog ? "Профиль участвует в " : "Профиль не участвует в "}
              <Link href="/developers" className="underline underline-offset-4">
                каталоге
              </Link>
              {inCatalog
                ? ". Карточка видна, пока есть хотя бы один опубликованный публичный проект."
                : ". Добавить его можно через «Изменить согласие»."}
            </Fact>
            <Fact name="Условия">
              <RestrictionsText restrictions={consent.restrictions} />
            </Fact>
            <Fact name="Согласие">
              от {DATE_FORMAT.format(new Date(consent.granted_at))} · версия {consent.version} ·{" "}
              <a
                href={`/consent/${encodeURIComponent(consent.version)}`}
                target="_blank"
                rel="noopener"
                className="underline underline-offset-4"
              >
                текст согласия <span aria-hidden="true">↗</span>
              </a>
            </Fact>
          </dl>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-lg leading-relaxed">
              {published
                ? "Согласия на распространение нет, поэтому страница профиля не открывается. Чтобы дать согласие, нажмите «Опубликовать»."
                : "Профиль не опубликован, поэтому не публикуется ничего."}
            </p>
            <p className="text-base leading-relaxed text-text-muted">
              При публикации вы выберете, какие данные показывать, и условия распространения. Если
              вы уже отзывали согласие, оно не возвращается само.
            </p>
          </div>
        )}
        {consent && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-4">
              <Button variant="secondary" disabled={dirty || disabled} onClick={onChange}>
                Изменить согласие
              </Button>
              <RevokeConsentButton disabled={disabled} onRevoked={onRevoked} />
            </div>
            {dirty && (
              <p className="text-sm text-text-muted">
                Сохраните изменения профиля, чтобы изменить согласие.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** Without CATALOG: it has a row of its own. */
function names(filter: (category: ConsentCategory) => boolean): string {
  return CONSENT_CATEGORIES.filter((category) => category !== "CATALOG" && filter(category))
    .map((category) => CATEGORY_NAME[category])
    .join(", ");
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[10rem_1fr] sm:gap-6">
      <dt className="text-text-muted">{name}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function RestrictionsText({ restrictions }: { restrictions: Restrictions }) {
  if (restrictions.mode === "NONE") {
    return "Ограничений не установлено";
  }
  return (
    <>
      {restrictions.no_transfer && (
        <p>Запрещена передача третьим лицам, кроме предоставления доступа.</p>
      )}
      {restrictions.no_processing && (
        <p>Запрещена обработка неопределённым кругом лиц, кроме получения доступа.</p>
      )}
      {restrictions.conditions && (
        <p className="whitespace-pre-line">Свои условия: {restrictions.conditions}</p>
      )}
    </>
  );
}
