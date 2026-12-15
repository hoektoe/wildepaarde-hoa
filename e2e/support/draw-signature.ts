import { expect, type Locator } from "@playwright/test";

// Wilde Paarde: signatures can only be drawn, so the tests draw one.
export async function applyDrawnSignature(dialog: Locator): Promise<void> {
  const canvas = dialog.getByLabel("Draw signature canvas");
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();

  if (!box) {
    throw new Error("The signature canvas has no size.");
  }

  const mouse = dialog.page().mouse;
  const y = box.y + box.height / 2;

  await mouse.move(box.x + box.width * 0.2, y);
  await mouse.down();
  await mouse.move(box.x + box.width * 0.4, y - 30, { steps: 5 });
  await mouse.move(box.x + box.width * 0.6, y + 30, { steps: 5 });
  await mouse.move(box.x + box.width * 0.8, y, { steps: 5 });
  await mouse.up();

  await dialog
    .getByRole("button", { name: /^Apply (signature|initials)$/ })
    .click();
}
