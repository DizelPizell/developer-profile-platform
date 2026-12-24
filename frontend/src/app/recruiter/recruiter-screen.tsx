"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { DeveloperCard } from "@/app/developers/developer-card";
import { LinkButton, ListCaption, Message, PageNav } from "@/app/developers/parts";
import { AccountDeletion } from "@/app/me/account-deletion";
import { CabinetPage, LoadErrorPanel, LoadingPanel } from "@/app/me/cabinet-page";
import { useMe } from "@/app/me/terms-gate";
import { RequestErrorAlert } from "@/components/request-error";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  listSavedCandidates,
  removeCandidate,
  type CatalogCard,
  type CatalogPage,
} from "@/lib/api";

/** An answer, kept with the page and the attempt it is for. */
type ListResult = { page: number; attempt: number } & (
  | { status: "ready"; data: CatalogPage }
  | { status: "error"; error: unknown }
);

const pageHref = (page: number) => (page > 1 ? `/recruiter?page=${page}` : "/recruiter");

/** The recruiter's saved candidates (recruiter.png, ADR-0037): links to open profiles. */
export function RecruiterScreen({ page }: { page: number }) {
  const router = useRouter();
  const me = useMe();
  const heading = useRef<HTMLHeadingElement>(null);
  const [list, setList] = useState<ListResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState<string | null>(null);
  // Blocks a second request before the disabled state reaches the DOM.
  const inFlight = useRef(false);
  const [failed, setFailed] = useState<{ slug: string; error: unknown } | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    listSavedCandidates(page, { signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) {
          setList({ page, attempt, status: "ready", data });
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          router.replace("/login");
          return;
        }
        setList({ page, attempt, status: "error", error });
      },
    );
    return () => controller.abort();
  }, [page, attempt, router]);

  // null while the current page is loading.
  const current = list?.page === page && list.attempt === attempt ? list : null;

  async function remove({ slug, display_name: name }: CatalogCard) {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setRemoving(slug);
    setFailed(null);
    setNotice("");
    try {
      await removeCandidate(slug);
      setNotice(`Убрано из сохранённых: ${name}`);
      setAttempt((n) => n + 1);
      // The button goes away with its card.
      heading.current?.focus();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        router.replace("/login");
        return;
      }
      setFailed({ slug, error });
    }
    setRemoving(null);
    inFlight.current = false;
  }

  if (me?.kind !== "RECRUITER") {
    // The gate mounts this screen only for a recruiter.
    return null;
  }

  return (
    <CabinetPage account={me} wide>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-[1_1_26rem] flex-col gap-2">
          <h1
            ref={heading}
            tabIndex={-1}
            className="font-heading text-2xl leading-relaxed wrap-anywhere uppercase"
          >
            Сохранённые кандидаты
          </h1>
          <p className="text-text-muted">
            Это ссылки на открытые профили: видно то, что разработчик публикует сейчас. Скрытые
            профили в списке не показываются.
          </p>
        </div>
        <LinkButton href="/developers" variant="default">
          Каталог разработчиков
        </LinkButton>
      </div>
      <p role="status" className="sr-only">
        {notice}
      </p>

      {current === null ? (
        <LoadingPanel />
      ) : current.status === "error" ? (
        <LoadErrorPanel error={current.error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : current.data.items.length > 0 ? (
        <>
          <ListCaption order="Сначала недавно сохранённые" />
          <ul aria-label="Сохранённые кандидаты" className="flex flex-col gap-6">
            {current.data.items.map((card) => (
              <DeveloperCard
                key={card.slug}
                card={card}
                action={
                  <>
                    <Button
                      variant="secondary"
                      className="self-start"
                      disabled={removing !== null}
                      aria-label={
                        removing === card.slug
                          ? undefined
                          : `Убрать из сохранённых: ${card.display_name}`
                      }
                      onClick={() => void remove(card)}
                    >
                      {removing === card.slug ? "Убираем…" : "Убрать"}
                    </Button>
                    {failed?.slug === card.slug && <RequestErrorAlert error={failed.error} />}
                  </>
                }
              />
            ))}
          </ul>
          <PageNav page={page} nextPage={current.data.next_page} href={pageHref} />
        </>
      ) : page > 1 ? (
        <Message title="На этой странице никого нет" text="Список стал короче.">
          <LinkButton href={pageHref(1)}>К первой странице</LinkButton>
        </Message>
      ) : (
        <Message
          title="В списке никого нет"
          text="Откройте профиль разработчика и нажмите «Сохранить» — ссылка на него появится здесь."
        >
          <LinkButton href="/developers" variant="default">
            Открыть каталог
          </LinkButton>
        </Message>
      )}

      <AccountDeletion kind="RECRUITER" login={me.yandex_login} />
    </CabinetPage>
  );
}
