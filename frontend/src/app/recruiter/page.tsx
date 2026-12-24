import type { Metadata } from "next";

import { parsePage } from "@/app/me/repositories/page-param";
import { SAVED_PAGE_MAX } from "@/lib/api";

import { RecruiterScreen } from "./recruiter-screen";

export const metadata: Metadata = {
  title: "Сохранённые кандидаты — Developer Profile Platform",
};

export default async function RecruiterPage({ searchParams }: PageProps<"/recruiter">) {
  const { page } = await searchParams;
  return <RecruiterScreen page={parsePage(page, SAVED_PAGE_MAX)} />;
}
