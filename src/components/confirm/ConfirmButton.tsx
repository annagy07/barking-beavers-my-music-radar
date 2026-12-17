"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/Button";
import { useLocale } from "@/components/i18n/LocaleProvider";

/** Submit button for the /confirm form; disabled while the form is sending. */
export function ConfirmButton() {
  const { t } = useLocale();
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" className="w-full" disabled={pending}>
      {pending ? t.confirmEmail.confirming : t.confirmEmail.button}
    </Button>
  );
}
