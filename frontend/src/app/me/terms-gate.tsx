"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import {
  ApiError,
  getMe,
  getProfile,
  HOME,
  onTermsRequired,
  type AccountKind,
  type MeResponse,
  type OwnProfileResponse,
} from "@/lib/api";

import { CabinetPage, LoadErrorPanel, LoadingPanel } from "./cabinet-page";
import { TermsScreen } from "./terms-screen";

type Gate =
  | { status: "loading" }
  | { status: "accepted"; me: MeResponse }
  // A recruiter has no profile.
  | { status: "required"; me: MeResponse; profile: OwnProfileResponse | null; renewed: boolean }
  | { status: "error"; error: unknown };

const MeContext = createContext<MeResponse | null>(null);

/** The account the gate has read, for the pages under it. */
export function useMe(): MeResponse | null {
  return useContext(MeContext);
}

/**
 * The terms of use over every page of one kind of account: /me/* or /recruiter
 * (DESIGN.md, ADR-0030). The other kind is sent to its own screen (ADR-0036), and no
 * request of this one is sent for it. The page itself is not mounted until the current
 * version is accepted, so it sends no request and shows no button. A 403 TERMS_NOT_ACCEPTED of any later request asks /auth/me again: a new
 * version came out while the cabinet was open.
 */
export function TermsGate({
  kind,
  version,
  text,
  children,
}: {
  kind: AccountKind;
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
      const me = await getMe({ signal });
      const hasProfile = kind === "DEVELOPER" && me.kind === kind;
      return {
        me,
        profile: hasProfile && !me.terms_accepted ? await getProfile({ signal }) : null,
      };
    }
    check().then(
      ({ me, profile }) => {
        if (signal.aborted) {
          return;
        }
        if (me.kind !== kind) {
          // Stays as it is while the browser leaves the page.
          router.replace(HOME[me.kind]);
          return;
        }
        setGate((current) =>
          me.terms_accepted
            ? { status: "accepted", me }
            : {
                status: "required",
                me,
                profile,
                // The API only says «not accepted». An earlier version was accepted if the
                // cabinet was open or the profile is published: both need the terms.
                renewed: current.status === "accepted" || profile?.status === "PUBLISHED",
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
  }, [attempt, kind, router]);

  if (gate.status === "accepted") {
    return <MeContext value={gate.me}>{children}</MeContext>;
  }
  if (gate.status === "required") {
    return (
      <TermsScreen
        me={gate.me}
        initialProfile={gate.profile}
        renewed={gate.renewed}
        version={version}
        text={text}
        onAccepted={() => setGate({ status: "accepted", me: gate.me })}
      />
    );
  }
  return (
    <CabinetPage account={null} wide={kind === "RECRUITER"}>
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
