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
        deviceScaleFactor: zoom,
        hasTouch: width < 400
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
      const toggle = panel.locator(".yk-prestige-toggle");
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
      const info = panel.locator("button.yk-request-info");
      await info.click();
      const guide = page.locator("dialog.yk-request-guide[open]");
      await guide.waitFor();
      assert.equal(await guide.locator("li").count(), 3);
      const examples = guide.locator("li .yk-card[data-prestige]");
      assert.equal(await examples.count(), 3);
      assert.equal(
        await examples.first().locator(".yk-evolved-badge").count(),
        0
      );
      assert.equal(
        await examples.nth(1).locator(".yk-evolved-badge").count(),
        1
      );
      assert.equal(
        await examples.last().getAttribute("data-master-finish"),
        "boreal"
      );
      const diamondName = examples
        .last()
        .locator(".yk-card-name > span:first-child");
      const nameStyle = await diamondName.evaluate(el => {
        const style = getComputedStyle(el);
        return { font: style.fontFamily, gradient: style.backgroundImage };
      });
      assert.match(nameStyle.font, /Orbitron/);
      assert.match(nameStyle.gradient, /linear-gradient\(108deg/);
      assert.doesNotMatch(
        await examples
          .first()
          .locator(".yk-card-name")
          .evaluate(el => getComputedStyle(el).fontFamily),
        /Orbitron/
      );
      assert.ok(
        await guide
          .locator(".yk-request-guide-content")
          .evaluate(el => el.scrollWidth <= el.clientWidth + 1)
      );
      assert.deepEqual(
        await guide
          .locator("li .yk-prestige-crest")
          .evaluateAll(icons =>
            icons.map(icon => icon.getAttribute("data-rank"))
          ),
        ["1", "2", "3"]
      );
      assert.match(
        await guide.innerText(),
        locale === "fr" ? /diamant/ : /diamond/
      );
      await guide.locator("details summary").first().click();
      assert.match(await guide.locator("details[open] p").innerText(), /100/);
      assert.ok(await guide.evaluate(g => g.scrollWidth <= g.clientWidth + 1));
      await snap("guide");
      await page.keyboard.press("Escape");
      await guide.waitFor({ state: "hidden" });
      assert.equal(
        await action.innerText(),
        locale === "fr" ? "Choisir une carte" : "Choose a card"
      );
      assert.equal(await panel.locator("li").count(), 3);
      for (const stage of [1, 2, 3]) {
        await action.click();
        await dialog.waitFor();
        if (stage === 1) {
          await options.first().waitFor();
          assert.equal(await options.count(), 10);
          await options.first().click();
          await dialog.locator(".yk-prestige-preview").waitFor();
          await dialog.evaluate(el =>
            Promise.all(el.getAnimations().map(a => a.finished))
          );
          assert.match(
            await dialog.locator(".yk-card-badge").innerText(),
            /^LR$/
          );
          await snap("choix");
          await dialog.locator(".yk-button-secondary").click();
          await options.filter({ hasText: "Luffy" }).click();
        } else {
          assert.equal(await options.count(), 0);
          assert.equal(await dialog.locator(".yk-prestige-preview").count(), 0);
        }
        assert.ok(
          await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)
        );
        await dialog.locator(".yk-prestige-action").click();
        if (stage === 1) {
          const reveal = panel.locator(".yk-frame-reveal[open]");
          await reveal.locator(".yk-frame-after [data-prestige]").waitFor();
          await reveal.waitFor({ state: "hidden" });
        }
        const recap = panel.locator(".yk-rank-recap[open]");
        await recap.waitFor();
        const rank = ["#128", "#016", "#002"][stage - 1];
        assert.ok(
          (await recap.locator(".yk-world-rank").innerText()).includes(rank)
        );
        assert.ok(
          await recap.evaluate(el => el.scrollWidth <= el.clientWidth + 1)
        );
        assert.equal(await recap.locator(".yk-world-rank em").count(), 0);
        const board = panel.locator(".yk-stage-board[open]");
        await recap.locator("button.yk-world-rank").click();
        await board.locator("table").waitFor();
        assert.equal(
          await board.locator(".yk-board-content").getAttribute("data-stage"),
          String(stage)
        );
        await board.locator(".yk-board-meta button").click();
        await board.locator("[data-me]").waitFor();
        assert.ok(
          (await board.locator("[data-me]").innerText()).includes(rank)
        );
        assert.ok(
          await board.evaluate(el => el.scrollWidth <= el.clientWidth + 1)
        );
        await page.keyboard.press("Escape");
        await board.waitFor({ state: "hidden" });
        await recap.locator(".yk-button").click();
        assert.ok(
          (
            await panel
              .locator(".yk-prestige-summary .yk-world-rank")
              .innerText()
          ).includes(rank)
        );
        assert.equal(await panel.locator(".yk-stage-history").count(), stage);
        const completed = panel.locator("li[data-step=done]").nth(stage - 1);
        await completed.waitFor({ state: "attached" });
        assert.equal(await completed.isVisible(), false);
        await toggle.click();
        await completed.waitFor();
        assert.equal(
          await panel.locator('li[data-stage="2"] > small').innerText(),
          locale === "fr"
            ? "Toutes tes LR passent en Prestige."
            : "All your LR cards gain Prestige."
        );
        assert.deepEqual(
          await panel.locator("li > small .yk-prestige-term").allTextContents(),
          [
            "Prestige",
            "Prestige",
            locale === "fr" ? "Diamant" : "Diamond",
            "Prestige",
            "∞"
          ]
        );
        assert.match(
          await panel.innerText(),
          locale === "fr"
            ? /Une carte de ton choix passe en Diamant/
            : /One card of your choice becomes a Diamond card/
        );
        if (stage === 3) {
          await panel.locator(".yk-stage-history button").first().click();
          await board.locator("table").waitFor();
          assert.equal(
            await board.locator(".yk-board-content").getAttribute("data-stage"),
            "1"
          );
          await board.locator(".yk-board-tabs button").nth(1).click();
          await board.locator(".yk-board-meta button").click();
          assert.match(await board.locator("[data-me]").innerText(), /#016/);
          await page.keyboard.press("Escape");
        }
        await toggle.click();
        await completed.waitFor({ state: "hidden" });
        await cards.nth(stage - 1).waitFor();
        assert.equal(await cards.count(), stage === 3 ? 10 : stage);
        assert.equal(
          await page
            .locator(".yk-panini-slots .yk-rarity-LR[data-prestige-badges]")
            .count(),
          Number(stage >= 2)
        );
        assert.equal(
          await cards
            .locator(".yk-card-badge")
            .filter({ hasText: "100%" })
            .count(),
          0
        );
        if (stage === 3) {
          assert.deepEqual(
            await cards.evaluateAll(elements =>
              elements
                .map(el =>
                  getComputedStyle(el).getPropertyValue("--pf-accent").trim()
                )
                .sort()
            ),
            [...Array(8).fill("#bd82ff"), "#ff4499", "#ffc248"]
          );
          assert.equal(await cards.locator(".yk-evolved-badge").count(), 10);
        }
        assert.equal(
          await cards
            .locator(".yk-card-name")
            .filter({ hasText: "Luffy" })
            .count(),
          1
        );
        assert.equal(
          await cards.filter({ hasText: "Satoru Gojo" }).count(),
          Number(stage >= 2)
        );
        assert.equal(
          await cards.locator("[data-master]").count(),
          stage === 3 ? 8 : 0
        );
        assert.ok(
          await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)
        );
        if (stage === 3) {
          assert.equal(await action.count(), 0);
          await panel.evaluate(el => el.scrollIntoView({ block: "start" }));
          await snap("master");
          assert.match(
            await panel
              .locator(".yk-prestige-summary .yk-world-rank")
              .innerText(),
            /002/
          );
          await panel.locator(".yk-prestige-summary .yk-world-rank").click();
          await board.locator("table").waitFor();
          const rows = board.locator("tbody tr");
          assert.equal(await rows.count(), 7);
          assert.equal(await rows.locator(".yk-board-avatar img").count(), 7);
          await rows
            .locator(".yk-board-avatar img")
            .evaluateAll(images =>
              Promise.all(images.map(image => image.decode()))
            );
          assert.equal(await rows.locator("[data-pro-badge]").count(), 3);
          assert.equal(
            await rows.nth(2).locator("[data-pro-badge]").count(),
            0
          );
          const badge = rows.first().locator("[data-pro-badge]");
          assert.equal(await badge.getAttribute("data-badge"), "Rubis");
          assert.equal(
            await rows
              .nth(1)
              .locator("[data-pro-badge]")
              .getAttribute("data-badge"),
            "Diamant"
          );
          const popover = board.locator(".yl-pop");
          if (width < 400) {
            await badge.tap();
            await popover.locator(".yl-link").tap();
          } else {
            await badge.hover();
            await popover.waitFor();
            await page.keyboard.press("Escape");
            await popover.waitFor({ state: "hidden" });
            await board.locator("table").waitFor();
            await badge.click();
          }
          const details = page.locator("dialog.yl-modal[open]");
          await details.waitFor();
          assert.equal(
            await panel.locator(".yk-player-binder[open]").count(),
            0
          );
          if (width < 400) await details.locator(".yl-x").tap();
          else await page.keyboard.press("Escape");
          await details.waitFor({ state: "hidden" });
          await board.locator("table").waitFor();
          const avatar = await rows
            .first()
            .locator(".yk-board-avatar img")
            .getAttribute("src");
          assert.match(avatar, /\.gif$/);
          const visit = panel.locator(".yk-player-binder[open]");
          await board.locator(".yk-board-player").first().click();
          await visit.locator(".yk-player-feature").waitFor();
          assert.equal(await visit.locator(".yk-player-feature").count(), 1);
          assert.equal(
            await visit
              .locator(".yk-profile-avatar img")
              .first()
              .getAttribute("src"),
            avatar
          );
          await visit
            .locator(".yk-profile-name-row [data-pro-badge]")
            .waitFor();
          assert.equal(await visit.locator(".yk-player-grid").count(), 0);
          await visit.locator("[data-profile-trade]").waitFor();
          await visit.locator(".yk-profile-like").click();
          assert.equal(
            await visit
              .locator(".yk-profile-like")
              .getAttribute("aria-pressed"),
            "true"
          );
          assert.ok(
            await visit.evaluate(el => el.scrollWidth <= el.clientWidth + 1)
          );
          await visit.locator(".yk-player-feature").last().click();
          await visit
            .locator('.yk-player-zoom[open] [data-master-style="solstice"]')
            .waitFor();
          await page.keyboard.press("Escape");
          await visit.locator(".yk-player-back").click();
          await board.locator("[data-me] .yk-board-player").click();
          await visit.locator(".yk-player-feature").waitFor();
          // On narrow screens the profile's badge can appear right under
          // the pointer. Escape dismisses its tooltip before the profile.
          await page.mouse.move(1, 1);
          await visit.locator(".yl-pop").waitFor({ state: "hidden" });
          assert.match(
            await visit.locator(".yk-player-feature").innerText(),
            /Luffy/i
          );
          await page.keyboard.press("Escape");
          await visit.waitFor({ state: "hidden" });
          await page.keyboard.press("Escape");
          const typography = element => {
            const { fontFamily, fontSize, letterSpacing } =
              getComputedStyle(element);
            return { fontFamily, fontSize, letterSpacing };
          };
          const otherName = cards
            .locator(".yk-card-name")
            .filter({ hasText: "Satoru Gojo" });
          const otherTypography = await otherName.evaluate(typography);
          assert.doesNotMatch(
            (
              await cards
                .locator(".yk-card-name")
                .filter({ hasText: "Luffy" })
                .evaluate(typography)
            ).fontFamily,
            /Orbitron/
          );
          const chooseDiamond = panel.locator(".yk-master-open");
          assert.equal(
            await chooseDiamond.innerText(),
            locale === "fr"
              ? "Choisir ma carte diamant"
              : "Choose my Diamond card"
          );
          await chooseDiamond.click();
          await options.filter({ hasText: "Luffy" }).click();
          assert.equal(await dialog.locator("[data-frame]").count(), 0);
          await dialog.locator('[data-master-style="solstice"]').waitFor();
          await snap("masterCard");
          assert.ok(
            await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)
          );
          await dialog.locator(".yk-prestige-action").click();
          const masterReveal = panel.locator(".yk-frame-reveal[open]");
          await masterReveal
            .locator('.yk-frame-after [data-master-style="solstice"]')
            .waitFor();
          await masterReveal.waitFor({ state: "hidden" });
          const selectedMaster = page.locator(
            '.yk-panini-slots [data-master-style="solstice"]'
          );
          await selectedMaster.waitFor();
          assert.equal(await selectedMaster.count(), 1);
          assert.equal(
            await selectedMaster.getAttribute("data-master-finish"),
            "boreal"
          );
          assert.equal(await cards.locator(".yk-master-stars").count(), 1);
          assert.ok(
            await selectedMaster.evaluate(card => {
              const stars = card.querySelector(".yk-master-stars");
              const shade = card.querySelector(".yk-card-interior");
              const rim = card.querySelector(".yk-card-clip");
              return (
                Number(getComputedStyle(stars).zIndex) >
                Math.max(
                  Number(getComputedStyle(shade, "::after").zIndex),
                  Number(getComputedStyle(rim, "::after").zIndex)
                )
              );
            }),
            "Master flares must remain above the artwork shade and rim"
          );
          const masterName = selectedMaster.locator(".yk-card-name");
          // Only the chosen card switches to the Orbitron metrics.
          assert.deepEqual(
            await otherName.evaluate(typography),
            otherTypography
          );
          const diamondType = await masterName
            .locator("span:first-child")
            .evaluate(typography);
          assert.match(diamondType.fontFamily, /Orbitron/);
          const fontSize = parseFloat(diamondType.fontSize);
          const cardWidth = await selectedMaster.evaluate(el => el.clientWidth);
          assert.ok(Math.abs(fontSize - cardWidth * 0.07) < 0.1);
          assert.ok(
            Math.abs(parseFloat(diamondType.letterSpacing) - fontSize * 0.015) <
              0.001
          );
          assert.equal(await masterName.getAttribute("title"), "Luffy");
          assert.equal(
            await masterName.locator("span:first-child").innerText(),
            "Luffy"
          );
          assert.equal(await masterName.locator(".sr-only").count(), 1);
          assert.match(
            await selectedMaster.locator(".yk-card-name").textContent(),
            locale === "fr"
              ? /Luffy.*\(Carte diamant\)/
              : /Luffy.*\(Diamond card\)/
          );
          assert.equal(await panel.locator(".yk-master-open").count(), 0);
          if ((await toggle.getAttribute("aria-expanded")) === "false")
            await toggle.click();
          assert.equal(await panel.locator(".yk-master-selection").count(), 0);
          await selectedMaster.click();
          const preview = page.locator(".yk-card-detail-modal[open]");
          await preview.locator('[data-master-finish="boreal"]').waitFor();
          await page.keyboard.press("Escape");
          await preview.waitFor({ state: "hidden" });
          // Revisit both earlier ranks after giving the original pick a Master frame.
          await panel.locator(".yk-prestige-summary .yk-world-rank").click();
          await board.locator("table").waitFor();
          for (const index of [0, 1]) {
            await board.locator(".yk-board-tabs button").nth(index).click();
            await board.locator(".yk-board-meta button").click();
            await board.locator("[data-me] .yk-board-player").click();
            const pick = visit.locator(".yk-player-feature");
            await pick.waitFor();
            assert.match(await pick.innerText(), /Luffy/i);
            assert.doesNotMatch(
              await pick.innerText(),
              /Master|Carte diamant|Diamond card/i
            );
            assert.equal(await pick.locator("[data-master-style]").count(), 0);
            await visit.locator(".yk-profile-showcase-card").first().waitFor();
            await visit.locator(".yk-profile-favorite-grid").waitFor();
            await pick.click();
            const zoomed = visit.locator(".yk-player-zoom[open]");
            await zoomed.waitFor();
            assert.equal(
              await zoomed.locator("[data-master-style]").count(),
              0
            );
            await page.keyboard.press("Escape");
            await visit.locator(".yk-player-back").click();
          }
          await page.keyboard.press("Escape");
          await page.locator(".yk-collection-tabs button").first().click();
          const collection = page.locator(
            ".yk-collection-grid .yk-card[data-prestige]"
          );
          await collection.nth(2).waitFor();
          assert.equal(await collection.count(), 10);
          await page
            .locator('.yk-collection-grid [data-master-style="solstice"]')
            .waitFor();
        }
      }
      assert.deepEqual(errors, []);
      console.log(locale, width, zoom, "ok");
      await page.close();
    }
  }
  // Only short K-pop groups with a required LR bypass the usual mixed-binder rule.
  for (const [mode, license, id, count, width] of [
    ["blackpink", "BLACKPINK", 3, 5, 1440],
    ["prestige-no-lr", "Prestige", 1, 2, 375]
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 880 } });
    page.setDefaultTimeout(15000);
    await page
      .context()
      .addCookies([
        { name: "yokkai_locale", value: "v1:manual:fr:seen", url: origin }
      ]);
    const url =
      origin +
      "/design-system/binders-preview?mode=" +
      mode +
      "&view=binders&binder=series:10000000-0000-4000-8000-00000000000" +
      id +
      "&name=" +
      license +
      "&stage=all-infinity";
    await page.goto(url, { timeout: 90000, waitUntil: "domcontentloaded" });
    const panel = page.locator(".yk-prestige"),
      action = panel.locator(".yk-prestige-head button"),
      dialog = page.locator("dialog.yk-prestige-modal[open]"),
      options = dialog.locator(".yk-prestige-options button"),
      recap = panel.locator(".yk-rank-recap[open]");
    await action.waitFor();
    const stages = mode === "blackpink" ? 3 : 1;
    assert.equal(await panel.locator("li").count(), stages);
    if (mode === "blackpink")
      assert.match(
        await panel.locator("ol").textContent(),
        /1\s?000 Karas.*1\s?500 Karas/s
      );
    await action.click();
    await dialog.waitFor();
    await options.first().waitFor();
    assert.equal(await options.count(), count);
    await options.first().click();
    await dialog.locator(".yk-prestige-action").click();
    await recap.waitFor();
    assert.doesNotMatch(await recap.innerText(), /Master|Best BLINK/);
    assert.ok(await recap.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await recap.locator(".yk-world-rank").click();
    const board = panel.locator(".yk-stage-board[open]");
    await board.locator("table").waitFor();
    assert.equal(await board.locator(".yk-board-tabs button").count(), stages);
    assert.equal(
      await board.locator(".yk-board-content").getAttribute("data-stage"),
      "1"
    );
    await page.keyboard.press("Escape");
    await board.waitFor({ state: "hidden" });
    await recap.locator(".yk-button").click();
    assert.equal(await action.count(), Number(stages === 3));
    assert.equal(await panel.locator(".yk-master-open").count(), 0);
    console.log(mode, "ok");
    await page.close();
  }
} finally {
  await browser.close();
}
