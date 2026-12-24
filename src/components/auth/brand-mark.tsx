import { MessageCircle } from 'lucide-react';

/**
 * The logo on the signed-out pages. To rebrand, change this file and
 * `AuthShell.brand` in messages/*.json.
 */
export function BrandMark() {
  return (
    <span
      aria-hidden="true"
      className="bg-primary text-primary-foreground flex size-9 items-center justify-center rounded-xl rounded-tl-none"
    >
      <MessageCircle className="size-5" />
    </span>
  );
}
