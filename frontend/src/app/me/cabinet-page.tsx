"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { BrandMark } from "@/components/brand-mark";
import { PixelAvatar } from "@/components/pixel-avatar";
import { RequestErrorAlert } from "@/components/request-error";
import { Button } from "@/components/ui/button";
import { ApiError, getProfile, logout, mediaUrl, type OwnProfileResponse } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * What the header shows (GitHub data from the own profile), plus the slug, the
 * status and the consent: they say whether projects are on the public page.
 */
export type Account = Pick<
  OwnProfileResponse,
  "avatar_url" | "github_login" | "slug" | "status" | "distribution"
>;

/** A recruiter in the header: only the login, there is no avatar (ADR-0036). */
type RecruiterAccount = { yandex_login: string };

/**
 * Loads the header's account for screens that do not load the profile
 * themselves. A 401 leaves for /login; any other failure leaves the header
 * with only «Выйти» (DESIGN.md).
 */
export function useAccount(): Account | null {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getProfile({ signal: controller.signal }).then(
      (profile) => setAccount(profile),
      (error: unknown) => {
        if (!controller.signal.aborted && error instanceof ApiError && error.status === 401) {
          router.replace("/login");
        }
      },
    );
    return () => controller.abort();
  }, [router]);

  return account;
}

/** The cabinet frame: header, optional tabs, then the screen. */
export function CabinetPage({
  account,
  tab,
  wide = false,
  children,
}: {
  account: Account | RecruiterAccount | null;
  /** The active tab; the project form has no tabs (mockup project-form.png). */
  tab?: CabinetTab;
  /** The recruiter's screen: as wide as the catalog, for the same cards. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex min-h-screen w-full flex-col gap-6 p-6",
        wide ? "max-w-5xl" : "max-w-4xl",
      )}
    >
      <CabinetHeader account={account} />
      {tab && <CabinetTabs active={tab} />}
      <main className="flex flex-col gap-6">{children}</main>
    </div>
  );
}

type CabinetTab = "profile" | "projects" | "analytics";

const TABS = [
  { key: "profile", href: "/me", label: "Профиль" },
  { key: "projects", href: "/me/projects", label: "Проекты" },
  { key: "analytics", href: "/me/analytics", label: "Аналитика" },
] as const;

function CabinetTabs({ active }: { active: CabinetTab }) {
  return (
    <nav aria-label="Кабинет">
      <ul className="flex flex-wrap gap-4">
        {TABS.map((tab) => {
          const current = tab.key === active;
          return (
            <li key={tab.key}>
              <Button asChild variant={current ? "default" : "secondary"}>
                <Link href={tab.href} aria-current={current ? "page" : undefined}>
                  {tab.label}
                </Link>
              </Button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** «Выйти»: in the header and on the terms screen. */
export function useLogout() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function handleLogout() {
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await logout();
      router.replace("/login");
    } catch (failure) {
      setError(failure);
      setPending(false);
    }
  }

  return { pending, error, logout: handleLogout };
}

function CabinetHeader({ account }: { account: Account | RecruiterAccount | null }) {
  const { pending, error: logoutError, logout: handleLogout } = useLogout();

  // Our copy of the GitHub avatar on /media (ADR-0032); anything else is not loaded.
  const developer = account && !("yandex_login" in account) ? account : null;
  const avatarUrl = developer?.avatar_url ? mediaUrl(developer.avatar_url) : null;

  return (
    <header className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <BrandMark />
        <div className="flex items-center gap-4">
          {account && "yandex_login" in account && (
            <div className="flex flex-col">
              <span className="text-lg break-all">{account.yandex_login}</span>
              <span className="text-sm text-text-muted">Источник: Яндекс ID</span>
            </div>
          )}
          {developer && (
            <>
              {avatarUrl ? (
                // A plain img, as for screenshots.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="size-12 rounded-full border-4 border-accent bg-panel shadow-pixel"
                />
              ) : (
                <PixelAvatar className="size-12" />
              )}
              <div className="flex flex-col">
                <span className="text-lg break-all">@{developer.github_login}</span>
                <span className="text-sm text-text-muted">Источник: GitHub</span>
              </div>
            </>
          )}
          <Button variant="secondary" onClick={handleLogout} disabled={pending}>
            Выйти
          </Button>
        </div>
      </div>
      {logoutError !== null && <RequestErrorAlert error={logoutError} />}
    </header>
  );
}

/** A panel with «Загрузка…», shared by the cabinet screens. */
export function LoadingPanel() {
  return (
    <section className="bg-panel px-8 py-10 shadow-panel">
      <p role="status" className="text-xl">
        Загрузка…
      </p>
    </section>
  );
}

/** A load failure with «Повторить». */
export function LoadErrorPanel({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <section className="flex flex-col items-start gap-6 bg-panel px-8 py-10 shadow-panel">
      <RequestErrorAlert error={error} />
      <Button onClick={onRetry}>Повторить</Button>
    </section>
  );
}
