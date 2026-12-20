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
    const categoryLabels = await category
      .locator("optgroup:last-of-type option")
      .allTextContents();
    assert.equal(categoryLabels.length, 18);
    assert.equal(new Set(categoryLabels).size, 18);
    assert.equal(await rows.count(), 932);
    assert.equal(await rows.locator(".yk-title-hint").count(), 932);
    assert.equal(await list.locator("button:disabled").count(), 922);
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
    assert.equal(await rows.count(), 932);
    await category.selectOption("starterTitles");
    await search.fill(locale === "fr" ? "revendeur" : "reseller");
    const starterTitle = locale === "fr" ? "Revendeur" : "Reseller";
    await list.locator("[data-title-id=reseller]").click();
    assert.equal(
      await modal.locator(".yk-edit-preview-name span").textContent(),
      starterTitle
    );
    await search.fill("");
    await category.selectOption("completions");
    assert.equal(await rows.count(), 451);
    await search.fill("100% one piece");
    assert.equal(await rows.count(), 1);
    await rows.first().scrollIntoViewIfNeeded();
    assert.match(await rows.innerText(), /100% One Piece/);
    await rows.first().click();
    assert.equal(
      await modal.locator(".yk-edit-preview-name span").textContent(),
      "100% One Piece"
    );
    await search.fill("");
    await category.selectOption("masters");
    assert.equal(await rows.count(), 451);
    for (const [title, binder] of [
      ["Champion du Ragnarök", "Record Of Ragnarok"],
      ["Le Lézard du Hole", "Dorohedoro"],
      ["Éclair bleu", "Sonic"],
      ["Roi du Poing de fer", "Tekken"],
      ["Maître des Esprits héroïques", "Fate (FGO · FELE)"],
      ["Mémoire de l’humanité", "NieR"],
      ["Survivant d’Umbrella", "Resident Evil (1 à 6)"]
    ]) {
      await search.fill(title);
      assert.equal(await rows.count(), 1, title);
      await rows.first().scrollIntoViewIfNeeded();
      const hint = await rows.locator(".yk-title-hint").innerText();
      assert.ok(hint.includes(binder), hint);
      assert.doesNotMatch(hint, /Sonic Adventure|Tekken 8/i);
    }
    await search.fill("");
    await filters.nth(1).click();
    assert.equal(await rows.count(), 2);
    await category.selectOption("animeManga");
    await filters.nth(2).click();
    await search.fill("jjk modulo");
    assert.equal(await rows.count(), 2);
    await category.selectOption("masters");
    assert.equal(await rows.count(), 1);
    assert.ok(await rows.first().isDisabled());
    await rows.first().scrollIntoViewIfNeeded();
    assert.match(await rows.innerText(), /The Strongest Sorcerer/);
    await category.selectOption("sport");
    await list.locator(".yk-title-empty button").click();
    assert.equal(await rows.count(), 932);
    await category.selectOption("exclusive");
    assert.equal(await rows.count(), 2);
    assert.ok(await list.locator("[data-title-id=bbw_ceo]").isDisabled());
    assert.match(
      await list.locator("[data-title-id=bbw_ceo]").innerText(),
      /BBdou, .*BBW CEO/
    );
    assert.match(
      await list.innerText(),
      /Pionnier du Prestige|Prestige Pioneer/
    );
    await category.selectOption("categoryTitles");
    assert.equal(await rows.count(), 18);
    assert.equal(await list.locator("button:disabled").count(), 17);
    const boss = rows.filter({ hasText: /Dernier Boss|Final Boss/ }).first();
    await boss.scrollIntoViewIfNeeded();
    assert.match(await boss.innerText(), /Dernier Boss|Final Boss/);
    for (const [categoryKey, fr, en] of [
      ["anime_manga", "Otaku ultime", "Ultimate Otaku"],
      ["film", "Cinéphile", "Cinephile"]
    ]) {
      const row = list.locator(
        `[data-title-id="full_category_${categoryKey}"]`
      );
      await row.scrollIntoViewIfNeeded();
      assert.ok((await row.innerText()).includes(locale === "fr" ? fr : en));
    }
    await category.selectOption("events");
    assert.equal(await rows.count(), 4);
    await category.selectOption("achievements");
    assert.equal(await rows.count(), 3);
    await category.selectOption("film");
    await search.fill("akira");
    assert.equal(
      await rows.first().getAttribute("data-title-id"),
      "master_akira_film"
    );
    await category.selectOption("animeManga");
    assert.equal(
      await rows.first().getAttribute("data-title-id"),
      "master_akira_anime"
    );
    await search.fill("jjk");
    await list.locator("[data-title-id=master_jujutsu_kaisen]").click();
    assert.equal(
      await modal.locator(".yk-edit-preview-name span").textContent(),
      "King of Curse"
    );
    assert.equal(await badge.count(), 0);
    await modal.locator("[data-view=banner]").click();
    await modal.locator(".yk-profile-banner-editor").waitFor();
    if (width <= 760) await modal.locator(".yk-edit-small").click();
    const bio = modal.locator("textarea");
    await bio.fill("Yokkai");
    await modal.locator("[data-view=titles]").click();
    assert.equal(await category.inputValue(), "animeManga");
    assert.equal(await search.inputValue(), "jjk");
    await modal.locator(".yk-profile-edit-actions .yk-button-primary").click();
    await modal.waitFor({ state: "hidden" });
    await open.click();
    await search.waitFor();
    assert.equal(
      await modal.locator(".yk-edit-preview-name span").textContent(),
      "King of Curse"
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
