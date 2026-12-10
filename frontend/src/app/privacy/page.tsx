import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { BrandMark } from "@/components/brand-mark";
import { SectionHeading } from "@/components/section-heading";
import { DISTRIBUTION_VERSION } from "@/legal/versions";

export const metadata: Metadata = {
  title: "Политика данных — Developer Profile Platform",
};

// A draft from the system's facts (ADR-0020, ADR-0028 – ADR-0032). The operator
// and the address are filled in by the owner, and a lawyer checks the text,
// before the launch (step 9.8).
const OPERATOR = "[оператор — заполнить до запуска]";
const CONTACT = "[адрес для обращений — заполнить до запуска]";

const LINK = "underline underline-offset-4";
const LIST = "flex list-disc flex-col gap-2 pl-6";

/** For each purpose the basis, the place and the term (ADR-0031, п. 6). */
const PURPOSES: { purpose: string; data: string; basis: string; place: string; term: string }[] = [
  {
    purpose: "Вход, профиль и проекты",
    data: "Данные из GitHub, профиль, контакты, проекты и скриншоты.",
    basis: "Пользовательское соглашение: его заключение и исполнение.",
    place: "База данных и диск сервера в России.",
    term: "Пока существует аккаунт.",
  },
  {
    purpose: "Публичная страница",
    data: "Категории, которые вы отметили при публикации.",
    basis: "Ваше согласие на распространение персональных данных.",
    place: "Тот же сервер в России.",
    term: "Пока вы не отзовёте согласие или не удалите аккаунт.",
  },
  {
    purpose: "Подтверждение согласий",
    data: "Id и логин GitHub, дата и время, версия текста, выбранные категории и условия, отзыв согласия и удаление аккаунта.",
    basis: "Обязанность оператора доказать, что согласие было (ч. 3 ст. 9 закона № 152-ФЗ).",
    place: "База данных на сервере в России.",
    term: "Пока существует аккаунт и 3 года после его удаления, без данных профиля.",
  },
  {
    purpose: "Сессия",
    data: "Cookie сессии в вашем браузере и её хеш на сервере; на время входа — ещё одна cookie, которая защищает вход от подделки.",
    basis: "Пользовательское соглашение: без cookie нельзя войти.",
    place: "Ваш браузер и база данных на сервере в России.",
    term: "Cookie сессии — до 14 дней или до выхода, cookie входа — до 10 минут. Просроченный хеш удаляется при следующем входе любого пользователя.",
  },
  {
    purpose: "Защита от злоупотреблений",
    data: "IP-адрес: по нему ограничивается частота входа, открытия контактов и отправки счётчиков.",
    basis: "Законный интерес оператора: защита сайта и контактов от массового сбора.",
    place: "Только память сервера в России.",
    term: "Не дольше часа.",
  },
  {
    purpose: "Разбор сбоев",
    data: "IP-адрес и адрес запроса, который сервер не смог обработать. В журнале обычных запросов IP нет.",
    basis: "Законный интерес оператора: работа сайта.",
    place: "Журнал ошибок на сервере в России.",
    term: "Пока журнал не перезапишется более новыми записями.",
  },
  {
    purpose: "Восстановление после сбоя",
    data: "Резервные копии базы данных и файлов.",
    basis: "То же, что у данных в копии.",
    place: "Зашифрованное хранилище в России, отдельно от сервера.",
    term: "30 дней.",
  },
];

