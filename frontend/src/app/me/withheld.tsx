/** «Не публикуется»: the consent of a published profile leaves this data out. */
export function WithheldBadge() {
  return (
    // The margin keeps a label with the mark as tall as the one beside it.
    <span className="-my-1 border-2 border-text-muted px-2 text-sm text-text-muted">
      Не публикуется
    </span>
  );
}
