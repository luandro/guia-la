// Shared determinism steps for the visual gate (stories and app pages).
// Extracted so both specs capture under identical conditions: scrollbars
// hidden without changing layout, fonts and decoded images settled, and the
// mouse parked away from any hover state.

export const HIDE_SCROLLBARS = `
  html, body, * {
    scrollbar-width: none !important;
    -ms-overflow-style: none !important;
  }
  html::-webkit-scrollbar, body::-webkit-scrollbar, *::-webkit-scrollbar {
    display: none !important;
    width: 0 !important;
    height: 0 !important;
  }
`;

/**
 * Wait for fonts and images, hide scrollbars, park the mouse. Call after the
 * page has rendered its content and immediately before `toHaveScreenshot`.
 */
export async function settleRendering(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images).map((image) =>
        image.decode().catch(() => {}),
      ),
    );
  });
  await page.addStyleTag({ content: HIDE_SCROLLBARS });
  await page.mouse.move(0, 0);
}

// The exported app shell is viewport-sized: Expo's <ScrollViewStyleReset />
// pins html/body/#root to 100% height with body overflow hidden, and a page
// with content longer than the viewport scrolls inside a react-native-web
// ScrollView (flex: 1, overflow: auto). A plain `fullPage` capture would only
// see the first viewport, so a regression below the fold would produce an
// identical PNG. The fix must not touch the app's CSS: overriding heights or
// overflow would heal exactly the regressions this gate exists to catch (a
// broken height, a clipped box, a horizontal overflow). Instead the
// *viewport* is made taller until the page's own layout fits.

const MAX_GROW_ITERATIONS = 5;
const MAX_VIEWPORT_HEIGHT = 20_000;

/**
 * Measure the page's vertical scroll containers. A scroller is an element
 * whose computed overflow-y is auto or scroll, that is rendered, and whose
 * content is taller than its box. Horizontal scrollers are not matched by
 * their overflow-x, so a carousel is never expanded.
 */
export async function measureVerticalScrollers(page) {
  return page.evaluate(() => {
    const scrollers = Array.from(document.body.querySelectorAll("*"))
      .filter((element) => {
        const style = getComputedStyle(element);
        if (style.overflowY !== "auto" && style.overflowY !== "scroll") {
          return false;
        }
        if (style.display === "none" || style.visibility === "hidden") {
          return false;
        }
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      })
      .map((element) => ({
        label:
          element.getAttribute("data-testid") ??
          `${element.tagName.toLowerCase()}${
            element.id ? `#${element.id}` : ""
          }`,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
        bottom: element.getBoundingClientRect().bottom,
      }))
      .filter((s) => s.scrollHeight > s.clientHeight + 1);
    return {
      viewportHeight: window.innerHeight,
      documentHeight: document.documentElement.scrollHeight,
      documentClientHeight: document.documentElement.clientHeight,
      documentWidth: document.documentElement.scrollWidth,
      documentClientWidth: document.documentElement.clientWidth,
      scrollers,
    };
  });
}

function describeScrollers(scrollers) {
  return scrollers
    .map(
      (s) => `${s.label} (${s.scrollHeight}px content in ${s.clientHeight}px)`,
    )
    .join(", ");
}

function assertNoHorizontalOverflow(state) {
  if (state.documentWidth > state.documentClientWidth + 1) {
    throw new Error(
      `visual: page overflows horizontally ` +
        `(${state.documentWidth}px > ${state.documentClientWidth}px)`,
    );
  }
}

/**
 * Fail unless no vertical scroll container still hides content. Call after
 * `growViewportToContent` and before the screenshot.
 */
export async function assertNoVerticalScrollOverflow(page) {
  const state = await measureVerticalScrollers(page);
  assertNoHorizontalOverflow(state);
  if (state.scrollers.length > 0) {
    throw new Error(
      `visual: vertical scroller(s) still clip content: ` +
        describeScrollers(state.scrollers),
    );
  }
  return state;
}

/**
 * Make a `fullPage` screenshot include content that scrolls inside the app
 * shell, without changing any app CSS.
 *
 * Nothing overflows: the DOM is captured untouched at the configured
 * viewport (the root locale picker has no scroller). A vertical scroller
 * overflows: it must already reach the bottom of the viewport, otherwise it
 * is an artificially clipped box (a regression) and this throws instead of
 * healing it. The viewport is then grown by the overflow, the layout
 * re-measured, and the loop repeats a bounded number of times; it throws if a
 * scroller still overflows or the page overflows horizontally.
 * Returns the iteration count and the final viewport.
 */
export async function growViewportToContent(page) {
  const viewport = page.viewportSize();
  if (!viewport) {
    throw new Error("visual: page has no fixed viewport to grow");
  }
  let height = viewport.height;
  for (let iteration = 0; iteration <= MAX_GROW_ITERATIONS; iteration += 1) {
    const state = await measureVerticalScrollers(page);
    assertNoHorizontalOverflow(state);
    if (state.scrollers.length === 0) {
      return {
        iterations: iteration,
        viewport: { width: viewport.width, height },
      };
    }
    const clipped = state.scrollers.filter(
      (s) => s.bottom < state.viewportHeight - 1,
    );
    if (clipped.length > 0) {
      throw new Error(
        `visual: scroller(s) end above the viewport bottom (` +
          `${state.viewportHeight}px), so their box is clipped by the app's ` +
          `own layout, not by the viewport: ${describeScrollers(clipped)}`,
      );
    }
    if (iteration === MAX_GROW_ITERATIONS) {
      break;
    }
    const extra = Math.max(
      ...state.scrollers.map((s) => s.scrollHeight - s.clientHeight),
    );
    height = Math.min(state.viewportHeight + extra, MAX_VIEWPORT_HEIGHT);
    await page.setViewportSize({ width: viewport.width, height });
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
  }
  const last = await measureVerticalScrollers(page);
  throw new Error(
    `visual: scrollers still overflow after ${MAX_GROW_ITERATIONS} viewport ` +
      `growths: ${describeScrollers(last.scrollers)}`,
  );
}
