import { fileUrl } from "@/lib/api";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

const tints = ["people", "classroom", "exams", "academics", "fees", "campus"] as const;
/** The same text always gets the same colour. */
export function tintOf(text: string) {
  let n = 0;
  for (const c of text) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return tints[n % tints.length]!;
}
const sizes = { sm: "size-7 text-[10px]", md: "size-9 text-xs", lg: "size-16 text-xl" };
/** Photo or initials. Decorative, because the name always stands beside it. */
export function PersonMark({ name, photoId, size = "md", className }: { name: string; photoId?: string | null; size?: keyof typeof sizes; className?: string }) {
  return (
    <span aria-hidden data-area={tintOf(name)} className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-area/12 font-semibold text-[color-mix(in_srgb,var(--area)_82%,var(--foreground))]", sizes[size], className)}>
      {/* Private file behind the session cookie, so the image optimizer cannot fetch it. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photoId ? <img src={fileUrl(photoId)} alt="" className="size-full object-cover" /> : initials(name)}
    </span>
  );
}
/** Two or three characters that tell similar names apart: "Class 10" is C10 and "2026-27" is 27. */
function shortOf(name: string) {
  const words = name.split(/[\s–/&-]+/).filter(Boolean);
  if (/^\d/.test(name)) return words.at(-1)!.slice(-2);
  const number = /^\d+$/.test(words.at(-1) ?? "") ? words.at(-1)!.slice(-2) : "";
  return number ? words[0]![0]!.toUpperCase() + number : words.length > 1 ? initials(name) : name.slice(0, 2);
}
/** The same for a thing, such as a class, subject or book category. */
export const ThingMark = ({ name, className }: { name: string; className?: string }) => <span aria-hidden data-area={tintOf(name)} className={cn("inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-area/12 text-[10px] font-semibold text-[color-mix(in_srgb,var(--area)_82%,var(--foreground))]", className)}>{shortOf(name)}</span>;
