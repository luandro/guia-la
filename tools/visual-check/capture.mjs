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
// pins html/body/#root to 100% height with body overflow hidden, and every
// page with content longer than the viewport scrolls inside a
// react-native-web ScrollView (flex: 1, overflow: auto). A plain `fullPage`
// capture therefore only sees the first viewport and a regression below the
// fold would produce an identical PNG. These rules let the document grow to
// its content before the capture. The scroll container and each ancestor up
// to #root are marked `data-visual-expand` by
// `expandPageForFullPageCapture`; `min-height: 100vh` keeps pages shorter
// than the viewport identical to before.
export const EXPAND_TO_CONTENT = `
  html, body, #root {
    height: auto !important;
    min-height: 100vh !important;
    overflow: visible !important;
  }
  body {
    position: static !important;
  }
  [data-visual-expand] {
    height: auto !important;
    min-height: 100vh !important;
    max-height: none !important;
    flex: 0 0 auto !important;
    overflow: visible !important;
    width: 100% !important;
  }
`;

/**
 * Make the document as tall as its content so a `fullPage` screenshot
 * includes everything below the fold.
 *
 * Scroll containers are found by computed overflow rather than a class
 * name: react-native-web emits hashed atomic classes, and only one page has
 * a testID on it (`places-list`). Their ancestors up to #root are marked
 * too, because the navigator nests each screen in fixed-height flex boxes
 * that would otherwise clip it; `width: 100%` keeps those boxes at the
 * 390px width after `flex` is removed. Returns the resulting document
 * height/width and the measured scroll containers, and throws if the
 * expanded layout overflows horizontally, which would mean the injected
 * rules changed the 390px layout instead of only unrolling it.
 */
export async function expandPageForFullPageCapture(page) {
  const scrollContainers = await page.evaluate(() => {
    const root = document.getElementById("root");
    if (!root) {
      throw new Error("visual: no #root element to expand");
    }
    const scrollers = Array.from(root.querySelectorAll("*")).filter(
      (element) => {
        const style = getComputedStyle(element);
        return (
          style.overflowY === "auto" ||
          style.overflowY === "scroll" ||
          style.overflowX === "auto" ||
          style.overflowX === "scroll"
        );
      },
    );
    for (const scroller of scrollers) {
      let element = scroller;
      while (element && element !== root) {
        element.setAttribute("data-visual-expand", "");
        element = element.parentElement;
      }
    }
    return scrollers.map((scroller) => ({
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
    }));
  });

  await page.addStyleTag({ content: EXPAND_TO_CONTENT });
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );

  const layout = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    width: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  if (layout.width > layout.viewport + 1) {
    throw new Error(
      `visual: expanding to full content overflowed horizontally ` +
        `(${layout.width}px > ${layout.viewport}px)`,
    );
  }
  return { ...layout, scrollContainers };
}
