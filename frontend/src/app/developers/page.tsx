import type { Metadata } from "next";

import { PublicHeader } from "@/app/u/[slug]/public-parts";
import { Alert } from "@/components/ui/alert";
import { getCatalog, type CatalogPage, type CatalogQuery } from "@/lib/api";

import { DeveloperCard } from "./developer-card";
import { LinkButton, ListCaption, Message, PageNav } from "./parts";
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
  return (
    <>
      <ListCaption order="Сначала новые профили" />
      <ul aria-label="Разработчики" className="flex flex-col gap-6">
        {catalog.items.map((card) => (
          <DeveloperCard key={card.slug} card={card} query={query} />
        ))}
      </ul>
      <PageNav
        page={query.page}
        nextPage={catalog.next_page}
        href={(page) => catalogHref({ ...query, page })}
      />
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
