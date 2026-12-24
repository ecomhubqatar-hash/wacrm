'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Holds the CSS animations inside it on their first frame until the box is
 * scrolled into view (see [data-play] in landing.module.css).
 */
export function PlayInView({
  className,
  label,
  children,
}: {
  className?: string;
  /** What the picture shows, for people who can't see it. */
  label: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    if (!box.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setSeen(true);
        observer.disconnect();
      },
      { threshold: 0.45 }
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={box}
      role="img"
      aria-label={label}
      data-play={seen ? 'on' : 'wait'}
      className={className}
    >
      {children}
    </div>
  );
}
