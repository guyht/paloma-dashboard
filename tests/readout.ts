import { expect, type Page } from '@playwright/test';

// A text assertion alone passes when WebKit draws “from …” instead of a bearing.
export async function checkReadout(page: Page) {
  const status = page.locator('.stamp [role=status]').first();
  await expect(status).toBeInViewport({ ratio: 1 });
  await expect.poll(() => status.evaluate(root => {
    const strip = root.closest('.stamp')!.getBoundingClientRect();
    const bounds = root.getBoundingClientRect();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const cut: string[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent?.trim()) continue;
      range.selectNodeContents(node);
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1 ||
          rect.top < strip.top - 1 || rect.bottom > strip.bottom + 1) cut.push(node.textContent);
      }
    }
    return cut;
  }), {timeout: 2000}).toEqual([]);
  await expect(status.locator('time')).toBeVisible();
  const time = status.locator('time');
  const iso = (await time.getAttribute('datetime'))!;
  await expect(time).toContainText(new Date(iso).toISOString().slice(11, 16) + ' UTC');
}
