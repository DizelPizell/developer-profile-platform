import Link from "next/link";

import { CHIP } from "@/app/u/[slug]/project-github";
import { PixelAvatar } from "@/components/pixel-avatar";
import { mediaUrl, type CatalogCard, type CatalogProject, type CatalogQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

import { isSelected, TECHNOLOGIES_MAX, withTechnology } from "./search";

const TECHNOLOGIES_SHOWN = 6;

// A page holds hundreds of links: none is prefetched.
export function DeveloperCard({ card, query }: { card: CatalogCard; query: CatalogQuery }) {
  const avatarUrl = card.avatar_url ? mediaUrl(card.avatar_url) : null;
  const profile = `/u/${encodeURIComponent(card.slug)}`;

  return (
    <li className="grid gap-x-8 gap-y-5 bg-panel p-4 shadow-panel sm:p-6 md:grid-cols-[2fr_3fr]">
      <div className="flex min-w-0 items-start gap-4">
        {avatarUrl ? (
          // Our copy of the GitHub avatar; a plain img, as on the profile.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatarUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="size-16 shrink-0 rounded-full border-4 border-accent bg-panel shadow-pixel"
          />
        ) : (
          <PixelAvatar className="size-16" />
        )}
        <div className="flex min-w-0 flex-col gap-1 wrap-anywhere">
          <h2 className="text-xl leading-snug font-medium">
            <Link href={profile} prefetch={false} className="underline underline-offset-4">
              {card.display_name}
            </Link>
          </h2>
          <p>{card.headline}</p>
          {card.location && <p className="text-sm text-text-muted">Локация: {card.location}</p>}
        </div>
      </div>
      <ul aria-label="Проекты" className="flex min-w-0 flex-col gap-4">
        {card.projects.map((project) => (
          <li key={project.id} className="flex min-w-0 flex-col gap-2 wrap-anywhere">
            <h3>
              <Link
                href={`${profile}/projects/${encodeURIComponent(project.id)}`}
                prefetch={false}
                className="underline underline-offset-4"
              >
                {project.title}
              </Link>
            </h3>
            <Technologies project={project} query={query} />
          </li>
        ))}
      </ul>
    </li>
  );
}

/** Up to six in the author's order; the selected ones are always among them. */
function Technologies({ project, query }: { project: CatalogProject; query: CatalogQuery }) {
  const { technologies } = project;
  if (technologies.length === 0) {
    return null;
  }
  const others = technologies.filter((name) => !isSelected(query, name));
  const room = TECHNOLOGIES_SHOWN - (technologies.length - others.length);
  const hidden = others.slice(room);
  const full = query.technologies.length >= TECHNOLOGIES_MAX;

  return (
    <ul aria-label="Технологии" className="flex flex-wrap items-center gap-2">
      {technologies
        .filter((name) => !hidden.includes(name))
        .map((name) => (
          <li key={name} className="flex">
            {isSelected(query, name) ? (
              <span className={cn(CHIP, "bg-accent!")}>
                <span aria-hidden="true">✓ </span>
                <span className="sr-only">Выбрана: </span>
                {name}
              </span>
            ) : full ? (
              <span className={CHIP}>{name}</span>
            ) : (
              <Link
                href={withTechnology(query, name)}
                prefetch={false}
                className={cn(CHIP, "underline decoration-text-muted underline-offset-4")}
              >
                {name}
              </Link>
            )}
          </li>
        ))}
      {hidden.length > 0 && <li className="text-sm text-text-muted">ещё {hidden.length}</li>}
    </ul>
  );
}
