"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  category: string;
  href: string | null;
  readAt: string | null;
  createdAt: string;
}

export function NotificationBell() {
  const { user } = useSession();
  const client = useQueryClient();
  const enabled = user.userType !== "platform";
  const { data } = useQuery({
    queryKey: ["notifications"],
    enabled,
    refetchInterval: 60_000,
    queryFn: () => api.get<{ items: NotificationItem[]; unread: number }>("/notifications?limit=20"),
  });
  if (!enabled) return null;
  const unread = data?.unread ?? 0;
  const items = data?.items ?? [];

  const markRead = async (id: string) => {
    await api.post(`/notifications/${id}/read`);
    await client.invalidateQueries({ queryKey: ["notifications"] });
  };
  const markAll = async () => {
    await api.post("/notifications/read-all");
    await client.invalidateQueries({ queryKey: ["notifications"] });
  };

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative rounded-full"
          />
        }
      >
        <Bell aria-hidden className="size-4" />
        <span className="sr-only">{unread ? `Notifications (${unread} unread)` : "Notifications"}</span>
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-sm ring-2 ring-card"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-84 overflow-hidden rounded-xl p-0 shadow-xl">
        <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-2.5">
          <span className="text-sm font-semibold">
            Notifications{unread > 0 ? ` (${unread})` : ""}
          </span>
          {unread > 0 && (
            <Button variant="ghost" size="xs" onClick={() => void markAll()}>
              <CheckCheck /> Mark all read
            </Button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">You are all caught up.</p>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto">
            {items.map((n) => {
              const inner = (
                <>
                  <span className="flex items-start justify-between gap-2">
                    <span className={cn("text-sm", n.readAt ? "font-medium text-secondary-foreground" : "font-semibold text-foreground")}>
                      {n.title}
                    </span>
                    {!n.readAt && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />}
                  </span>
                  <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>
                  <span className="text-[11px] text-muted-foreground">{formatDateTime(n.createdAt)}</span>
                </>
              );
              return (
                <li key={n.id}>
                  {n.href ? (
                    <Link
                      href={n.href}
                      onClick={() => { if (!n.readAt) void markRead(n.id); }}
                      className={cn("flex flex-col gap-0.5 px-4 py-3 transition-colors hover:bg-muted/60", !n.readAt && "bg-accent/35")}
                    >
                      {inner}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => { if (!n.readAt) void markRead(n.id); }}
                      className={cn("flex w-full flex-col gap-0.5 px-4 py-3 text-left transition-colors hover:bg-muted/60", !n.readAt && "bg-accent/35")}
                    >
                      {inner}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className="border-t bg-muted/30 px-4 py-2 text-center">
          <Link href="/app/announcements" className="text-xs font-semibold text-primary hover:underline">
            See all announcements
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