const SECTIONS: { id: string; title: string; body: ReactNode }[] = [
  {
    id: "collect",
    title: "Что мы храним",
    body: (
      <ul className={LIST}>
        <li>
          Из GitHub при входе: id и логин, копию аватара и email, если он открыт в GitHub. Email из
          GitHub нигде не публикуется.
        </li>
        <li>
          Профиль: отображаемое имя (можно указать псевдоним), заголовок, «О себе», локацию и
          контакты, которые вы добавили.
        </li>
        <li>
          Проекты: тексты, технологии, ссылку на демо и скриншоты. Метаданные снимков (EXIF, в том
          числе геолокация) удаляются при загрузке.
        </li>
        <li>
          Привязанные публичные репозитории и их данные из GitHub: название, описание, языки, дату
          последнего изменения, признаки форка и архива, а также кто вы в репозитории — владелец или
          участник.
        </li>
        <li>
          Записи о принятии{" "}
          <Link href="/terms" className={LINK}>
            пользовательского соглашения
          </Link>
          , о согласии на распространение и о его отзыве.
        </li>
      </ul>
    ),
  },
  {
    id: "public",
    title: "Что видят другие",
    body: (
      <>
        <p>
          Профиль закрыт, пока вы его не опубликуете. Для публикации нужно отдельное{" "}
          <Link href={`/consent/${DISTRIBUTION_VERSION}`} className={LINK}>
            согласие на распространение
          </Link>
          : в нём вы отмечаете, какие данные показывать, и указываете условия. Неотмеченное хранится
          в кабинете и не публикуется. Условия видны на странице профиля.
        </p>
        <p>
          Изменить или отозвать согласие можно в кабинете в любой момент. После отзыва страницы
          профиля и проектов перестают открываться сразу, а данные остаются в кабинете. Черновики и
          закрытые проекты не видны никому, кроме вас.
        </p>
        <p>
          Telegram, LinkedIn и другие ссылки показываются на странице профиля. Email и телефон
          показываются посетителю только после нажатия на кнопку и не попадают в код страницы.
        </p>
      </>
    ),
  },
  {
    id: "purposes",
    title: "Цели, основания и сроки",
    body: (
      <ul className="flex flex-col gap-8">
        {PURPOSES.map(({ purpose, data, basis, place, term }) => (
          <li key={purpose} className="flex flex-col gap-3">
            <h3 className="text-xl">{purpose}</h3>
            <dl className="flex flex-col gap-2">
              <Fact name="Данные">{data}</Fact>
              <Fact name="Основание">{basis}</Fact>
              <Fact name="Где">{place}</Fact>
              <Fact name="Срок">{term}</Fact>
            </dl>
          </li>
        ))}
      </ul>
    ),
  },
  {
    id: "visitors",
    title: "Посетители и счётчики",
    body: (
      <>
        <p>Рекламы и сторонних трекеров нет. Посетителю без входа cookie не ставятся.</p>
        <p>
          Владелец профиля видит, сколько раз за день открывали его профиль и проекты и нажимали
          на демо, GitHub и контакты. Хранятся только эти суммы за день: без IP, cookie и
          каких-либо данных о посетителе. Свои просмотры владельца не считаются.
        </p>
      </>
    ),
  },
  {
    id: "others",
    title: "Кому передаются данные",
    body: (
      <ul className={LIST}>
        <li>
          GitHub — для входа и чтения публичных данных привязанных репозиториев. Аватар хранится у
          нас, поэтому страницы профилей не обращаются к GitHub из браузера посетителя.
        </li>
        <li>Хостинг сервера в России — на нём работают сайт и база данных.</li>
        <li>Хранилище резервных копий в России — в зашифрованном виде.</li>
        <li>Сервис мониторинга получает только сигналы «работает» и «сбой», без данных о вас.</li>
      </ul>
    ),
  },
  {
    id: "retention",
    title: "Удаление аккаунта",
    body: (
      <>
        <p>
          Удалить аккаунт можно в кабинете, в разделе «Удаление аккаунта»: профиль, контакты,
          проекты, скриншоты, аватар и привязки репозиториев удаляются сразу.
        </p>
        <p>После удаления остаются:</p>
        <ul className={LIST}>
          <li>резервные копии — до 30 дней;</li>
          <li>
            записи о принятии соглашения, о согласии на распространение, о его отзыве и об удалении
            аккаунта — 3 года, без данных профиля;
          </li>
          <li>
            внутренний номер аккаунта и время удаления: по ним аккаунт удаляется снова, если сервер
            восстановят из копии. Запись старше 30 дней стирается при следующем обновлении сервера;
          </li>
          <li>
            публичные данные репозиториев, полученные из GitHub: без связи с аккаунтом, но название
            репозитория может содержать ваш логин.
          </li>
        </ul>
        <p>
          Доступ приложения к GitHub отзывается отдельно, в{" "}
          <a
            href="https://github.com/settings/applications"
            target="_blank"
            rel="noopener noreferrer"
            className={LINK}
          >
            настройках GitHub
          </a>
          .
        </p>
      </>
    ),
  },
  {
    id: "operator",
    title: "Оператор и обращения",
    body: (
      <>
        <p>
          Оператор: {OPERATOR}. Вопросы о данных и требования об их удалении: {CONTACT}.
        </p>
        <p>
          Если на чужой странице есть ваши данные без законного основания, напишите на этот же адрес
          и укажите ссылку на страницу.
        </p>
      </>
    ),
  },
];

function Fact({ name, children }: { name: string; children: string }) {
  return (
    <div className="grid gap-x-6 sm:grid-cols-[8rem_1fr]">
      <dt className="text-text-muted">{name}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

export default function PrivacyPage() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 p-6">
      <header>
        <Link href="/" aria-label="На главную">
          <BrandMark />
        </Link>
      </header>
      <main className="flex flex-col gap-8">
        <h1 className="font-heading text-2xl leading-relaxed uppercase">Политика данных</h1>
        {SECTIONS.map((section) => (
          <section
            key={section.id}
            aria-labelledby={`privacy-${section.id}`}
            className="flex flex-col gap-4"
          >
            <SectionHeading id={`privacy-${section.id}`} marker="label">
              {section.title}
            </SectionHeading>
            <div className="flex flex-col gap-3 bg-panel px-8 py-6 text-lg leading-relaxed shadow-panel">
              {section.body}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}
