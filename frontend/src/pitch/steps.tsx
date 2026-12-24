import React, { createContext, useContext } from "react";

/** Current build step of the slide being rendered. 99 = fully built (thumbnails, exits). */
export const StepContext = createContext(0);
export const useStep = () => useContext(StepContext);

/** True only for the slide on screen (not thumbnails or the outgoing slide) — gates extra GPU work. */
export const LiveContext = createContext(false);
export const useLive = () => useContext(LiveContext);

/** Stays hidden until the slide reaches build step `at`, then eases in. */
export function B({
  at,
  className = "",
  children,
  as: Tag = "div",
  style,
}: {
  at: number;
  className?: string;
  children: React.ReactNode;
  as?: React.ElementType;
  style?: React.CSSProperties;
}) {
  const step = useStep();
  const on = step >= at;
  return (
    <Tag className={`ps-build ${className}`} data-on={on ? "true" : "false"} aria-hidden={on ? undefined : true} style={style}>
      {children}
    </Tag>
  );
}

/** Entry stagger: fades/rises in when its slide appears. `d` is the delay slot (≈90 ms each). */
export function R({ d = 0, className = "", children, as: Tag = "div", style }: { d?: number; className?: string; children: React.ReactNode; as?: React.ElementType; style?: React.CSSProperties }) {
  return (
    <Tag className={`ps-rise ${className}`} style={{ "--d": d, ...style } as React.CSSProperties}>
      {children}
    </Tag>
  );
}
