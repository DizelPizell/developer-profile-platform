/**
 * Joins class names, skipping false, null and undefined. No conflict merging:
 * a component's own classes and the caller's are written not to collide.
 */
export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}
