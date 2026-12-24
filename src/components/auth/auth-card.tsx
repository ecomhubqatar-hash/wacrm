'use client';

import { useState, type ComponentProps, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Eye, EyeOff } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

/** Shared classes so every signed-out page has the same big buttons. */
export const authButton = 'h-12 w-full rounded-xl text-base font-semibold';
export const authLink =
  'font-medium text-primary underline-offset-4 hover:underline';

/** The form, shaped like an incoming chat message (tail at the top left). */
export function AuthCard({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="auth-card page-enter bg-card text-card-foreground relative rounded-3xl rounded-tl-none px-6 py-8 sm:px-10 sm:py-10">
      <h1 className="font-(family-name:--font-auth) text-[2rem] leading-tight font-semibold tracking-tight text-balance">
        {title}
      </h1>
      <p
        aria-live="polite"
        className="text-muted-foreground mt-2 text-[15px] leading-relaxed"
      >
        {description}
      </p>
      <div className="mt-7">{children}</div>
    </section>
  );
}

export function AuthNotice({
  tone = 'error',
  children,
}: {
  tone?: 'error' | 'warning';
  children: ReactNode;
}) {
  return (
    <div
      role="alert"
      className={cn(
        'rounded-xl border px-4 py-3 text-sm leading-relaxed',
        tone === 'error'
          ? 'border-status-critical/25 bg-status-critical/10 text-status-critical'
          : 'border-status-warning/25 bg-status-warning/10 text-status-warning'
      )}
    >
      {children}
    </div>
  );
}

const field =
  'h-12 rounded-xl border-border bg-background px-4 text-base md:text-base focus-visible:border-primary focus-visible:ring-primary/20';

/** Label + input. Password fields get a show / hide button. */
export function AuthField({
  label,
  id,
  type,
  className,
  ...props
}: ComponentProps<'input'> & { label: string; id: string }) {
  const t = useTranslations('AuthShell');
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';
  const Icon = shown ? EyeOff : Eye;

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={isPassword && shown ? 'text' : type}
          className={cn(field, isPassword && 'pr-12', className)}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            aria-label={shown ? t('hidePassword') : t('showPassword')}
            onClick={() => setShown((s) => !s)}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-primary/30 absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl outline-none focus-visible:ring-3"
          >
            <Icon className="size-5" />
          </button>
        )}
      </div>
    </div>
  );
}

const CODE_LENGTH = 6;

/**
 * Six boxes for a login code. It is one real input laid over the boxes, so
 * pasting and the phone's "fill code from messages" keep working.
 */
export function AuthCodeField({
  label,
  id,
  value,
  onValueChange,
  ...props
}: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & {
  label: string;
  id: string;
  value: string;
  onValueChange: (digits: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="group relative">
        <input
          id={id}
          value={value}
          inputMode="numeric"
          autoComplete="one-time-code"
          onChange={(e) =>
            onValueChange(
              e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH)
            )
          }
          className="absolute inset-0 z-10 w-full cursor-text bg-transparent text-base text-transparent caret-transparent outline-none selection:bg-transparent"
          {...props}
        />
        <div aria-hidden="true" className="grid grid-cols-6 gap-2">
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <span
              key={i}
              className={cn(
                'border-border bg-background flex h-14 items-center justify-center rounded-xl border text-2xl font-semibold tabular-nums',
                i === Math.min(value.length, CODE_LENGTH - 1) &&
                  'group-focus-within:border-primary group-focus-within:ring-primary/20 group-focus-within:ring-3'
              )}
            >
              {value[i]}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
