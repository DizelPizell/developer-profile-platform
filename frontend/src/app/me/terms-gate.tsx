"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { ApiError, getMe, getProfile, onTermsRequired, type OwnProfileResponse } from "@/lib/api";

import { CabinetPage, LoadErrorPanel, LoadingPanel } from "./cabinet-page";
import { TermsScreen } from "./terms-screen";

type Gate =
  | { status: "loading" }
  | { status: "accepted" }
  | { status: "required"; profile: OwnProfileResponse; renewed: boolean }
  | { status: "error"; error: unknown };

/**
 * The terms of use over every /me/* page (DESIGN.md, ADR-0030). The page itself is not
 * mounted until the current version is accepted, so it sends no request and shows no
 * button. A 403 TERMS_NOT_ACCEPTED of any later request asks /auth/me again: a new
 * version came out while the cabinet was open.
 */
export function TermsGate({
  version,
  text,
  children,
}: {
  version: string;
  text: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [gate, setGate] = useState<Gate>({ status: "loading" });

  useEffect(() => onTermsRequired(() => setAttempt((n) => n + 1)), []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function check() {
      const { terms_accepted: accepted } = await getMe({ signal });
      return accepted ? null : await getProfile({ signal });
    }
    check().then(
      (profile) => {
        if (signal.aborted) {
          return;
        }
        setGate((current) =>
          profile === null
            ? { status: "accepted" }
            : {
                status: "required",
                profile,
                // The API only says «not accepted». An earlier version was accepted if the
                // cabinet was open or the profile is published: both need the terms.
                renewed: current.status === "accepted" || profile.status === "PUBLISHED",
              },
        );
      },
      (error: unknown) => {
        if (signal.aborted) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          // Stays as it is while the browser leaves the page.
          router.replace("/login");
          return;
        }
        // An open page stays open: it shows the error of its own request.
        setGate((current) => (current.status === "accepted" ? current : { status: "error", error }));
      },
    );
    return () => controller.abort();
  }, [attempt, router]);

  if (gate.status === "accepted") {
    return children;
  }
  if (gate.status === "required") {
    return (
      <TermsScreen
        initialProfile={gate.profile}
        renewed={gate.renewed}
        version={version}
        text={text}
        onAccepted={() => setGate({ status: "accepted" })}
      />
    );
  }
  return (
    <CabinetPage account={null}>
      {gate.status === "loading" ? (
        <LoadingPanel />
      ) : (
        <LoadErrorPanel
          error={gate.error}
          onRetry={() => {
            setGate({ status: "loading" });
            setAttempt((n) => n + 1);
          }}
        />
      )}
    </CabinetPage>
  );
}
