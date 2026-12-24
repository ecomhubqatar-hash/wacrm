'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Pause, Play } from 'lucide-react';

import { startDotScene, type DotScene } from '@/components/auth/dot-scene';

/** The moving dot picture and the line of text that changes with it. */
export function AuthShowcase() {
  const t = useTranslations('AuthShell');
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<DotScene | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!canvas.current) return;
    const started = startDotScene(canvas.current, setIndex);
    scene.current = started;
    // People who ask their device for less motion get a still picture, and
    // can still press play.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (started && !still) {
      started.setPlaying(true);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the button mirrors what the picture is doing
      setPlaying(true);
    }
    return () => {
      started?.destroy();
      scene.current = null;
    };
  }, []);

  const lines = [t('scene1'), t('scene2'), t('scene3')];
  const Icon = playing ? Pause : Play;

  return (
    <aside className="auth-showcase relative h-[34dvh] max-h-80 min-h-52 shrink-0 overflow-hidden rounded-3xl text-white lg:h-auto lg:max-h-none lg:flex-[1.15]">
      <canvas
        ref={canvas}
        aria-hidden="true"
        className="absolute inset-0 size-full"
      />
      <p
        key={index}
        className="auth-line pointer-events-none absolute bottom-10 left-10 hidden max-w-[13ch] font-(family-name:--font-auth) text-5xl leading-[1.05] font-semibold tracking-tight text-balance lg:block xl:bottom-14 xl:left-14 xl:text-6xl"
      >
        {lines[index]}
      </p>
      <button
        type="button"
        aria-label={playing ? t('pause') : t('play')}
        onClick={() => {
          scene.current?.setPlaying(!playing);
          setPlaying(!playing);
        }}
        className="absolute right-3 bottom-3 flex size-10 items-center justify-center rounded-full text-white/60 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-3 focus-visible:ring-white/50 lg:right-6 lg:bottom-6"
      >
        <Icon className="size-4" />
      </button>
    </aside>
  );
}
