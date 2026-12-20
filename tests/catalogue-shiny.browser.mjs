import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: process.env.CHROME_PATH ? undefined : "chrome",
  executablePath: process.env.CHROME_PATH
});
const origin = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3122";
try {
  for (const [width, locale] of [
    [1440, "fr"],
    [1024, "fr"],
    [768, "fr"],
    [375, "fr"],
    [320, "fr"],
    [320, "en"]
  ]) {
    let p = await browser.newPage({ viewport: { width, height: 900 } });
    p.setDefaultTimeout(20000);
    await p.context().addCookies([
      {
        name: "yokkai_locale",
        value: "v1:manual:" + locale + ":seen",
        url: origin
      }
    ]);
    const errors = [];
    p.on("pageerror", e => errors.push(e.message));
    let discovery = [],
      requests = [];
    await p.route("**/rest/v1/**", r => {
      const req = r.request(),
        rpc = new URL(req.url()).pathname.split("/").at(-1);
      if (rpc === "get_card_discovery") {
        const q = req.postDataJSON();
        discovery.push(q);
        return r.fulfill({
          json: {
            card: {
              id: q.p_card_id,
              name: "NEYMAR JR",
              category: "SPORT",
              anime: "Football",
              rarity: "LR",
              shiny: q.p_is_shiny,
              image: "/assets/booster-pack.png"
            },
            marketValue: 1357,
            wishlisted: false,
            ownerCount: 1,
            blackMarketReserve: q.p_is_shiny
              ? { copies: 2, firstLrCopy: true, hasInfinity: true }
              : null,
            owners: [
              {
                id: "fixture",
                pseudo: q.p_is_shiny ? "ShinyOwner" : "NormalOwner",
                copies: 1,
                isFriend: true,
                firstLrCopy: true,
                hasInfinity: q.p_is_shiny
              }
            ]
          }
        });
      }
      if (rpc === "market_request_card_status") {
        requests.push(req.postDataJSON());
        return r.fulfill({ json: { eligible: true } });
      }
      return r.fulfill({ json: [] });
    });
    await p.goto(origin + "/design-system/brand-catalog-preview?responsive=1", {
      timeout: 85000
    });
    const button = p
        .locator("#catalogue-filters")
        .getByRole("switch", { name: /Shiny/i, includeHidden: true }),
      total = p.locator(".yk-catalogue-total"),
      grid = p.locator("#catalog-cards-list");
    await total.filter({ hasText: "139" }).waitFor();
    if (width < 761)
      await p.locator(".yk-mobile-filter-trigger").first().click();
    await button.click();
    if (width < 761) await p.locator(".yk-sidebar-mobile-head button").click();
    await total.filter({ hasText: "32" }).waitFor();
    assert.equal(await button.getAttribute("aria-checked"), "true");
    assert.ok((await grid.locator(".yk-shiny").count()) > 0);
    assert.equal(
      await grid.locator(".yk-shiny").count(),
      await grid.locator("li").count()
    );
    assert.ok(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth
      )
    );
    assert.equal(await grid.locator(".yk-shiny-copies").count(), 0);
    assert.doesNotMatch(await grid.innerText(), /exemplaire|\bcop(?:y|ies)\b/i);
    assert.equal(
      await grid.locator(".yk-catalogue-card > *").count(),
      await grid.locator("li").count()
    );
    const status = p.waitForResponse(r =>
      r.url().includes("/rpc/market_request_card_status")
    );
    await grid.locator(".yk-catalogue-card").first().click();
    await status;
    const dialog = p.locator("dialog[open].yk-catalogue-detail-modal");
    await dialog.waitFor();
    await dialog.getByText("ShinyOwner").waitFor();
    const owner = dialog.locator(".yk-catalogue-owners li a").first();
    const reserve = dialog.locator(".yk-reserve-owner");
    await reserve
      .getByText(
        locale === "fr"
          ? "Dans la réserve du marché noir"
          : "In the Black Market reserve"
      )
      .waitFor();
    await reserve.getByRole("img", { name: /Infinity/ }).waitFor();
    await reserve.getByText("LR #1").waitFor();
    assert.equal(await reserve.locator("a").count(), 0);
    assert.match(await reserve.innerText(), /2 (exemplaires|copies)/);
    assert.ok(await reserve.evaluate(el => el.scrollWidth <= el.clientWidth));
    await owner.getByRole("img", { name: /Infinity/ }).waitFor();
    await owner.getByText("LR #1").waitFor();
    assert.ok(await owner.evaluate(el => el.scrollWidth <= el.clientWidth));
    await dialog
      .locator("button")
      .filter({ hasText: /demande d.achat|instant buy request/i })
      .first()
      .waitFor();
    await dialog
      .locator("button")
      .filter({ hasText: /liste de souhaits|wishlist/i })
      .waitFor();
    await dialog
      .locator("button")
      .filter({ hasText: /Signaler|Report this card/i })
      .waitFor();

    assert.equal(discovery.at(-1).p_is_shiny, true);
    assert.equal(requests.at(-1).p_shiny, true);
    assert.match(await dialog.innerText(), /LR Shiny/);
    assert.match(await dialog.innerText(), /1[\s,]?357/);
    assert.doesNotMatch(await dialog.innerText(), /NormalOwner/);
    await p.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await button.getAttribute("aria-checked"), "true");
    if (width < 761)
      await p.locator(".yk-mobile-filter-trigger").first().click();
    await p.locator("#catalogue-query").fill("Preview card 26");
    await total.filter({ hasText: /^1 / }).waitFor();
    assert.equal(await grid.locator("li").count(), 1);
    await p.locator(".yk-filter-reset").first().click();
    await total.filter({ hasText: "139" }).waitFor();
    assert.equal(await button.getAttribute("aria-checked"), "false");
    assert.equal(await grid.locator(".yk-shiny").count(), 0);
    if (width < 761) await p.locator(".yk-sidebar-mobile-head button").click();
    await grid.locator(".yk-catalogue-card").first().click();
    await dialog.getByText("NormalOwner").waitFor();
    assert.equal(await reserve.count(), 0);
    assert.equal(await dialog.locator(".yk-owner-infinity").count(), 0);
    assert.equal(discovery.at(-1).p_is_shiny, false);
    assert.doesNotMatch(await dialog.innerText(), /ShinyOwner/);
    assert.deepEqual(errors, []);
    await p.close();
  }
} finally {
  await browser.close();
}
