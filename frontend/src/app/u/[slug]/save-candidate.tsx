"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { RequestErrorAlert } from "@/components/request-error";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ApiError, isCandidateSaved, removeCandidate, saveCandidate } from "@/lib/api";
import { cn } from "@/lib/utils";

// «Сохранить» for a recruiter (recruiter.png, ADR-0037). The page is rendered without a
// session, so the browser asks once: only a 200 shows the button, anything else shows
// nothing at all. The developer is not told who saved the profile.

/** These answers take the button's place: another click cannot succeed. */
function finalError(error: unknown) {
  if (!(error instanceof ApiError)) {
    return null;
  }
  if (error.code === "TERMS_NOT_ACCEPTED") {
    return {
      title: "Сначала примите соглашение",
      text: "Без него список нельзя изменить.",
      link: { href: "/recruiter", label: "Открыть соглашение" },
    };
  }
  if (error.status === 401) {
    return {
      title: "Сеанс закончился",
      text: "Войдите снова, чтобы сохранить профиль.",
      link: { href: "/login", label: "Войти" },
    };
  }
  // The API does not say why, so neither does the text.
  return error.status === 404 ? { title: "Этот профиль больше нельзя сохранить" } : null;
}

/** Stable, so it runs once: the focus was on the button that is gone. */
const focusOnMount = (node: HTMLElement | null) => node?.focus();

export function SaveCandidate({ slug }: { slug: string }) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  // Blocks a second request before the pending state is rendered.
  const inFlight = useRef(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    isCandidateSaved(slug, { signal: controller.signal }).then(
      (answer) => {
        if (!controller.signal.aborted) {
          setSaved(answer);
        }
      },
      () => {},
    );
    return () => controller.abort();
  }, [slug]);

  if (saved === null) {
    return null;
  }

  async function toggle() {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setPending(true);
    setError(null);
    setNotice(saved ? "Убираем…" : "Сохраняем…");
    try {
      await (saved ? removeCandidate(slug) : saveCandidate(slug));
      setSaved(!saved);
      setNotice(saved ? "Профиль убран из сохранённых" : "Профиль сохранён");
    } catch (failure) {
      setError(failure);
      setNotice("");
    }
    setPending(false);
    inFlight.current = false;
  }

  const final = finalError(error);
  if (final) {
    return (
      <Alert ref={focusOnMount} tabIndex={-1} className="flex flex-col items-start gap-2">
        <p className="caps-label">{final.title}</p>
        {final.text && <p className="text-text">{final.text}</p>}
        {final.link && (
          <Button asChild variant="secondary">
            <Link href={final.link.href}>{final.link.label}</Link>
          </Button>
        )}
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        {/* aria-disabled, not disabled: a disabled button would lose the focus. */}
        <Button
          variant={saved ? "secondary" : "label"}
          aria-disabled={pending}
          className={cn(pending && "opacity-50")}
          onClick={() => void toggle()}
        >
          {pending
            ? saved
              ? "Убираем…"
              : "Сохраняем…"
            : saved
              ? "Убрать из сохранённых"
              : "Сохранить"}
        </Button>
        {saved && !pending && (
          <Link href="/recruiter" className="underline underline-offset-4">
            <span aria-hidden="true">✓ </span>В сохранённых
          </Link>
        )}
      </div>
      <p role="status" className="sr-only">
        {notice}
      </p>
      {error !== null && <RequestErrorAlert error={error} />}
    </div>
  );
}
