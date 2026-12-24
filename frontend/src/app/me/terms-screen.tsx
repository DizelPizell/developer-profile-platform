"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";

import { RequestErrorAlert } from "@/components/request-error";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { acceptTerms, ApiError, type MeResponse, type OwnProfileResponse } from "@/lib/api";

import { DeleteAccountButton } from "./account-deletion";
import { CabinetPage, useLogout } from "./cabinet-page";
import { RevokeConsentButton } from "./revoke-consent";

/**
 * The terms of use per terms.png. Leaving needs no acceptance: sign-out, account
 * deletion and the withdrawal of the consent to distribution work without it.
 */
export function TermsScreen({
  me,
  initialProfile,
  renewed,
  version,
  text,
  onAccepted,
}: {
  me: MeResponse;
  /** null for a recruiter: nothing to publish or withdraw. */
  initialProfile: OwnProfileResponse | null;
  /** An earlier version was accepted: this one is new, not the first. */
  renewed: boolean;
  version: string;
  /** The rendered text of this version. */
  text: ReactNode;
  onAccepted: () => void;
}) {
  const router = useRouter();
  const recruiter = me.kind === "RECRUITER";
  const [profile, setProfile] = useState(initialProfile);
  const published = profile?.status === "PUBLISHED";
  const [pending, setPending] = useState(false);
  // Blocks a second request before the disabled state reaches the DOM.
  const inFlight = useRef(false);
  const [error, setError] = useState<unknown>(null);
  const outdated = error instanceof ApiError && error.code === "CONSENT_VERSION_OUTDATED";
  const signOut = useLogout();
  const busy = pending || signOut.pending;

  async function handleAccept() {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      await acceptTerms(version);
      onAccepted();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) {
        router.replace("/login");
        return;
      }
      setError(failure);
      setPending(false);
      inFlight.current = false;
    }
  }

  return (
    <CabinetPage account={recruiter ? me : profile} wide={recruiter}>
      <section
        aria-labelledby="terms-title"
        className="flex flex-col gap-5 bg-panel px-5 py-6 shadow-panel sm:px-8 sm:py-8"
      >
        <div className="flex flex-col gap-2">
          <h1
            id="terms-title"
            className="font-heading text-xl leading-relaxed uppercase sm:text-2xl"
          >
            Соглашение
          </h1>
          <p className="text-sm text-text-muted">Пользовательское соглашение · версия {version}</p>
        </div>
        <p className="text-lg leading-relaxed">
          {renewed
            ? "Мы изменили пользовательское соглашение. Чтобы что-то изменить в кабинете, примите новую версию."
            : recruiter
              ? "Прежде чем сохранять кандидатов, прочитайте и примите пользовательское соглашение. Без него список нельзя изменить."
              : "Прежде чем заполнять профиль, прочитайте и примите пользовательское соглашение. Без него в кабинете ничего нельзя изменить."}
        </p>
        {!renewed && (
          <p className="border-l-4 border-label pl-3 leading-relaxed">
            {recruiter
              ? "Вы вошли как рекрутер, через Яндекс ID. Если вы разработчик, удалите этот аккаунт и войдите через GitHub."
              : "Вы вошли как разработчик, через GitHub. Если вы рекрутер, удалите этот аккаунт и войдите через Яндекс ID."}
          </p>
        )}
        {published && (
          <p className="text-base leading-relaxed text-text-muted">
            Опубликованный профиль остаётся на странице в прежнем виде: согласие на распространение,
            которое вы дали, действует на своих условиях.
          </p>
        )}
        {/* A tab stop, so the text scrolls from the keyboard. */}
        <div
          role="region"
          aria-label="Текст соглашения"
          tabIndex={0}
          className="h-80 overflow-y-auto border-2 border-text-muted bg-bg px-4 py-4 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-label sm:h-96 sm:px-5"
        >
          {text}
        </div>
        <a
          href="/terms"
          target="_blank"
          rel="noopener"
          className="self-start text-sm text-text-muted underline underline-offset-4"
        >
          Открыть соглашение отдельной страницей <span aria-hidden="true">↗</span>
        </a>

        {outdated ? (
          <Alert className="flex flex-col items-start gap-3">
            <p className="caps-label">Соглашение обновилось</p>
            <p className="text-text">
              Пока страница была открыта, вышла новая версия соглашения. Обновите страницу, чтобы
              прочитать её.
            </p>
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Обновить страницу
            </Button>
          </Alert>
        ) : (
          error !== null && <RequestErrorAlert error={error} />
        )}
        <Button
          size="lg"
          className="w-full sm:w-auto sm:self-start"
          disabled={busy || outdated}
          onClick={() => void handleAccept()}
        >
          {pending ? "Принимаем…" : "Принимаю соглашение"}
        </Button>
        <p role="status" className="sr-only">
          {pending ? "Принимаем…" : ""}
        </p>

        <div className="flex flex-col gap-3 border-t-4 border-outline pt-4">
          <p className="text-sm text-text-muted">
            {published
              ? "Не согласны — можно скрыть профиль, выйти или удалить аккаунт."
              : "Не согласны — можно выйти или удалить аккаунт."}{" "}
            Для этого принимать соглашение не нужно.
          </p>
          <div className="flex flex-wrap gap-4">
            {published && <RevokeConsentButton disabled={busy} onRevoked={setProfile} />}
            <Button variant="secondary" disabled={busy} onClick={() => void signOut.logout()}>
              Выйти
            </Button>
            <DeleteAccountButton
              kind={me.kind}
              login={me.github_login ?? me.yandex_login}
              variant="danger"
              disabled={busy}
            />
          </div>
          {signOut.error !== null && <RequestErrorAlert error={signOut.error} />}
        </div>
      </section>
    </CabinetPage>
  );
}
