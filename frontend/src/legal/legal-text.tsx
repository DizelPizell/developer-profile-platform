/** Markdown the renderer does not know: it would show up as raw characters. */
const UNSUPPORTED = /^(#{3,}|[*+>|]|\d+\. |```)|\*\*|`|\]\(/m;

/**
 * A text of src/legal as React text, never HTML. It knows «## » headings, «- » lists
 * and paragraphs, which is all the texts use; anything else throws, so it fails the
 * tests and the build. The «# » title is left out: every place has a heading of its own.
 */
export function LegalText({ source, heading: Heading }: { source: string; heading: "h2" | "h3" }) {
  if (UNSUPPORTED.test(source)) {
    throw new Error("Unsupported Markdown in a legal text");
  }
  const blocks = source
    .replaceAll("\r\n", "\n")
    .trim()
    .split(/\n{2,}/)
    .filter((block) => !block.startsWith("# "));

  return (
    <div className="flex max-w-[70ch] flex-col gap-3 text-base leading-relaxed break-words">
      {blocks.map((block, index) => {
        if (block.startsWith("## ")) {
          return (
            <Heading key={index} className="mt-3 text-lg font-medium first:mt-0">
              {block.slice(3)}
            </Heading>
          );
        }
        if (block.startsWith("- ")) {
          return (
            <ul key={index} className="flex list-disc flex-col gap-1 pl-6">
              {block.split("\n").map((line) => (
                <li key={line}>{line.slice(2)}</li>
              ))}
            </ul>
          );
        }
        return <p key={index}>{block}</p>;
      })}
    </div>
  );
}
