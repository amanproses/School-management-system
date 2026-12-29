"use client";
import gsap from "gsap";
import { useLayoutEffect, useRef } from "react";

const prefersStill = () => typeof window === "undefined" || !window.matchMedia || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Counts up to a figure that is already formatted, such as "₹2.2L", "1,284" or "91%". Text without a number is shown as it is. */
export function CountUp({ value, className }: { value: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const found = /\d[\d,]*(?:\.\d+)?/.exec(value);
    if (!el || !found || prefersStill()) return;
    const target = Number(found[0].replaceAll(",", ""));
    if (!target) return;
    const decimals = found[0].split(".")[1]?.length ?? 0;
    const grouped = found[0].includes(",");
    const [before, after] = [value.slice(0, found.index), value.slice(found.index + found[0].length)];
    const at = { n: 0 };
    const show = (n: number) => { el.textContent = before + (grouped ? n.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : n.toFixed(decimals)) + after; };
    show(0);
    const tween = gsap.to(at, { n: target, duration: 1.1, ease: "power3.out", onUpdate: () => show(at.n), onComplete: () => { el.textContent = value; } });
    return () => { tween.kill(); el.textContent = value; };
  }, [value]);
  // The key gives React a fresh node, because the animation writes to this one directly.
  return <span key={value} ref={ref} className={className}>{value}</span>;
}
