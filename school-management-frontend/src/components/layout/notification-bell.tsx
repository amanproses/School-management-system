"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";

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
      <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label={unread ? `Notifications (${unread} unread)` : "Notifications"} className="relative" />}>
        <Bell />
        {unread > 0 && (
          <span className="absolute top-1.5 right-1.5 flex size-2 rounded-full bg-destructive" aria-hidden />
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-semibold">Notifications{unread > 0 ? ` (${unread})` : ""}</span>
          {unread > 0 && (
            <Button variant="ghost" size="xs" onClick={() => void markAll()}>
              <CheckCheck /> Mark all read
            </Button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">You are all caught up.</p>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto">
            {items.map((n) => {
              const inner = (
                <>
                  <span className="flex items-start justify-between gap-2">
                    <span className={n.readAt ? "text-sm font-medium text-secondary-foreground" : "text-sm font-semibold text-foreground"}>{n.title}</span>
                    {!n.readAt && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />}
                  </span>
                  <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>
                  <span className="text-[11px] text-muted-foreground">{formatDateTime(n.createdAt)}</span>
                </>
              );
              return (
                <li key={n.id}>
                  {n.href ? (
                    <Link href={n.href} onClick={() => { if (!n.readAt) void markRead(n.id); }} className="flex flex-col gap-0.5 px-3 py-2.5 hover:bg-muted/60">
                      {inner}
                    </Link>
                  ) : (
                    <button type="button" onClick={() => { if (!n.readAt) void markRead(n.id); }} className="flex w-full flex-col gap-0.5 px-3 py-2.5 text-left hover:bg-muted/60">
                      {inner}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className="border-t px-3 py-1.5 text-center">
          <Link href="/app/announcements" className="text-xs font-medium text-primary hover:underline">See all announcements</Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
