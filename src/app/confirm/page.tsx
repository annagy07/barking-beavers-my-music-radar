import type { Metadata } from "next";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { Container, Eyebrow } from "@/components/ui/Container";
import { LinkButton } from "@/components/ui/Button";
import { LocaleToggle } from "@/components/i18n/LocaleToggle";
import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import { isLoginTokenUsable } from "@/lib/auth/loginToken";
import { getLocale } from "@/lib/i18n/locale";
import { getDictionary } from "@/lib/i18n";
import { confirmEmail } from "./actions";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * Where the link in the sign-up confirmation mail leads (double opt-in).
 *
 * Opening this page changes nothing: mail scanners and link previews open
 * links on their own, and that must not count as the person's consent. The
 * token is only checked (read-only) to decide what to show; it is used up
 * when the person presses the button (see ./actions.ts).
 */
export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const tokenValue = typeof token === "string" ? token : "";
  const usable = tokenValue ? await isLoginTokenUsable(tokenValue, "confirm_signup") : false;

  const locale = await getLocale();
  const t = getDictionary(locale);
  const s = t.confirmEmail;

  return (
    <>
      <main className="flex-1">
        <Container className="max-w-md py-16 sm:py-20">
          <div className="flex justify-end">
            <LocaleToggle locale={locale} />
          </div>
          <Eyebrow className="mt-6">{s.eyebrow}</Eyebrow>

          {usable ? (
            <>
              <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight">
                {s.title}
              </h1>
              <p className="mt-3 text-sm text-ink-soft">{s.body}</p>
              <form action={confirmEmail} className="mt-8">
                <input type="hidden" name="token" value={tokenValue} />
                <ConfirmButton />
              </form>
            </>
          ) : (
            <>
              <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight">
                {s.invalidTitle}
              </h1>
              <p className="mt-3 text-sm text-ink-soft">{s.invalidBody}</p>
              <div className="mt-8">
                <LinkButton href="/login" size="lg">
                  {s.requestNew}
                </LinkButton>
              </div>
            </>
          )}
        </Container>
      </main>
      <SiteFooter />
    </>
  );
}
