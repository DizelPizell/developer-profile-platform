"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";

import { FormField } from "@/components/form-field";
import { RequestErrorAlert } from "@/components/request-error";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  ApiError,
  CONDITIONS_MAX_LENGTH,
  conditionsError,
  CONSENT_CATEGORIES,
  missingProfileFields,
  publishProfile,
  REQUIRED_CONSENT_CATEGORIES,
  type ConsentCategory,
  type DistributionGrant,
  type OwnProfileResponse,
  type ProfileField,
  type Restrictions,
} from "@/lib/api";
import { cn } from "@/lib/utils";

import { CONTACT_CATEGORY } from "./profile-contacts";

export const CATEGORY_NAME: Record<ConsentCategory, string> = {
  DISPLAY_NAME: "Отображаемое имя",
  HEADLINE: "Заголовок",
  GITHUB_LOGIN: "Логин GitHub",
  AVATAR: "Аватар",
  BIO: "О себе",
  LOCATION: "Локация",
  LINKS: "Ссылки",
  EMAIL: "Email",
  PHONE: "Телефон",
  PROJECTS: "Проекты",
  CATALOG: "Каталог",
};

const CATEGORY_NOTE: Partial<Record<ConsentCategory, string>> = {
  DISPLAY_NAME: "обязательно",
  HEADLINE: "обязательно",
  GITHUB_LOGIN: "обязательно · кнопка GitHub и адреса репозиториев на карточках",
  AVATAR: "копия аватара GitHub",
  LINKS: "Telegram, LinkedIn, другие",
  EMAIL: "показывается по клику",
  PHONE: "показывается по клику",
  PROJECTS: "опубликованные проекты: описание, скриншоты, демо, данные GitHub",
  CATALOG:
    "карточка в каталоге разработчиков: найти профиль смогут и те, кому вы не давали ссылку. Поиск — по имени и заголовку, отбор — по технологиям проектов",
};

/** Whether the stored profile has data of the category; null where that is not shown. */
function categoryState(
  profile: OwnProfileResponse,
  category: ConsentCategory,
): { filled: boolean; text: string } | null {
  const state = (filled: boolean) => ({ filled, text: filled ? "заполнено" : "пусто" });
  switch (category) {
    case "GITHUB_LOGIN":
    case "PROJECTS":
    case "CATALOG":
      return null;
    case "DISPLAY_NAME":
      return state(Boolean(profile.display_name));
    case "HEADLINE":
      return state(Boolean(profile.headline));
    case "BIO":
      return state(Boolean(profile.bio));
    case "LOCATION":
      return state(Boolean(profile.location));
    case "AVATAR":
      return { filled: profile.avatar_url !== null, text: profile.avatar_url ? "есть" : "нет" };
    default: {
      const count = profile.contacts.filter((c) => CONTACT_CATEGORY[c.type] === category).length;
      return category === "LINKS" && count > 0
        ? { filled: true, text: `заполнено: ${count}` }
        : state(count > 0);
    }
  }
}

/** The fields of a grant, without granted_at, in one order: for «Ничего не изменилось.» */
function grantKey({ version, categories, restrictions: r }: DistributionGrant): string {
  return JSON.stringify([
    version,
    CONSENT_CATEGORIES.filter((category) => categories.includes(category)),
    r.mode === "SET" ? [r.no_transfer, r.no_processing, r.conditions] : null,
  ]);
}

const CONDITIONS_ERROR: Record<string, string> = {
  string_too_long: `Не больше ${CONDITIONS_MAX_LENGTH} символов.`,
  control_characters: "Недопустимые символы.",
};

/**
 * The consent to distribution (consent.png, ADR-0030): «Публикация профиля» without a
 * consent in force, «Изменить согласие» with one. Nothing optional is chosen for the
 * person: no ticked category and no conditions by default. Mounted while open.
 */
