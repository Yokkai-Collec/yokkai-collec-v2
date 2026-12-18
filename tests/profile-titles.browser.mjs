import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3122";
const browser = await chromium.launch({
  channel: process.env.CHROME_PATH ? undefined : "chrome",
  executablePath: process.env.CHROME_PATH
});
try {
  for (const [width, locale] of [
    [1440, "fr"],
    [375, "fr"],
    [320, "en"],
    [768, "en"]
  ]) {
    const p = await browser.newPage({
      viewport: { width, height: width === 320 ? 660 : 850 }
    });
    p.setDefaultTimeout(12000);
    const errors = [];
    p.on("pageerror", error => errors.push(error.message));
    await p.context().addCookies([
      {
        name: "yokkai_locale",
        value: "v1:manual:" + locale + ":seen",
        url: origin
      }
    ]);
    await p.goto(
      origin +
        "/design-system/profile-preview?newTitle=1&catalogue=demo&widgets=1&showcase=demo",
      { waitUntil: "domcontentloaded", timeout: 60000 }
    );
    const open = p
      .getByRole("button", {
        name: locale === "fr" ? /Modifier le profil/ : /Edit profile/i
      })
      .first();
    const badge = p.locator("[data-view=titles] [data-unread-badge]");
    await open.locator("[data-unread-badge]").first().waitFor();
    await open.click();
    const modal = p.locator(".yk-profile-edit-modal[open]");
    const list = modal.locator(".yk-title-list");
    const search = modal.locator(".yk-title-search input");
    const category = modal.locator(".yk-title-category");
    const filters = modal.locator(".yk-title-filters [aria-pressed]");
    const rows = list.locator("button[data-title-id]");
    await search.waitFor();
    await open.locator("[data-unread-badge]").waitFor({ state: "detached" });
    await badge.waitFor({ state: "detached" });
    assert.equal(await rows.locator("em").count(), 0);
    assert.equal(await modal.locator(".yk-title-seen").count(), 0);
    assert.equal(await rows.count(), 11);
    assert.equal(await rows.locator(".yk-title-hint").count(), 11);
    assert.equal(await list.locator("button:disabled").count(), 8);
    assert.ok(
      await modal.evaluate(el =>
        [
          el,
          ...el.querySelectorAll(
            ".yk-profile-workspace,.yk-title-list,.yk-title-tools,.yk-title-filters"
          )
        ].every(e => e.scrollWidth <= e.clientWidth + 1)
      )
    );

    await category.selectOption("starterTitles");
    await filters.nth(1).click();
    assert.equal(await rows.count(), 3);
    await category.selectOption("achievements");
    await filters.nth(2).click();
    await search.fill(locale === "fr" ? "tres malchanceux" : "very unlucky");
    assert.equal(await rows.count(), 1);
    assert.ok(await rows.first().isDisabled());
    await category.selectOption("events");
    await list.locator(".yk-title-empty button").click();
    assert.equal(await rows.count(), 11);
    await category.selectOption("events");
    assert.equal(await rows.count(), 4);
    await category.selectOption("exclusive");
    assert.equal(await rows.first().getAttribute("data-title-id"), "bbw_ceo");
    assert.equal(await rows.count(), 1);
    assert.ok(await rows.first().isDisabled());
    await category.selectOption("starterTitles");
    await search.fill(locale === "fr" ? "revendeur" : "reseller");
    const chosen = locale === "fr" ? "Revendeur" : "Reseller";
    await list.locator("[data-title-id=reseller]").click();
    assert.equal(
      await modal.locator(".yk-edit-preview-name span").textContent(),
      chosen
    );
    assert.equal(await badge.count(), 0);
    await modal.locator("[data-view=banner]").click();
    await modal.locator(".yk-profile-banner-editor").waitFor();
    if (width <= 760) await modal.locator(".yk-edit-small").click();
    const bio = modal.locator("textarea");
    await bio.fill("Yokkai");
    await modal.locator("[data-view=titles]").click();
    assert.equal(await category.inputValue(), "starterTitles");
    assert.equal(await search.inputValue(), chosen.toLowerCase());
    await modal.locator(".yk-profile-edit-actions .yk-button-primary").click();
    await modal.waitFor({ state: "hidden" });
    await open.click();
    await search.waitFor();
    assert.equal(
      await modal.locator(".yk-edit-preview-name span").textContent(),
      chosen
    );
    assert.equal(await bio.inputValue(), "Yokkai");
    assert.equal(await modal.locator(".yk-title-seen").count(), 0);
    if (width === 375) {
      await p.goto(
        origin + "/design-system/profile-preview?newTitle=1&titleReadError=1"
      );
      await open.click();
      await modal.locator(".yk-player-title-picker [role=alert]").waitFor();
      assert.equal(await badge.count(), 1);
      await modal.locator(".yk-title-seen").click();
      await badge.waitFor({ state: "detached" });
      await modal.locator(".yk-title-seen").waitFor({ state: "detached" });
    }
    assert.deepEqual(errors, []);
    console.log(locale, width, "ok");
    await p.close();
  }
} finally {
  await browser.close();
}
