"use client";

import { Eyebrow } from "@/components/ui/Container";
import { LinkButton } from "@/components/ui/Button";
import { useLocale } from "@/components/i18n/LocaleProvider";

/** Shown after submitting the wizard. Deliberately the same for a new and an
 * already registered address, so the page never reveals which it was. */
export function StepCheckInbox() {
  const { t } = useLocale();
  const s = t.onboarding.checkInbox;

  return (
    <div role="status">
      <Eyebrow>{s.eyebrow}</Eyebrow>
      <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
        {s.title}
      </h1>
      <p className="mt-3 text-lg text-ink">{s.body}</p>
      <p className="mt-3 text-sm text-ink-soft">{s.hint}</p>
      <div className="mt-10 border-t border-line pt-8">
        <LinkButton href="/" variant="secondary">
          {s.home}
        </LinkButton>
      </div>
    </div>
  );
}
