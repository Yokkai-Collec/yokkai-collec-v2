// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Evaluated by playwright-cli run-code.
async function checkRequestBinders(page) {
  const origin = "http://127.0.0.1:3118";
  const results = [];
  const read = name =>
    page.waitForResponse(
      response =>
        response.url().endsWith("/" + name) &&
        response.request().method() === "POST"
    );
  for (const locale of ["en", "fr"]) {
    await page.context().addCookies([
      {
        name: "yokkai_locale",
        value: `v1:manual:${locale}:seen`,
        url: origin
      }
    ]);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(origin + "/market/requests");
    const listRead = read("get_panini_albums_page"),
      coverRead = read("get_collection_cover_assets");
    const create =
      locale === "fr"
        ? "Faire une demande d’achat immédiat"
        : "Place an instant buy request";
    await page
      .locator("#request-filters")
      .getByRole("button", { name: create, exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: create, exact: true });
    const picker = dialog.locator(".yk-request-binder-picker");
    await picker.locator(".yk-panini-album-open").first().waitFor();
    const albums = await (await listRead).json(),
      { images: covers = {}, frames = {} } = await (await coverRead).json();
    const expected = albums.items.map(item => item.binderKey ?? item.license);
    const actual = await picker
      .locator("[data-binder-key]")
      .evaluateAll(items => items.map(item => item.dataset.binderKey));
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      throw new Error(
        "Binder order must exactly match the collection's paginated server order"
      );
    for (let index = 0; index < albums.items.length; index++) {
      const item = albums.items[index],
        key = expected[index],
        tile = picker.locator("[data-binder-key]").nth(index);
      const image = covers[key] ?? item.image,
        frame = frames[key] ?? item.coverFrame;
      const img = tile.locator(".yk-binder-cover img");
      if (image && (await img.getAttribute("src")) !== image)
        throw new Error("Player cover was replaced by default artwork");
      if (frame && image) {
        const style = await img.evaluate(element => ({
          position: element.style.objectPosition,
          transform: element.style.transform
        }));
        if (
          style.position !== `${frame.x}% ${frame.y}%` ||
          !style.transform.includes(`scale(${frame.zoom})`) ||
          !style.transform.includes(`rotate(${frame.rotation ?? 0}deg)`)
        )
          throw new Error("Player cover crop/zoom/rotation lost");
      }
      if (
        (await tile
          .locator(".yk-panini-favorite")
          .getAttribute("aria-pressed")) !== String(item.favorite)
      )
        throw new Error(
          "Favorite stars must reflect the collection preferences"
        );
    }
    for (const width of [320, 375, 393, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const size = await dialog.evaluate(element => ({
        scroll: element.scrollWidth,
        client: element.clientWidth
      }));
      if (size.scroll > size.client)
        throw new Error(`Binder picker overflow at ${width}px`);
      const tileDisplay = await picker
        .locator(".yk-panini-album-open")
        .first()
        .evaluate(element => getComputedStyle(element).display);
      const coverWidth = (
        await picker.locator(".yk-binder-cover").first().boundingBox()
      ).width;
      if (tileDisplay !== "grid" || coverWidth < 100)
        throw new Error(
          "Request binders must use the exact collection tile layout and cover sizing"
        );
      await dialog.evaluate(element => (element.scrollTop = 0));
      if (width === 393 || width === 1440) {
        await dialog.evaluate(async element => {
          await Promise.all(
            element
              .getAnimations()
              .filter(
                animation =>
                  animation.effect.getTiming().iterations !== Infinity
              )
              .map(animation => animation.finished.catch(() => {}))
          );
        });
        await page.screenshot({
          path: `.playwright-cli/request-binders-${locale}-${width}.png`
        });
      }
    }
    await picker.getByRole("searchbox").fill("Christmas");
    await picker
      .locator('[data-binder-key="Christmas"] .yk-panini-album-open')
      .click();
    await dialog.locator(".yk-request-choice").first().waitFor();
    if (await dialog.locator(".yk-panini-missing-card").count())
      throw new Error("Owned Christmas cards must remain in color");
    await dialog
      .getByRole("button", {
        name: locale === "fr" ? "Retour aux classeurs" : "Back to binders",
        exact: true
      })
      .click();
    await picker.getByRole("searchbox").fill("Hunter x Hunter");
    await picker
      .locator('[data-binder-key="Hunter x Hunter"] .yk-panini-album-open')
      .click();
    const missingFilter = dialog.getByRole("checkbox", {
      name:
        locale === "fr" ? "Cartes que je ne possède pas" : "Cards I don't own",
      exact: true
    });
    // The local Hunter binder has 190 missing cards, but none with an unlocked seller.
    await dialog.locator(".yk-request-choice").first().waitFor();
    if ((await dialog.locator(".yk-request-choice").count()) !== 1)
      throw new Error(
        "Only the eligible owned edition should remain in Hunter x Hunter"
      );
    await missingFilter.check();
    await dialog
      .locator(".yk-request-choice")
      .first()
      .waitFor({ state: "detached" });
    if (await dialog.locator(".yk-request-select-matching button").isEnabled())
      throw new Error("No eligible missing cards in Hunter x Hunter");
    await missingFilter.uncheck();
    await dialog.locator(".yk-request-header-back").click();
    await picker.getByRole("searchbox").fill("Classeur test local");
    await picker
      .locator('[data-binder-key="Classeur test local"] .yk-panini-album-open')
      .click();
    const missingArt = dialog.locator(".yk-panini-missing-card").first();
    await missingArt.waitFor();
    if (
      !/grayscale\(1\)/.test(
        await missingArt.evaluate(element => getComputedStyle(element).filter)
      )
    )
      throw new Error("Missing cards must use the collection's gray style");
    const missingRead = page.waitForResponse(
      response =>
        response.url().endsWith("/get_market_request_binder_cards_page") &&
        response.request().method() === "POST" &&
        response.request().postDataJSON().p_missing === true
    );
    await missingFilter.check();
    const response = await missingRead,
      data = await response.json();
    if (
      data.total !== 10 ||
      response.request().postDataJSON().p_binder !== "Classeur test local"
    )
      throw new Error(
        "Missing-card filter must stay inside the exact selected binder: " +
          JSON.stringify({
            total: data.total,
            args: response.request().postDataJSON()
          })
      );
    const select = dialog.getByRole("button", {
      name:
        locale === "fr"
          ? "Tout sélectionner selon les filtres (10)"
          : "Select all matching cards (10)",
      exact: true
    });
    await select.click();
    await dialog
      .locator(".yk-request-selection-bar")
      .getByRole("status")
      .filter({ hasText: "10" })
      .waitFor();
    await dialog
      .getByRole("button", {
        name: locale === "fr" ? "Définir les prix" : "Set prices",
        exact: true
      })
      .click();
    await dialog
      .getByRole("textbox", {
        name:
          locale === "fr" ? "Prix commun en Karas" : "Common price in Karas",
        exact: true
      })
      .fill("100");
    await dialog
      .getByRole("button", {
        name:
          locale === "fr"
            ? "Appliquer à tout le lot"
            : "Apply to the whole batch",
        exact: true
      })
      .click();
    if (
      Number(
        (await dialog.locator(".yk-request-total").innerText()).replace(
          /\D/g,
          ""
        )
      ) !== 1000
    )
      throw new Error("Whole binder reserve total wrong");
    const remove = dialog
      .getByRole("button", {
        name: locale === "fr" ? /^Retirer / : /^Remove /
      })
      .first();
    await remove.focus();
    await page.keyboard.press("Enter");
    if (
      Number(
        (await dialog.locator(".yk-request-total").innerText()).replace(
          /\D/g,
          ""
        )
      ) !== 900
    )
      throw new Error(
        "Removing a card with the keyboard must update the reserve total"
      );
    await page.keyboard.press("Escape");
    results.push(
      `${locale}: collection server order, player covers/frames/stars, six widths, owned colors, missing gray and 190 unavailable cards excluded, 10 eligible missing cards selected passed; no financial writes`
    );
  }
  await page
    .context()
    .addCookies([
      { name: "yokkai_locale", value: "v1:manual:fr:seen", url: origin }
    ]);
  await page.goto(origin + "/market/requests");
  await page
    .locator("#request-filters")
    .getByRole("button", {
      name: "Faire une demande d’achat immédiat",
      exact: true
    })
    .click();
  await page
    .locator("dialog[open] .yk-request-binder-picker .yk-panini-album-open")
    .first()
    .waitFor();
  return results;
}
