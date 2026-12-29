"use client";
import gsap from "gsap";
import { useLayoutEffect, useRef, type ComponentProps } from "react";

/** Brings its direct children in one after another when it appears. Used on dashboards, where cards arrive with their data. */
export function Reveal(props: ComponentProps<"div">) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const items = ref.current?.children;
    if (!items?.length || !window.matchMedia || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => { gsap.from(items, { y: 22, autoAlpha: 0, duration: 0.6, stagger: 0.07, ease: "power3.out", clearProps: "all" }); });
    return () => ctx.revert();
  }, []);
  return <div ref={ref} {...props} />;
}
