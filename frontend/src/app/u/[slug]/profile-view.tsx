import { cn } from "@/lib/utils";
import Link from "next/link";

import { PixelAvatar } from "@/components/pixel-avatar";
import { SectionHeading } from "@/components/section-heading";
import { Button } from "@/components/ui/button";
import { mediaUrl, type PublicFeaturedProject, type PublicProfile, type PublicProject } from "@/lib/api";

import { AnalyticsTracker } from "./analytics-tracker";
import { DistributionTerms } from "./distribution-terms";
import { ProfileContacts } from "./profile-contacts";
import { CardGitHub, CHIP, RowGitHub } from "./project-github";
import { AuthorMark, PublicHeader } from "./public-parts";
import { SaveCandidate } from "./save-candidate";

/** Technology chips on a featured card (DESIGN.md). */
const FEATURED_TECHNOLOGIES = 3;

// Public profile per public-profile.png, only the blocks that have API data
// (DESIGN.md). Every value is rendered as React text, never as HTML.
export function ProfileView({ profile }: { profile: PublicProfile }) {
  // Only our copy on /media is loaded (ADR-0032); anything else falls back to the pixel avatar.
  const avatarUrl = profile.avatar_url ? mediaUrl(profile.avatar_url) : null;
  const hasProjects = profile.featured.length > 0 || profile.other.length > 0;
  const hasContacts = profile.contacts.length > 0;
  const { restrictions } = profile.distribution;
  // A profile that forbids processing cannot be saved (ADR-0037): nothing is asked.
  const saveable = !(restrictions.mode === "SET" && restrictions.no_processing);

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-8 p-6">
      <AnalyticsTracker slug={profile.slug} />
      <PublicHeader />

      <main className="flex flex-col gap-8">
        <section className="flex flex-col gap-8 bg-panel px-8 py-8 shadow-panel sm:flex-row sm:items-center">
          <figure className="flex shrink-0 flex-col items-center gap-2">
            {avatarUrl ? (
              // Our copy of the GitHub avatar; a plain img, as for screenshots.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatarUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="size-40 rounded-full border-4 border-accent bg-panel shadow-pixel"
              />
            ) : (
              <PixelAvatar className="size-40" />
            )}
            <figcaption className="text-sm text-text-muted">Источник: GitHub</figcaption>
          </figure>

          <div className="flex min-w-0 flex-col gap-4">
            <h1 className="text-4xl break-words">{profile.display_name ?? `@${profile.github_login}`}</h1>
            <p className="text-lg break-all text-text-muted">
              @{profile.github_login} <span className="text-sm">· Источник: GitHub</span>
            </p>
            {profile.headline && (
              <p className="flex flex-wrap items-center gap-3 text-lg">
                <span className="bg-label px-2 py-1 caps-label text-outline">
                  Класс
                </span>
                <span className="break-words">{profile.headline}</span>
              </p>
            )}
            {profile.location && (
              <p className="break-words text-text-muted">Локация: {profile.location}</p>
            )}
            <div className="flex flex-wrap gap-4">
              <Button asChild>
                <a
                  href={`https://github.com/${encodeURIComponent(profile.github_login)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-analytics="GITHUB_CLICK"
                >
                  GitHub
                </a>
              </Button>
              {hasProjects && (
                <Button asChild variant="secondary">
                  <a href="#projects">Проекты</a>
                </Button>
              )}
              {hasContacts && (
                <Button asChild variant="secondary">
                  <a href="#contacts">Контакты</a>
                </Button>
              )}
            </div>
            {saveable && <SaveCandidate slug={profile.slug} />}
          </div>
        </section>

        {/* «О себе» on the left and «Контакты» on the right from lg; stacked below it. */}
        {(profile.bio || hasContacts) && (
          <div className="flex flex-col gap-8 lg:flex-row lg:items-start">
            {profile.bio && (
              <section aria-labelledby="about-title" className="flex min-w-0 grow flex-col gap-4 bg-panel px-8 py-8 shadow-panel">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="about-title" className="font-heading text-base leading-normal uppercase">
                    О себе
                  </h2>
                  <AuthorMark />
                </div>
                <p className="max-w-[70ch] text-lg leading-relaxed text-pretty break-words whitespace-pre-line">{profile.bio}</p>
              </section>
            )}
            {hasContacts && (
              <ProfileContacts
                contacts={profile.contacts}
                slug={profile.slug}
                className={profile.bio ? "lg:w-80 lg:shrink-0" : "grow"}
                mark={<AuthorMark />}
              />
            )}
          </div>
        )}

        {hasProjects && (
          <div id="projects" className="flex scroll-mt-6 flex-col gap-8">
            {profile.featured.length > 0 && <FeaturedProjects projects={profile.featured} slug={profile.slug} />}
            {profile.other.length > 0 && <OtherProjects projects={profile.other} slug={profile.slug} />}
          </div>
        )}

        <DistributionTerms restrictions={restrictions} />
      </main>
    </div>
  );
}

// The title links to the project page; no image area: the card whitelist has no
// screenshots (ADR-019, DESIGN.md).
function FeaturedProjects({ projects, slug }: { projects: PublicFeaturedProject[]; slug: string }) {
  return (
    <section aria-labelledby="featured-title" className="flex flex-col gap-6">
      <SectionHeading id="featured-title" marker="label" aside={<AuthorMark />}>
        Главные проекты
      </SectionHeading>
      <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {projects.map((project) => (
          <li
            key={project.id}
            data-analytics-project={project.id}
            className="flex min-w-0 flex-col gap-4 bg-panel px-6 py-6 shadow-panel"
          >
            <span className="self-start border-2 border-outline bg-label px-2 py-1 caps-label text-outline">
              Главный {project.position}
            </span>
            <h3 className="text-xl break-words">
              <ProjectLink slug={slug} project={project} />
            </h3>
            <p className="line-clamp-4 break-words">{project.summary}</p>
            {project.technologies.length > 0 && (
              <ul aria-label="Технологии" className="flex flex-wrap gap-2">
                {project.technologies.slice(0, FEATURED_TECHNOLOGIES).map((name) => (
                  <li key={name} className={CHIP}>
                    {name}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-auto text-sm break-words text-text-muted">Моя роль: {project.role}</p>
            {project.github && <CardGitHub github={project.github} />}
          </li>
        ))}
      </ol>
    </section>
  );
}

// On narrow screens the badge goes under the text, so a long technology name
// does not squeeze the title. The GitHub block is a line of its own under the row.
function OtherProjects({ projects, slug }: { projects: PublicProject[]; slug: string }) {
  return (
    <section aria-labelledby="other-title" className="flex flex-col gap-6">
      <SectionHeading id="other-title" marker="muted" aside={<AuthorMark />}>
        Другие проекты
      </SectionHeading>
      <ul className="flex flex-col gap-4">
        {projects.map((project) => (
          <li
            key={project.id}
            data-analytics-project={project.id}
            className="flex flex-col gap-3 bg-panel px-6 py-4 shadow-panel"
          >
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-4">
              <div className="flex w-full min-w-0 grow flex-col gap-1 sm:w-auto">
                <h3 className="text-lg break-words">
                  <ProjectLink slug={slug} project={project} />
                </h3>
                <p className="truncate text-text-muted">{project.summary}</p>
              </div>
              {project.technologies.length > 0 && (
                <span className={cn(CHIP, "shrink-0 sm:max-w-[40%]")}>
                  {project.technologies[0]}
                </span>
              )}
            </div>
            {project.github && <RowGitHub github={project.github} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The title as the one link to the project page: no second «Открыть проект ›». */
function ProjectLink({ slug, project }: { slug: string; project: PublicProject }) {
  return (
    <Link
      href={`/u/${encodeURIComponent(slug)}/projects/${encodeURIComponent(project.id)}`}
      className="underline underline-offset-4"
    >
      {project.title}
    </Link>
  );
}
