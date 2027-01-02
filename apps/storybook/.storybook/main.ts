import type { StorybookConfig } from "@storybook/react-native-web-vite";

/**
 * Web Storybook for the guia.la design system (spike S9, PR 03-1).
 *
 * Framework is `react-native-web-vite` (not plain react-vite) so the same
 * CSF files that run on device via `.rnstorybook/` also run on web — the
 * "Both" mode under test. Stories live in packages/ui, colocated with the
 * components they review.
 */
const config: StorybookConfig = {
  // Globs resolve from the config dir (apps/storybook/.storybook): three
  // levels up reaches the repo root and packages/ui — learned by two empty
  // builds of this spike.
  stories: [
    "../../../packages/ui/src/**/*.stories.tsx",
    "../../../packages/widgets/*/src/*.stories.tsx",
  ],
  framework: "@storybook/react-native-web-vite",
  // The site's own font file, declared in preview-head.html as in the app's
  // +html.tsx. Without it every story is drawn in a font of the machine.
  staticDirs: [{ from: "../../app/public/fonts", to: "/fonts" }],
  // Accessibility (phase 03, task 8): the addon surfaces axe findings in
  // the panel. `pnpm a11y` runs its own axe pass over the built Storybook;
  // react-native-web renders real DOM for axe to inspect.
  addons: ["@storybook/addon-a11y"],
};

export default config;
