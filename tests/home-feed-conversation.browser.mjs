import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome" });
const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3013";
try {
  for (const locale of ["fr", "en"]) {
    for (const [width, zoom] of [
      [320, 1],
      [375, 1],
      [768, 1],
      [1024, 1],
      [1440, 1],
      [1024, 2],
      [1440, 2]
    ]) {
      const page = await browser.newPage({
        viewport: { width: width / zoom, height: 800 / zoom },
        deviceScaleFactor: zoom
      });
      await page.context().addCookies([
        {
          name: "yokkai_locale",
          value: `v1:manual:${locale}:seen`,
          url: base
        }
      ]);
      // The preview uses a remote GIF. Keep this check offline and deterministic.
      await page.route("https://media.giphy.com/**", route =>
        route.fulfill({
          contentType: "image/gif",
          body: Buffer.from(
            "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
            "base64"
          )
        })
      );
      await page.goto(`${base}/design-system/home-preview`);

      for (const id of ["sample-1", "sample-2"]) {
        const card = page.locator(`[data-feed-post="${id}"]`);
        await card.scrollIntoViewIfNeeded();
        await card.locator(".yk-post-actions > button").nth(1).click();
        const dialog = page.locator("dialog.yk-home-thread-modal[open]");
        const post = dialog.locator(".yk-thread-post");
        await post.waitFor();
        assert.equal(await post.count(), 1);
        assert.equal(
          await post.locator("p").textContent(),
          await card.locator(".yk-feed-text").textContent()
        );
        assert.equal(
          await post.locator(".yk-feed-author").innerText(),
          await card
            .locator(".yk-feed-post-content > header .yk-feed-author")
            .innerText()
        );
        assert.equal(await post.locator("time").count(), 1);
        if (id === "sample-2") {
          const image = post.locator(".yk-feed-media");
          assert.equal(
            await image.getAttribute("src"),
            await card
              .locator(".yk-feed-post-content > a > .yk-feed-media")
              .getAttribute("src")
          );
          await image.evaluate(img => img.decode());
        } else {
          assert.equal(await post.locator(".yk-feed-media").count(), 0);
        }
        assert.equal(await dialog.locator("[data-wall-reply]").count(), 1);
        assert(
          await dialog.evaluate(
            el =>
              el.scrollWidth <= el.clientWidth + 1 &&
              el.querySelector(".yk-thread-post").getBoundingClientRect()
                .bottom <=
                el.querySelector(".yk-post-thread").getBoundingClientRect().top
          )
        );
        assert(
          await post
            .locator("p")
            .evaluate(el => el.scrollHeight <= el.clientHeight + 1)
        );
        await dialog.locator(".yk-reply-start").click();
        await dialog.locator("textarea").waitFor();
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
      }
      console.log(locale, width, zoom, "text + GIF passed");
      await page.close();
    }
  }
} finally {
  await browser.close();
}
