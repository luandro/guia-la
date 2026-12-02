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
