"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { BrandMark } from "@/components/brand-mark";
import { PixelAvatar } from "@/components/pixel-avatar";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getMe, githubLoginUrl, HOME, NetworkError, yandexLoginUrl } from "@/lib/api";

import { loginErrorMessage } from "./error-messages";

// checking: GET /auth/me is in flight, both buttons stay disabled (DESIGN.md).
type Session = "checking" | "signed-out" | "unreachable";

export function LoginScreen() {
  const router = useRouter();
  const errorMessage = loginErrorMessage(useSearchParams().get("error"));
  const [session, setSession] = useState<Session>("checking");

  useEffect(() => {
    const controller = new AbortController();
    getMe({ signal: controller.signal }).then(
      ({ kind }) => router.replace(HOME[kind]),
      (error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        setSession(error instanceof NetworkError ? "unreachable" : "signed-out");
      },
    );
    return () => controller.abort();
  }, [router]);

  return (
    <LoginLayout
      errorMessage={errorMessage}
      loginUrls={
        session === "checking" ? undefined : { github: githubLoginUrl(), yandex: yandexLoginUrl() }
      }
      unreachable={session === "unreachable"}
    />
  );
}

const LINK = "underline underline-offset-4";

export function LoginLayout({
  errorMessage,
  loginUrls,
  unreachable = false,
}: {
  errorMessage: string | null;
  /** Computed in the browser only, so prerendering needs no API address. */
  loginUrls?: { github: string; yandex: string };
  unreachable?: boolean;
}) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 p-6">
      <BrandMark />
      <section className="flex w-full max-w-4xl flex-col items-center gap-6 bg-panel px-3 py-5 text-center shadow-panel sm:px-8 sm:py-9">
        <PixelAvatar className="size-24" />
        <h1 className="font-heading text-2xl leading-relaxed uppercase">Новая игра</h1>
        <p className="text-xl">Кто вы?</p>
        {errorMessage && <Alert>{errorMessage}</Alert>}
        {unreachable && <Alert>Не удалось связаться с сервером.</Alert>}
        {/* The two ways look equal: a wrong choice makes an account of the wrong kind. */}
        <div className="grid w-full gap-6 md:grid-cols-2">
          <LoginOption
            id="login-developer"
            title="Я разработчик"
            gives="Создать профиль и показать свои проекты."
            button="Войти через GitHub"
            url={loginUrls?.github}
            reads="Читаем только публичные данные GitHub: логин, аватар, email, если он открыт, и репозитории, которые вы привяжете к проектам. Доступа к приватным репозиториям нет."
          />
          <LoginOption
            id="login-recruiter"
            title="Я рекрутер"
            gives="Сохранять профили разработчиков в свой список."
            button="Войти через Яндекс ID"
            url={loginUrls?.yandex}
            reads="Читаем только идентификатор и логин Яндекса. Почту, имя, телефон и фото не читаем."
          />
        </div>
        <p className="leading-relaxed">
          Вид аккаунта потом не меняется. Чтобы смотреть профили, входить не нужно: открыт{" "}
          <Link href="/developers" className={LINK}>
            каталог разработчиков
          </Link>
          .
        </p>
        <p className="text-sm leading-relaxed text-text-muted">
          Подробнее — в{" "}
          <Link href="/privacy" className={LINK}>
            политике данных
          </Link>{" "}
          и{" "}
          <Link href="/terms" className={LINK}>
            пользовательском соглашении
          </Link>
          .
        </p>
      </section>
    </main>
  );
}

function LoginOption({
  id,
  title,
  gives,
  button,
  url,
  reads,
}: {
  id: string;
  title: string;
  gives: string;
  button: string;
  url?: string;
  reads: string;
}) {
  // A long label wraps on a phone; «!» because cn does not merge classes.
  const size = "h-auto! min-h-14 w-full whitespace-normal! sm:w-auto";
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col items-center gap-4 border-4 border-outline bg-bg px-3 py-4 sm:p-5"
    >
      <h2 id={id} className="caps-label text-label">
        {title}
      </h2>
      <p>{gives}</p>
      {url ? (
        <Button asChild size="lg" className={size}>
          <a href={url}>{button}</a>
        </Button>
      ) : (
        <Button size="lg" className={size} disabled>
          {button}
        </Button>
      )}
      <p className="text-sm leading-relaxed text-text-muted">{reads}</p>
    </section>
  );
}
