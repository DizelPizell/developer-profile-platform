import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { PublicHeader } from "@/app/u/[slug]/public-parts";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getCatalog, type CatalogPage, type CatalogQuery } from "@/lib/api";

import { DeveloperCard } from "./developer-card";
import { catalogHref, parseSearch } from "./search";
import { SearchForm } from "./search-form";

export const metadata: Metadata = {
  title: "Каталог разработчиков — Developer Profile Platform",
};

// The developer catalog (catalog.png, ADR-0035). Every value is rendered as React text.
export default async function DevelopersPage({ searchParams }: PageProps<"/developers">) {
  const query = parseSearch(await searchParams);
  const catalog = await getCatalog(query);

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-7 p-6">
      <PublicHeader />
      <main className="flex flex-col gap-7">
        <div className="flex flex-col gap-2">
          <h1 className="font-heading text-2xl leading-relaxed wrap-anywhere uppercase">
            Разработчики
          </h1>
          <p className="text-text-muted">
            Профили с публичными проектами. В каталоге только те, кто сам согласился в нём быть.
          </p>
        </div>
        <SearchForm query={query} />
        {catalog === null ? (
          <Alert className="flex flex-col items-start gap-3">
            <h2 className="caps-label">Не удалось выполнить поиск</h2>
            <p className="text-text">
              Проверьте условия: в поиске по имени от 2 до 100 символов, технологий не больше трёх.
            </p>
            <LinkButton href="/developers">Сбросить всё</LinkButton>
          </Alert>
        ) : catalog.items.length === 0 ? (
          <Empty query={query} />
        ) : (
          <Results catalog={catalog} query={query} />
        )}
      </main>
    </div>
  );
}

function Results({ catalog, query }: { catalog: CatalogPage; query: CatalogQuery }) {
  const { page } = query;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p>Сначала новые профили</p>
        <p className="text-sm text-text-muted">
          Тексты — от авторов · Аватары — источник: GitHub
        </p>
      </div>
      <ul aria-label="Разработчики" className="flex flex-col gap-6">
        {catalog.items.map((card) => (
          <DeveloperCard key={card.slug} card={card} query={query} />
        ))}
      </ul>
      <nav aria-label="Страницы" className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
        <span>
          {page > 1 && (
            <LinkButton href={catalogHref({ ...query, page: page - 1 })}>‹ Назад</LinkButton>
          )}
        </span>
        <span className="text-text-muted">Страница {page}</span>
        <span className="text-right">
          {catalog.next_page !== null && (
            <LinkButton href={catalogHref({ ...query, page: catalog.next_page })}>
              Дальше ›
            </LinkButton>
          )}
        </span>
      </nav>
    </>
  );
}

function Empty({ query }: { query: CatalogQuery }) {
  if (query.page > 1) {
    return (
      <Message title="На этой странице никого нет" text="Пока вы смотрели каталог, профилей стало меньше.">
        <LinkButton href={catalogHref({ ...query, page: 1 })}>К первой странице</LinkButton>
      </Message>
    );
  }
  if (query.q || query.technologies.length > 0) {
    return (
      <Message
        title="Никого не нашлось"
        text="Название технологии ищется целиком: «React» и «React.js» — разные. Попробуйте другое написание или уберите часть условий."
      >
        <LinkButton href="/developers">Сбросить всё</LinkButton>
      </Message>
    );
  }
  return (
    <Message
      title="В каталоге пока никого нет"
      text="Здесь появятся разработчики, которые отметят «Каталог» при публикации профиля."
    >
      <LinkButton href="/login">Создать свой профиль</LinkButton>
    </Message>
  );
}

function Message({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="flex flex-col items-start gap-3 bg-panel p-4 shadow-panel sm:p-6">
      <h2 className="caps-label text-label">{title}</h2>
      <p>{text}</p>
      {children}
    </section>
  );
}

function LinkButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button asChild variant="secondary">
      <Link href={href} prefetch={false}>
        {children}
      </Link>
    </Button>
  );
}
