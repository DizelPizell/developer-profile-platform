"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { RequestErrorAlert } from "@/components/request-error";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { ApiError, unpublishProfile, type OwnProfileResponse } from "@/lib/api";

/**
 * «Отозвать согласие и скрыть профиль» with its dialog (consent.png): the withdrawal
 * of the consent as a whole. It works without the current terms (ADR-0030, п. 9).
 */
export function RevokeConsentButton({
  disabled = false,
  onRevoked,
}: {
  disabled?: boolean;
  onRevoked: (profile: OwnProfileResponse) => void;
}) {
  const router = useRouter();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function openChange(next: boolean) {
    if (pending) {
      return;
    }
    setOpen(next);
    setError(null);
  }

  async function handleRevoke() {
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      const profile = await unpublishProfile();
      setPending(false);
      setOpen(false);
      onRevoked(profile);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) {
        router.replace("/login");
        return;
      }
      setError(failure);
      setPending(false);
    }
  }

  return (
    <>
      <Button
        ref={trigger}
        type="button"
        variant="danger"
        // The long text wraps on a phone; «!» because cn does not merge classes.
        className="h-auto! min-h-10 max-w-full whitespace-normal!"
        disabled={disabled}
        onClick={() => openChange(true)}
      >
        Отозвать согласие и скрыть профиль
      </Button>
      <AlertDialog open={open} onOpenChange={openChange}>
        <AlertDialogContent
          // Radix returns focus only to its own trigger. After the withdrawal the button is
          // gone, and the consent block of the cabinet takes the focus.
          onCloseAutoFocus={() =>
            (trigger.current ?? document.getElementById("consent"))?.focus({ preventScroll: true })
          }
        >
          <AlertDialogTitle>Отозвать согласие?</AlertDialogTitle>
          <AlertDialogDescription>
            Профиль станет черновиком и перестанет открываться по ссылке. Профиль, контакты и
            проекты останутся в кабинете.
          </AlertDialogDescription>
          <p className="text-base leading-relaxed text-text-muted">
            Опубликовать снова можно в любой момент — с новым согласием. Записи о согласии и об
            отзыве хранятся: они подтверждают, на что вы соглашались.
          </p>
          {error !== null && <RequestErrorAlert error={error} />}
          <div className="flex flex-wrap gap-4">
            <AlertDialogCancel asChild>
              <Button variant="secondary" disabled={pending}>
                Отмена
              </Button>
            </AlertDialogCancel>
            <Button variant="destructive" disabled={pending} onClick={() => void handleRevoke()}>
              {pending ? "Отзываем…" : "Отозвать и скрыть"}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
