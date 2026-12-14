import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";

const origin = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3122";
const screenshots = process.env.BINDER_SCREENSHOTS;
const browser = await chromium.launch({
  channel: process.env.CHROME_PATH ? undefined : "chrome",
  executablePath: process.env.CHROME_PATH,
  headless: true
});
try {
  for (const locale of ["fr", "en"]) {
    for (const [width, zoom] of [
      [375, 1],
      [1440, 1],
      [320, 1],
      [768, 1],
      [1024, 1],
      [1024, 2],
      [1440, 2]
    ]) {
      const page = await browser.newPage({
        viewport: {
          width: width / zoom,
          height: (width < 400 ? 812 : 930) / zoom
        },
        deviceScaleFactor: zoom
      });
      page.setDefaultTimeout(12000);
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      await page.context().addCookies([
        {
          name: "yokkai_locale",
          value: `v1:manual:${locale}:seen`,
          url: origin
        }
      ]);
      await page.goto(
        origin +
          "/design-system/binders-preview?mode=prestige&view=binders&binder=series:10000000-0000-4000-8000-000000000001&name=Prestige",
        { timeout: 90000 }
      );
      const panel = page.locator(".yk-prestige");
      const action = panel.locator(".yk-prestige-head button");
      const dialog = page.locator("dialog.yk-prestige-modal[open]");
      const options = dialog.locator(".yk-prestige-options button");
      const cards = page.locator(".yk-panini-slots .yk-card[data-prestige]");
      const snap = async label => {
        if (
          !screenshots ||
          locale !== "fr" ||
          zoom !== 1 ||
          ![375, 1440].includes(width)
        )
          return;
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: join(screenshots, `prestige-${width}-${label}.png`),
          style: "nextjs-portal { visibility:hidden!important }"
        });
      };
      await action.waitFor();
      assert.equal(
        await action.innerText(),
        locale === "fr" ? "Choisir une carte" : "Choose a card"
      );
      assert.equal(await panel.locator("li").count(), 3);
      for (const stage of [1, 2, 3]) {
        await action.click();
        await dialog.waitFor();
        if (stage !== 3) {
          await options.first().waitFor();
          assert.equal(await options.count(), 4 - stage);
          if (stage === 2)
            assert.equal(
              await options.filter({ hasText: "Satoru Gojo" }).count(),
              0
            );
          await options.first().click();
          if (stage === 1) {
            await dialog.locator(".yk-prestige-preview").waitFor();
            await dialog.evaluate(el =>
              Promise.all(el.getAnimations().map(a => a.finished))
            );
            assert.match(
              await dialog.locator(".yk-card-badge").innerText(),
              /LR 100%/
            );
            await snap("choix");
            await dialog.locator(".yk-button-secondary").click();
            await options.first().click();
          }
        }
        assert.ok(
          await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)
        );
        await dialog.locator(".yk-prestige-action").click();
        await panel
          .locator("li[data-step=done]")
          .nth(stage - 1)
          .waitFor();
        await cards.nth(stage - 1).waitFor();
        assert.equal(await cards.count(), stage);
        assert.ok(
          await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)
        );
        if (stage === 3) {
          assert.equal(await action.count(), 0);
          await panel.evaluate(el => el.scrollIntoView({ block: "start" }));
          await snap("master");
          await page.locator(".yk-collection-tabs button").first().click();
          const collection = page.locator(
            ".yk-collection-grid .yk-card[data-prestige]"
          );
          await collection.nth(2).waitFor();
          assert.equal(await collection.count(), 3);
        }
      }
      assert.deepEqual(errors, []);
      console.log(locale, width, zoom, "ok");
      await page.close();
    }
  }
} finally {
  await browser.close();
}
