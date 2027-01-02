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

const HIDE_SCROLLBARS_ID = "visual-hide-scrollbars";

/**
 * Hide scrollbars (one style tag, guarded by id, so it is safe to call again)
 * and wait for fonts and decoded images. Scrollbars are hidden before any
 * layout measuring, because a ~15px classic scrollbar changes text wrapping
 * and so every measured height.
 */
export async function prepareRendering(page) {
  await page.evaluate(
    ({ id, css }) => {
      if (document.getElementById(id)) return;
      const style = document.createElement("style");
      style.id = id;
      style.textContent = css;
      document.head.appendChild(style);
    },
    { id: HIDE_SCROLLBARS_ID, css: HIDE_SCROLLBARS },
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images).map((image) => {
        // A lazy photo far below the viewport is never fetched, so decode()
        // would wait forever. The capture shows the whole page: load them all.
        image.loading = "eager";
        return image.decode().catch(() => {});
      }),
    );
  });
}

/**
 * Prepare rendering and park the mouse. Call after the page has rendered its
 * content and immediately before `toHaveScreenshot`.
 */
export async function settleRendering(page) {
  await prepareRendering(page);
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

// The app's bottom bar (apps/app/src/components/bottom-bar.tsx) takes its own
// room under every page that has a language, so a page there ends where the
// bar starts.
const BOTTOM_BAR = '[data-testid="bottom-bar"]';

/**
 * The scrollers whose box the app's own layout cuts off: they end above the
 * bottom of the viewport or, when the bottom bar fills that place, above the
 * bar. A bar anywhere else makes no room.
 */
export function clippedScrollers({ viewportHeight, bottomBar, scrollers }) {
  const barFillsBottom =
    bottomBar !== null && bottomBar.bottom >= viewportHeight - 1;
  const end = barFillsBottom ? bottomBar.top : viewportHeight;
  return scrollers.filter((s) => s.bottom < end - 1);
}

/**
 * Measure the page's vertical scroll containers. A scroller is an element
 * whose computed overflow-y is auto or scroll, that is rendered, and whose
 * content is taller than its box. Horizontal scrollers are not matched by
 * their overflow-x, so a carousel is never expanded. The bottom bar's box
 * comes along, or null on a page without one.
 */
export async function measureVerticalScrollers(page) {
  return page.evaluate((bottomBarSelector) => {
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
    const bar = document
      .querySelector(bottomBarSelector)
      ?.getBoundingClientRect();
    return {
      viewportHeight: window.innerHeight,
      bottomBar:
        bar && bar.height > 0 ? { top: bar.top, bottom: bar.bottom } : null,
      documentHeight: document.documentElement.scrollHeight,
      documentClientHeight: document.documentElement.clientHeight,
      bodyHeight: document.body.scrollHeight,
      bodyClientHeight: document.body.clientHeight,
      documentWidth: document.documentElement.scrollWidth,
      documentClientWidth: document.documentElement.clientWidth,
      scrollers,
    };
  }, BOTTOM_BAR);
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
 * `growViewportToContent` and `settleRendering`, right before the screenshot.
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
 * At the configured viewport, first fail if the document or body has content
 * below the fold that no user could scroll to (the shell hides body
 * overflow). Nothing overflows: the DOM is captured untouched (the root
 * locale picker has no scroller). A vertical scroller overflows: it must
 * already reach the bottom of the viewport, or the bottom bar that fills it,
 * otherwise it is an artificially clipped box (a regression) and this throws
 * instead of healing it. The
 * viewport is then grown by the overflow, rendering is settled again, the
 * layout re-measured, and the loop repeats a bounded number of times; it
 * throws if a scroller still overflows, the viewport would exceed
 * MAX_VIEWPORT_HEIGHT, or the page overflows horizontally.
 * Returns the final viewport.
 */
export async function growViewportToContent(page) {
  const viewport = page.viewportSize();
  if (!viewport) {
    throw new Error("visual: page has no fixed viewport to grow");
  }
  await prepareRendering(page);
  let state = await measureVerticalScrollers(page);
  if (
    state.documentHeight > state.documentClientHeight + 1 ||
    state.bodyHeight > state.bodyClientHeight + 1
  ) {
    throw new Error(
      `visual: content below the fold is hidden from users: document ` +
        `${state.documentHeight}px in ${state.documentClientHeight}px, body ` +
        `${state.bodyHeight}px in ${state.bodyClientHeight}px`,
    );
  }
  for (let iteration = 0; ; iteration += 1) {
    assertNoHorizontalOverflow(state);
    if (state.scrollers.length === 0) {
      return { width: viewport.width, height: state.viewportHeight };
    }
    const clipped = clippedScrollers(state);
    if (clipped.length > 0) {
      throw new Error(
        `visual: scroller(s) end above the viewport bottom (` +
          `${state.viewportHeight}px) or the app's bottom bar, so their box is clipped by the app's ` +
          `own layout, not by the viewport: ${describeScrollers(clipped)}`,
      );
    }
    if (iteration === MAX_GROW_ITERATIONS) {
      throw new Error(
        `visual: scrollers still overflow after ${MAX_GROW_ITERATIONS} ` +
          `viewport growths: ${describeScrollers(state.scrollers)}`,
      );
    }
    const extra = Math.max(
      ...state.scrollers.map((s) => s.scrollHeight - s.clientHeight),
    );
    const height = state.viewportHeight + extra;
    if (height > MAX_VIEWPORT_HEIGHT) {
      throw new Error(
        `visual: page needs a ${height}px viewport, over the ` +
          `${MAX_VIEWPORT_HEIGHT}px limit: ${describeScrollers(state.scrollers)}`,
      );
    }
    await page.setViewportSize({ width: viewport.width, height });
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    await prepareRendering(page);
    state = await measureVerticalScrollers(page);
  }
}
