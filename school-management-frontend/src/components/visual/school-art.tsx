"use client";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import type { SceneOptions } from "./school-scene";

/** The 3D desk. Three.js is fetched only on wide screens and only once the page itself is ready, so it never delays the content. */
export function SchoolArt({ className, x, scale, full }: SceneOptions & { className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current || !window.matchMedia("(min-width: 1024px)").matches) return;
    let [gone, clean] = [false, undefined as (() => void) | undefined];
    const load = () => void import("./school-scene").then(({ mountSchoolScene }) => {
      if (gone || !host.current) return;
      clean = mountSchoolScene(host.current, { x, scale, full });
      host.current.style.opacity = "1";
    }).catch(() => undefined);
    const timer = setTimeout(load, 120);
    return () => { gone = true; clearTimeout(timer); clean?.(); };
  }, [x, scale, full]);
  return <div ref={host} aria-hidden className={cn("pointer-events-none overflow-hidden opacity-0 transition-opacity duration-700", className)} />;
}
