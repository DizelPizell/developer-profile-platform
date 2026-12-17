import type { ComponentProps, ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { SectionHeading } from "@/components/section-heading";
import { Button } from "@/components/ui/button";
import type { PublicReadme } from "@/lib/api";

const PANEL = "bg-panel px-6 py-6 shadow-panel sm:px-8 sm:py-8";
const LINK_REL = "nofollow ugc noopener noreferrer";

// The README of the linked repository per project-readme.png (DESIGN.md, «README»,
// ADR-0034). Text written by whoever wrote the repository: React elements only, the
// author's HTML dropped, and no image is ever loaded, so the visitor's browser asks
// no other host for anything.
export function ReadmeSection({ readme }: { readme: PublicReadme }) {
  return (
    <section aria-labelledby="readme-title" className="flex flex-col gap-6">
      <SectionHeading id="readme-title" marker="muted">
        README
      </SectionHeading>
      <div className={`flex flex-col gap-5 ${PANEL}`}>
        {readme.markdown === null ? (
          <>
            <p className="text-sm tracking-wide text-text-muted uppercase">
              Источник: GitHub · текст из репозитория
            </p>
            <p>README слишком большой, чтобы показать его здесь.</p>
            <Button asChild variant="secondary" className="self-start">
              <a href={readme.html_url} target="_blank" rel={LINK_REL}>
                Открыть README на GitHub ↗
              </a>
            </Button>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm tracking-wide text-text-muted uppercase">
                Источник: GitHub · текст из репозитория
              </p>
              <a
                href={readme.html_url}
                target="_blank"
                rel={LINK_REL}
                className="text-sm text-text-muted underline underline-offset-4"
              >
                Открыть README на GitHub ↗
              </a>
            </div>
            <ReadmeMarkdown markdown={readme.markdown} base={readme.html_url} />
          </>
        )}
      </div>
    </section>
  );
}

/**
 * A link target of the README: an absolute http or https URL, relative ones resolved
 * against the README's page on GitHub. Anchors and every other scheme (javascript:,
 * data:, mailto:) give null, and the link is shown as text.
 */
export function readmeUrl(url: string, base: string): string | null {
  if (url.startsWith("#")) {
    return null;
  }
  try {
    const resolved = new URL(url, base);
    return resolved.protocol === "http:" || resolved.protocol === "https:" ? resolved.href : null;
  } catch {
    return null;
  }
}

// The few hast shapes the plugin below touches, so no types come from a package
// this app does not depend on directly.
type HastNode = { type: string; tagName?: string; properties?: Record<string, unknown>; children?: HastNode[] };

function imageLabel(alt: unknown): string {
  return typeof alt === "string" && alt.trim() ? `Изображение: ${alt}` : "Изображение";
}

/**
 * Replaces every image before React sees it: inside a link with its label as text
 * (a badge keeps the link's own target, and links never nest), elsewhere with a link
 * to the image. Its src then passes readmeUrl like any href.
 */
function rehypeImagesAsLinks() {
  const walk = (node: HastNode, inLink: boolean) => {
    if (!node.children) {
      return;
    }
    node.children = node.children.map((child) => {
      if (child.type === "element" && child.tagName === "img") {
        const label = imageLabel(child.properties?.alt);
        if (inLink) {
          return { type: "text", value: label } as HastNode;
        }
        return {
          type: "element",
          tagName: "a",
          properties: { href: child.properties?.src, dataImage: true },
          children: [{ type: "text", value: label } as HastNode],
        };
      }
      walk(child, inLink || (child.type === "element" && child.tagName === "a"));
      return child;
    });
  };
  return (tree: HastNode) => walk(tree, false);
}

function ReadmeLink({ href, children, ...rest }: ComponentProps<"a"> & { node?: unknown }) {
  const isImage = "data-image" in rest;
  if (!href) {
    return <span>{children}</span>;
  }
  return (
    <a
      href={href}
      target="_blank"
      rel={LINK_REL}
      className={isImage ? "text-text-muted underline underline-offset-4" : "underline underline-offset-4"}
    >
      {children}
      {isImage && " ↗"}
    </a>
  );
}

const COMPONENTS: Components = {
  // Under the section's h2: # → h3, ## → h4, the rest → h5.
  h1: ({ children }) => <h3 className="mt-2 text-2xl font-medium">{children}</h3>,
  h2: ({ children }) => <h4 className="mt-2 text-xl font-medium">{children}</h4>,
  h3: Heading5,
  h4: Heading5,
  h5: Heading5,
  h6: Heading5,
  a: ReadmeLink,
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table className="border-collapse text-[15px]">{children}</table>
    </div>
  ),
};

function Heading5({ children }: { children?: ReactNode }) {
  return <h5 className="text-lg font-medium">{children}</h5>;
}

function ReadmeMarkdown({ markdown, base }: { markdown: string; base: string }) {
  return (
    <article
      className={[
        "flex max-w-[80ch] flex-col gap-3.5 leading-relaxed wrap-anywhere",
        "[&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&_li]:mt-1",
        "[&_li.task-list-item]:list-none [&_ul.contains-task-list]:pl-0",
        "[&_blockquote]:border-l-4 [&_blockquote]:border-frame [&_blockquote]:pl-3.5 [&_blockquote]:text-text-muted",
        "[&_code]:border-2 [&_code]:border-outline [&_code]:bg-bg [&_code]:px-1 [&_code]:font-mono [&_code]:text-sm",
        "[&_pre]:overflow-x-auto [&_pre]:border-2 [&_pre]:border-outline [&_pre]:bg-bg [&_pre]:px-3.5 [&_pre]:py-3",
        "[&_pre_code]:border-0 [&_pre_code]:p-0",
        "[&_hr]:h-1 [&_hr]:border-0 [&_hr]:bg-outline",
        "[&_td]:border-2 [&_td]:border-outline [&_td]:px-3 [&_td]:py-1.5 [&_td]:whitespace-nowrap",
        "[&_th]:border-2 [&_th]:border-outline [&_th]:bg-bg [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-medium [&_th]:whitespace-nowrap",
      ].join(" ")}
    >
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeImagesAsLinks]}
        skipHtml
        urlTransform={(url) => readmeUrl(url, base)}
        components={COMPONENTS}
      >
        {markdown}
      </Markdown>
    </article>
  );
}
