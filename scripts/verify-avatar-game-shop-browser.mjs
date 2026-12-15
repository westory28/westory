/**
 * The shop's season and game tabs, on the synthetic studio of
 * `node scripts/verify-avatar-ui.mjs --serve` (AVATAR_QA_URL).
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require("playwright");
} catch {
  playwright = require(
    process.env.PLAYWRIGHT_MODULE_PATH ||
      path.join(
        os.homedir(),
        ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright",
      ),
  );
}
const origin = process.env.AVATAR_QA_URL || "http://127.0.0.1:4181";
const catalog = JSON.parse(
  await fs.readFile(
    new URL("../functions/avatarCatalog.json", import.meta.url),
    "utf8",
  ),
);
const sold = (test) => catalog.items.filter(test).map((item) => item.label);
const browser = await playwright.chromium.launch({
  channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL || "msedge",
  headless: true,
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
  ],
});
const checks = [];
try {
  for (const width of [390, 768, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const button = (name) => page.getByRole("button", { name, exact: true });
    const tab = (name) =>
      page.locator(".avatar-studio-categories").getByRole("button", { name });
    const names = () =>
      page.locator(".avatar-studio-item-name").allTextContents();
    const item = (label) =>
      page
        .locator(".avatar-studio-item")
        .filter({ has: page.getByText(label, { exact: true }) });
    const ready = () =>
      page.waitForFunction(
        () =>
          document.querySelector(".avatar-studio")?.dataset.rendererReady ===
          "true",
      );
    await page.goto(origin);
    await button(`폭 ${width}`).click();
    await page.evaluate(() => window.avatarQa.setServerBalance(5000));
    await button("상점 화면").click();
    await button("여학생 아바타").click();
    await ready();

    assert.equal(
      await tab("크리스마스").getAttribute("aria-pressed"),
      "true",
      "The shop opens on the season",
    );
    const season = new Set(sold((entry) => entry.season === "christmas"));
    const first = await names();
    if (await button("2페이지").count()) await button("2페이지").click();
    const shown = [...first, ...(await names())];
    assert.ok(shown.every((name) => season.has(name)));
    assert.deepEqual(
      new Set(shown),
      new Set(
        sold(
          (entry) =>
            entry.season === "christmas" && entry.characters.includes("girl"),
        ),
      ),
    );
    await tab("상의").click();
    assert.ok(season.has((await names())[0]), "The season leads its own tabs");
    await tab("장식").click();
    const accessories = await names();
    assert.ok(
      !season.has(accessories[0]) && season.has(accessories[1]),
      "The choice of nothing stays first",
    );
    assert.equal(await page.locator(".avatar-yut-trial").count(), 0);

    await tab("게임").click();
    assert.deepEqual(
      new Set(await names()),
      new Set(sold((entry) => entry.slot === "yut")),
    );
    assert.equal(
      await page.getByRole("group", { name: "아이템 성별" }).count(),
      0,
    );
    const thrown = page.locator(".avatar-yut-trial .yut-throw-3d");
    await item("단청 윷").click();
    await page.waitForFunction(() =>
      document.querySelector(".avatar-yut-trial .yut-throw-3d.is-settled"),
    );
    assert.equal(await thrown.getAttribute("data-renderer"), "webgl");
    // The game hides landed sticks after 0.9 seconds; the shop keeps them.
    await page.waitForTimeout(1400);
    assert.equal(
      await thrown.evaluate((node) => getComputedStyle(node).opacity),
      "1",
    );
    assert.equal(
      await page.locator(".avatar-studio-stage-error").count(),
      0,
      "A yut set never breaks the avatar underneath",
    );
    await button("던져 보기").click();
    await page.waitForFunction(() =>
      document.querySelector(".avatar-yut-trial .yut-throw-3d.is-rolling"),
    );
    await page.waitForFunction(() =>
      document.querySelector(".avatar-yut-trial .yut-throw-3d.is-settled"),
    );
    const box = await page.evaluate(() => {
      const stage = document.querySelector(".avatar-studio-stage");
      const trial = document.querySelector(".avatar-yut-trial");
      const toss = trial.querySelector("button").getBoundingClientRect();
      const outer = stage.getBoundingClientRect();
      return {
        covers:
          Math.abs(trial.clientWidth - stage.clientWidth) < 1 &&
          Math.abs(trial.clientHeight - stage.clientHeight) < 1,
        buttonInside:
          toss.bottom <= outer.bottom &&
          toss.left >= outer.left &&
          toss.height >= 44,
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
      };
    });
    assert.deepEqual(box, {
      covers: true,
      buttonInside: true,
      overflow: false,
    });

    const price = catalog.items.find(
      (entry) => entry.value === "mm-yut-dancheong",
    ).price;
    await button(`${price.toLocaleString()} 위스로 구매`).click();
    await button("구매하기").click();
    await page.waitForFunction(() => window.avatarQa.purchases.length === 1);
    await button("꾸미기 화면").click();
    await button("여학생 아바타").click();
    await ready();
    assert.equal(
      await tab("크리스마스").count(),
      0,
      "Wardrobe has no shop tab",
    );
    await tab("게임").click();
    assert.deepEqual(new Set(await names()), new Set(["기본 윷", "단청 윷"]));
    await item("단청 윷").click();
    await ready();
    await button("아바타 저장").click();
    await page.waitForFunction(() => window.avatarQa.saves.length === 1);
    assert.equal(
      await page.evaluate(() => window.avatarQa.getSavedState().look.yut),
      "mm-yut-dancheong",
    );
    assert.deepEqual(errors, []);
    checks.push(
      `${width}px: season tab first and complete, 12 yut sets, trial throw lands and stays, purchase and saving from the wardrobe`,
    );
    await page.close();
  }
  console.log(JSON.stringify({ checks }, null, 2));
} finally {
  await browser.close();
}
