"use client";
import { Search, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useSession } from "@/lib/session";
import { platformNavigation, schoolNavigation, visibleNavigation } from "./navigation";

export function CommandSearch() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { user, can } = useSession();
  const groups = visibleNavigation(user.userType === "platform" ? platformNavigation : schoolNavigation, can);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hidden h-8.5 w-52 items-center gap-2 rounded-lg border border-border bg-muted/60 px-3 text-xs text-muted-foreground transition-all hover:border-primary/40 hover:bg-card hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:flex lg:w-64"
      >
        <Search aria-hidden className="size-3.5 shrink-0" />
        <span className="flex-1 truncate text-left">Go to a page</span>
        <kbd aria-hidden className="inline-flex h-5 items-center gap-0.5 rounded-md border border-border bg-card px-1.5 font-mono text-[10px] font-medium text-muted-foreground">
          Ctrl K
        </kbd>
      </button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Quick navigation" description="Search pages and modules you can access">
        <CommandInput placeholder="Type a page name, such as fees or homework" />
        <CommandList>
          <CommandEmpty>No page with that name.</CommandEmpty>
          {groups.map((group, idx) => (
            <CommandGroup key={group.label ?? idx} data-area={group.area} heading={group.label ?? "Overview"}>
              {group.items.map((item) => (
                <CommandItem key={item.href} value={`${item.label} ${group.label ?? ""}`} onSelect={() => go(item.href)}>
                  <span aria-hidden className="flex size-7 items-center justify-center rounded-md bg-area/12"><item.icon className="size-4 text-area" /></span>
                  <span>{item.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
          <CommandGroup heading="Account">
            <CommandItem value="Account and security profile password" onSelect={() => go("/app/account")}>
              <UserRound aria-hidden className="size-4 text-primary" />
              <span>Account and security</span>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