export function ConsentDialog({
  profile,
  version,
  text,
  onClose,
  onGranted,
  onIncomplete,
}: {
  /** The stored profile. */
  profile: OwnProfileResponse;
  version: string;
  /** The rendered text of this version. */
  text: ReactNode;
  onClose: () => void;
  onGranted: (profile: OwnProfileResponse) => void;
  /** The required fields were cleared in another tab. */
  onIncomplete: (fields: ProfileField[]) => void;
}) {
  const router = useRouter();
  // «Опубликовать», «Изменить согласие» or the link in a hint: focus goes back to it.
  const [opener] = useState(() => document.activeElement);
  const current = profile.status === "PUBLISHED" ? profile.distribution : null;
  const currentSet = current?.restrictions.mode === "SET" ? current.restrictions : null;

  const [categories, setCategories] = useState<readonly ConsentCategory[]>(
    current?.categories ?? REQUIRED_CONSENT_CATEGORIES,
  );
  const [mode, setMode] = useState<Restrictions["mode"] | null>(current?.restrictions.mode ?? null);
  // Kept while the dialog is open, also when the other mode hides them.
  const [noTransfer, setNoTransfer] = useState(currentSet?.no_transfer ?? false);
  const [noProcessing, setNoProcessing] = useState(currentSet?.no_processing ?? false);
  const [conditions, setConditions] = useState(currentSet?.conditions ?? "");

  const [pending, setPending] = useState(false);
  // Blocks a second request before the disabled state reaches the DOM.
  const inFlight = useRef(false);
  const [error, setError] = useState<unknown>(null);
  const outdated = error instanceof ApiError && error.code === "CONSENT_VERSION_OUTDATED";
  const conditionsErrorType = conditionsError(error);

  function buildGrant(): DistributionGrant | string {
    if (mode === null) {
      return "Выберите условия распространения.";
    }
    const ownConditions = conditions.trim() || null;
    if (mode === "SET" && !noTransfer && !noProcessing && ownConditions === null) {
      return "Выберите хотя бы один запрет или напишите условия.";
    }
    const grant: DistributionGrant = {
      version,
      categories: CONSENT_CATEGORIES.filter((category) => categories.includes(category)),
      restrictions:
        mode === "NONE"
          ? { mode }
          : {
              mode,
              no_transfer: noTransfer,
              no_processing: noProcessing,
              conditions: ownConditions,
            },
    };
    return current && grantKey(grant) === grantKey(current) ? "Ничего не изменилось." : grant;
  }
  /** What to send, or why there is nothing to send yet. */
  const grant = buildGrant();

  function toggle(category: ConsentCategory, checked: boolean) {
    setCategories((chosen) =>
      checked
        ? [...chosen, category]
        : chosen.filter(
            (other) =>
              other !== category &&
              // The catalog shows projects: the API refuses it without them (ADR-0035).
              !(category === "PROJECTS" && other === "CATALOG"),
          ),
    );
  }

  // Never CATALOG: it is not stored data but a wider audience, the person ticks it.
  function tickFilled() {
    setCategories((chosen) =>
      CONSENT_CATEGORIES.filter(
        (category) =>
          chosen.includes(category) ||
          category === "PROJECTS" ||
          categoryState(profile, category)?.filled,
      ),
    );
  }

  async function submit() {
    if (inFlight.current || typeof grant === "string") {
      return;
    }
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      onGranted(await publishProfile(grant));
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) {
        router.replace("/login");
        return;
      }
      const missing = missingProfileFields(failure);
      if (missing.length > 0) {
        onIncomplete(missing);
        return;
      }
      setError(failure);
      setPending(false);
      inFlight.current = false;
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) {
          onClose();
        }
      }}
    >
      <DialogContent
        // «!» because cn does not merge classes. The whole screen on a phone.
        className="max-w-3xl! gap-5! bg-panel! max-sm:h-full! max-sm:max-h-full! max-sm:w-full! max-sm:p-4!"
        // A click beside the dialog would lose the choice.
        onInteractOutside={(event) => event.preventDefault()}
        onCloseAutoFocus={() => {
          // Radix returns focus only to its own trigger. A given consent can remove the
          // opener; then the block that shows the consent takes the focus.
          const target = opener?.isConnected ? opener : document.getElementById("consent");
          if (target instanceof HTMLElement) {
            target.focus({ preventScroll: true });
          }
        }}
      >
        <div className="flex flex-col gap-2">
          <DialogTitle className="font-heading! leading-relaxed! tracking-normal! text-text!">
            {current ? "Изменить согласие" : "Публикация профиля"}
          </DialogTitle>
          <p className="text-sm text-text-muted">
            Согласие на распространение персональных данных · версия {version}
          </p>
        </div>
        <DialogDescription className="leading-relaxed text-text!">
          {current
            ? "Новое согласие заменит действующее сразу: снятые данные пропадут со страницы, отмеченные — появятся."
            : "Опубликованный профиль увидит любой, у кого есть ссылка, а с отметкой «Каталог» его можно найти и без ссылки. Выберите, какие данные показывать и на каких условиях. Изменить выбор или отозвать согласие можно в любой момент в кабинете."}
        </DialogDescription>
        {/* A tab stop, so the text scrolls from the keyboard. */}
        <div
          role="region"
          aria-label="Текст согласия"
          tabIndex={0}
          className="h-48 shrink-0 overflow-y-auto border-2 border-text-muted bg-bg px-4 py-3"
        >
          {text}
        </div>

        <fieldset disabled={pending} className="flex min-w-0 flex-col gap-5">
          <div role="group" aria-labelledby="consent-categories" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <h3 id="consent-categories" className="caps-label text-label">
                Что публиковать
              </h3>
              <button
                type="button"
                onClick={tickFilled}
                className="cursor-pointer text-sm underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Отметить все заполненные
              </button>
            </div>
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {CONSENT_CATEGORIES.filter((category) => category !== "CATALOG").map((category) => {
                const note = CATEGORY_NOTE[category];
                const state = categoryState(profile, category);
                return (
                  <Choice
                    key={category}
                    type="checkbox"
                    id={`consent-${category}`}
                    label={CATEGORY_NAME[category]}
                    checked={categories.includes(category)}
                    locked={REQUIRED_CONSENT_CATEGORIES.includes(category)}
                    onChange={(checked) => toggle(category, checked)}
                  >
                    {note}
                    {note && state && " · "}
                    {state && (
                      <span className={state.filled ? "text-success" : undefined}>
                        {state.text}
                      </span>
                    )}
                  </Choice>
                );
              })}
            </div>
            <div className="border-t-4 border-outline pt-4">
              <Choice
                type="checkbox"
                id="consent-CATALOG"
                label={CATEGORY_NAME.CATALOG}
                checked={categories.includes("CATALOG")}
                disabled={!categories.includes("PROJECTS")}
                onChange={(checked) => toggle("CATALOG", checked)}
              >
                {CATEGORY_NOTE.CATALOG}
                {!categories.includes("PROJECTS") && (
                  <>
                    . <span className="text-text">Сначала отметьте «Проекты»</span>
                  </>
                )}
              </Choice>
            </div>
            <p className="text-sm text-text-muted">
              Неотмеченное хранится в кабинете, но не публикуется. Пустое поле с отметкой начнёт
              публиковаться, когда вы его заполните.
            </p>
          </div>

          <div
            role="radiogroup"
            aria-labelledby="consent-restrictions"
            aria-required="true"
            className="flex flex-col gap-3"
          >
            <h3 id="consent-restrictions" className="caps-label text-label">
              Условия распространения <span aria-hidden="true">*</span>
            </h3>
            <Choice
              type="radio"
              id="consent-mode-none"
              label="Не устанавливаю ограничений"
              checked={mode === "NONE"}
              onChange={() => setMode("NONE")}
            >
              Опубликованные данные можно распространять без запретов и условий.
            </Choice>
            <Choice
              type="radio"
              id="consent-mode-set"
              label="Устанавливаю запреты или условия"
              checked={mode === "SET"}
              onChange={() => setMode("SET")}
            >
              Выберите хотя бы один пункт. Условия публикуются на странице профиля.
            </Choice>
          </div>
          {mode === "SET" && (
            <div
              role="group"
              aria-label="Запреты и условия"
              className="ml-3 flex flex-col gap-3 border-l-4 border-frame pl-4 sm:ml-9"
            >
              <Choice
                type="checkbox"
                id="consent-no-transfer"
                label="Запрещаю передачу третьим лицам"
                checked={noTransfer}
                onChange={setNoTransfer}
              >
                Кроме предоставления доступа к странице.
              </Choice>
              <Choice
                type="checkbox"
                id="consent-no-processing"
                label="Запрещаю обработку неопределённым кругом лиц"
                checked={noProcessing}
                onChange={setNoProcessing}
              >
                Кроме получения доступа к странице.
              </Choice>
              <FormField
                id="consent-conditions"
                label="Свои условия"
                hint="Простой текст. Необязательно, если выбран запрет выше."
                value={conditions}
                maxLength={CONDITIONS_MAX_LENGTH}
                error={
                  conditionsErrorType === null
                    ? undefined
                    : (CONDITIONS_ERROR[conditionsErrorType] ?? "Некорректное значение.")
                }
                multiline
                onChange={setConditions}
              />
            </div>
          )}
        </fieldset>

        {outdated ? (
          <Alert className="flex flex-col items-start gap-3">
            <p className="caps-label">Текст согласия изменился</p>
            <p className="text-text">
              Пока страница была открыта, вышла новая версия согласия. Обновите страницу, чтобы
              прочитать её, — выбор придётся сделать заново.
            </p>
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Обновить страницу
            </Button>
          </Alert>
        ) : (
          error !== null && conditionsErrorType === null && <RequestErrorAlert error={error} />
        )}

        <div className="flex flex-col gap-3 border-t-4 border-outline pt-4 sm:flex-row sm:items-center">
          <p role="status" className="text-sm text-text-muted sm:mr-auto">
            {typeof grant === "string" ? grant : ""}
          </p>
          <div className="flex shrink-0 flex-col-reverse gap-3 sm:flex-row">
            <Button variant="secondary" disabled={pending} onClick={onClose}>
              Отмена
            </Button>
            <Button
              variant="label"
              disabled={typeof grant === "string" || pending || outdated}
              onClick={() => void submit()}
            >
              {current
                ? pending
                  ? "Сохраняем…"
                  : "Сохранить согласие"
                : pending
                  ? "Публикуем…"
                  : "Дать согласие и опубликовать"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A native checkbox or radio button with its explanation. */
function Choice({
  type,
  id,
  label,
  checked,
  locked = false,
  disabled = false,
  onChange,
  children,
}: {
  type: "checkbox" | "radio";
  id: string;
  label: string;
  checked: boolean;
  /** A required category: ticked and not to be unticked. */
  locked?: boolean;
  /** Not available yet; the note says why. */
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <input
        type={type}
        id={id}
        name={type === "radio" ? "consent-mode" : undefined}
        checked={checked}
        disabled={locked || disabled}
        aria-describedby={`${id}-note`}
        onChange={(event) => onChange(event.target.checked)}
        className={cn(
          "mt-0.5 grid size-6 shrink-0 cursor-pointer appearance-none place-content-center border-2 border-text-muted bg-bg leading-none disabled:cursor-not-allowed",
          type === "radio"
            ? "rounded-full checked:before:size-3 checked:before:rounded-full checked:before:bg-label checked:before:content-['']"
            : "checked:before:content-['✓']",
          type === "checkbox" &&
            (locked
              ? "border-frame! bg-frame! text-text-muted"
              : "checked:border-outline checked:bg-accent"),
          disabled && "opacity-50",
        )}
      />
      <div className="flex min-w-0 flex-col">
        <label htmlFor={id} className={disabled ? "opacity-50" : locked ? undefined : "cursor-pointer"}>
          {label}
        </label>
        <p id={`${id}-note`} className="text-sm text-text-muted">
          {children}
        </p>
      </div>
    </div>
  );
}
