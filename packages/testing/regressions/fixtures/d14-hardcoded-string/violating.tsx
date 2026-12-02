/**
 * D-14 hardcoded-string trap fixture — VIOLATING case.
 *
 * Both user-facing strings below are literals outside the i18n layer:
 * - the visible JSX text "Entrar";
 * - the accessible name in `aria-label`.
 *
 * The ESLint rule lands in PR 05-7. This file is input to that rule's test,
 * not a component the app imports. See expected.json for the verdicts.
 */
export function SignInButton() {
  return (
    <button type="button" aria-label="Entrar">
      Entrar
    </button>
  );
}
