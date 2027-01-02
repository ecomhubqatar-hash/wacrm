'use client';

import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

import { startDotScene, type DotScene } from '@/components/auth/dot-scene';

/** Beside the text on wide screens, under it on phones. */
function place(width: number, height: number) {
  if (width < 900) {
    return {
      x: 0.5,
      y: 0.5,
      unit: Math.min(width / 2.7, height / 2.7),
      floor: 0,
    };
  }
  return {
    x: 0.735,
    y: 0.5,
    unit: Math.min(width / 5, height / 2.75),
    floor: 0,
  };
}

/** The moving dot picture from the login page, filling the top of the page. */
export function HeroDots({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<DotScene | null>(null);
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    scene.current = startDotScene(element, () => {}, place);
    // People who ask for less motion get a still picture, and can press play.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the button mirrors what the picture is doing
    if (scene.current && !still) setPlaying(true);
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry.isIntersecting)
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setPlaying(playing && visible);
  }, [playing, visible]);

  const Icon = playing ? Pause : Play;
  return (
    <div className={className}>
      <canvas
        ref={canvas}
        aria-hidden="true"
        className="absolute inset-0 size-full"
      />
      <button
        type="button"
        aria-label={playing ? 'Pause animation' : 'Play animation'}
        onClick={() => setPlaying(!playing)}
        className="absolute bottom-3 left-3 flex size-11 items-center justify-center rounded-full text-white/60 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-3 focus-visible:ring-white/50 lg:right-24 lg:bottom-5 lg:left-auto"
      >
        <Icon className="size-4" />
      </button>
    </div>
  );
}
