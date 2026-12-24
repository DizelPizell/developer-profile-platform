"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { RequestErrorAlert } from "@/components/request-error";
import { SectionHeading } from "@/components/section-heading";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, deleteAccount, type AccountKind } from "@/lib/api";

/** What goes and what stays, for each kind of account (DESIGN.md, ADR-0036). */
const TEXT: Record<
  AccountKind,
  { section: string; dialog: string; kept: string; provider: string; settings: string; url: string }
> = {
  DEVELOPER: {
    section:
      "Удалятся профиль, контакты, проекты со скриншотами и привязки репозиториев. Публичная страница перестанет открываться. Отменить нельзя.",
    dialog: "Профиль, контакты, проекты и скриншоты удалятся сразу и навсегда. Отменить нельзя.",
    kept: "В резервных копиях данные остаются до 30 дней. Записи о принятии соглашения, о согласии на распространение и о его отзыве хранятся 3 года после удаления, без данных профиля.",
    provider: "GitHub",
    settings: "настройках GitHub",
    url: "https://github.com/settings/applications",
  },
  RECRUITER: {
    section: "Удалятся аккаунт и список сохранённых кандидатов. Отменить нельзя.",
    dialog:
      "Аккаунт и список сохранённых кандидатов удалятся сразу и навсегда. Отменить нельзя.",
    kept: "В резервных копиях данные остаются до 30 дней. Записи о принятии соглашения хранятся 3 года после удаления.",
    provider: "Яндекс ID",
    settings: "настройках Яндекс ID",
    // «Доступы к данным», named by yandex.ru/dev/id/doc/ru/tokens/token-invalidate.
    url: "https://id.yandex.ru/personal/data-access",
  },
};

type AccountProps = { kind: AccountKind; login: string };

/** «Удаление аккаунта» under the profile form and the saved list (DESIGN.md, ADR-0028). */
export function AccountDeletion({ kind, login }: AccountProps) {
  return (
    <section aria-labelledby="account-deletion" className="flex flex-col gap-4">
      <SectionHeading id="account-deletion" marker="muted">
        Удаление аккаунта
      </SectionHeading>
      <div className="flex flex-col items-start gap-4 bg-panel px-8 py-8 shadow-panel">
        <p className="text-lg leading-relaxed">{TEXT[kind].section}</p>
        <p className="text-base leading-relaxed text-text-muted">
          Что мы храним и как долго — в <Link href="/privacy" className="underline underline-offset-4">политике данных</Link>.
        </p>
        <DeleteAccountButton kind={kind} login={login} />
      </div>
    </section>
  );
}

/**
 * «Удалить аккаунт» with its dialog, also on the terms screen. The dialog asks for
 * the login: the API deletes at once and for good.
 */
export function DeleteAccountButton({
  kind,
  login,
  variant = "destructive",
  disabled = false,
}: AccountProps & {
  variant?: "destructive" | "danger";
  disabled?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const text = TEXT[kind];
  // GitHub and Yandex logins ignore case.
  const confirmed = typed.trim().toLowerCase() === login.toLowerCase();

  function openChange(next: boolean) {
    if (pending) {
      return;
    }
    setOpen(next);
    setTyped("");
    setError(null);
  }

  async function handleDelete() {
    if (!confirmed || pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await deleteAccount();
      router.replace("/login");
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) {
        // No session: nothing left to delete here.
        router.replace("/login");
        return;
      }
      setError(failure);
      setPending(false);
    }
  }

  return (
    <>
      <Button variant={variant} disabled={disabled} onClick={() => openChange(true)}>
        Удалить аккаунт
      </Button>
      <AlertDialog open={open} onOpenChange={openChange}>
        <AlertDialogContent>
          <AlertDialogTitle>Удалить аккаунт?</AlertDialogTitle>
          <AlertDialogDescription>{text.dialog}</AlertDialogDescription>
          <p className="text-base leading-relaxed text-text-muted">{text.kept}</p>
          <p className="text-base leading-relaxed text-text-muted">
            Доступ приложения к {text.provider} отзывается отдельно — в{" "}
            <a
              href={text.url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4"
            >
              {text.settings}
            </a>
            .
          </p>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void handleDelete();
            }}
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="account-deletion-login">
                Введите логин «{login}», чтобы подтвердить
              </Label>
              <Input
                id="account-deletion-login"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={typed}
                disabled={pending}
                onChange={(event) => setTyped(event.target.value)}
              />
            </div>
            {error !== null && <RequestErrorAlert error={error} />}
            <div className="flex flex-wrap gap-4">
              <Button type="submit" variant="destructive" disabled={!confirmed || pending}>
                {pending ? "Удаляем…" : "Удалить навсегда"}
              </Button>
              <AlertDialogCancel asChild>
                <Button variant="secondary" disabled={pending}>
                  Отмена
                </Button>
              </AlertDialogCancel>
            </div>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
