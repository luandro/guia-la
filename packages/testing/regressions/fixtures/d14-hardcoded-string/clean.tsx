/**
 * D-14 hardcoded-string trap fixture — CLEAN case.
 *
 * Every user-facing string goes through `t`, so the PR 05-7 lint rule must
 * report zero errors here. The translator is injected to keep the fixture
 * dependency-free; the important part is that no literal reaches the JSX.
 */
export interface SignInButtonProps {
  t: (key: string) => string;
}

export function SignInButton({ t }: SignInButtonProps) {
  return (
    <button type="button" aria-label={t("common.signIn")}>
      {t("common.signIn")}
    </button>
  );
}
