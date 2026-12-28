"use client";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { FormSkeleton } from "@/components/feedback/loaders";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";

export interface Child { id: string; fullName: string }
export const useChildren = () => useQuery({ queryKey: ["grid", "/students", "own"], queryFn: async () => (await api.page<Child>("/students?pageSize=100")).rows });
/** For parents and students: the same content for each child, with tabs when there is more than one. */
export function ChildTabs({ children }: { children: (child: Child) => ReactNode }) {
  const { data, error, refetch } = useChildren();
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <FormSkeleton rows={4} />;
  if (!data.length) return <EmptyState title="No student is linked to your account" description="Ask the school office to link your child." />;
  if (data.length === 1) return children(data[0]!);
  return <Tabs defaultValue={data[0]!.id}><TabsList className="max-w-full justify-start overflow-x-auto">{data.map((s) => <TabsTrigger key={s.id} value={s.id}>{s.fullName}</TabsTrigger>)}</TabsList>{data.map((s) => <TabsContent key={s.id} value={s.id}>{children(s)}</TabsContent>)}</Tabs>;
}
