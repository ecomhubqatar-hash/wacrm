'use client';

import { CreditCard, ExternalLink } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useMetaCard } from '@/hooks/use-meta-card';

/**
 * Shown right after a number is connected: Meta only counts the set-up as
 * finished once the business has added its own card on Meta's billing page.
 */
export function MetaCardDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('MetaCard');
  const { status, href, onOpen } = useMetaCard();
  const added = status?.state === 'added';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{added ? t('doneTitle') : t('title')}</DialogTitle>
          <DialogDescription>{added ? t('doneDescription') : t('description')}</DialogDescription>
        </DialogHeader>
        {!added && (
          <div className="space-y-3 text-sm">
            <ol className="list-decimal space-y-1.5 pl-5 text-foreground">
              <li>{t('step1')}</li>
              <li>{t('step2')}</li>
              <li>{t('step3')}</li>
            </ol>
            <p className="text-muted-foreground">{t('later')}</p>
          </div>
        )}
        <DialogFooter>
          {added ? (
            <Button onClick={() => onOpenChange(false)}>{t('close')}</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {t('notNow')}
              </Button>
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                onClick={onOpen}
                className={buttonVariants()}
              >
                <CreditCard className="size-4" aria-hidden />
                {t('add')}
                <ExternalLink className="size-3.5" aria-hidden />
              </a>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
