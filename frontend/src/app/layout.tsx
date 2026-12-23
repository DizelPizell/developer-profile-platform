import type { Metadata } from "next";
import Link from "next/link";

import { pressStart2P, tektur } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "Developer Profile Platform",
  description: "Профиль разработчика, подтверждённый реальными проектами.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={`${pressStart2P.variable} ${tektur.variable}`}>
      <body>
        {children}
        <footer className="mx-auto flex w-full max-w-4xl flex-wrap gap-x-6 gap-y-2 px-6 pb-6 text-sm text-text-muted">
          <Link href="/developers" className="underline underline-offset-4">
            Каталог разработчиков
          </Link>
          <Link href="/privacy" className="underline underline-offset-4">
            Политика данных
          </Link>
          <Link href="/terms" className="underline underline-offset-4">
            Пользовательское соглашение
          </Link>
        </footer>
      </body>
    </html>
  );
}
