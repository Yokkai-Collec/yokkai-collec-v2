// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Evaluated by playwright-cli run-code.
async function checkRequestPicker(page) {
  const origin = "http://127.0.0.1:3118";
  const results = [];
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const locale of ["fr", "en"]) {
    await page.context().addCookies([
      {
        name: "yokkai_locale",
        value: `v1:manual:${locale}:seen`,
        url: origin
      }
    ]);
    for (const width of [320, 375, 393, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(origin + "/market/requests");
      if (width <= 760) await page.locator(".yk-mobile-filter-trigger").click();
      await page
        .locator("#request-filters")
        .getByRole("button", {
          name:
            locale === "fr"
              ? "Faire une demande d’achat immédiat"
              : "Place an instant buy request",
          exact: true
        })
        .click();
      const dialog = page.getByRole("dialog", {
        name:
          locale === "fr"
            ? "Faire une demande d’achat immédiat"
            : "Place an instant buy request",
        exact: true
      });
      const cards = dialog.locator(".yk-catalogue-card");
      const binders = dialog.locator(".yk-request-binder-picker");
      await binders.locator(".yk-panini-album-open").first().waitFor();
      if (await cards.count())
        throw new Error(
          "Creation must start with binders, not the global catalogue"
        );
      await binders.getByRole("searchbox").fill("Christmas");
      await binders
        .getByRole("button", {
          name:
            locale === "fr"
              ? "Ouvrir le classeur Christmas"
              : "Open binder Christmas",
          exact: true
        })
        .click();
      await cards.first().waitFor();
      await dialog.evaluate(async element => {
        await Promise.all(
          element
            .getAnimations()
            .map(animation => animation.finished.catch(() => {}))
        );
      });
      await dialog
        .locator(".yk-catalogue-total")
        .getByText(locale === "fr" ? "10 cartes" : "10 cards", { exact: true })
        .waitFor();
      if (!(await cards.count()))
        throw new Error("Real catalogue cards must appear without typing");
      const catalogueFilters = dialog.locator("#catalogue-filters");
      if (width <= 760)
        await dialog.locator(".yk-mobile-filter-trigger").click();
      if (await catalogueFilters.getByRole("searchbox").inputValue())
        throw new Error("Search must be optional");
      const rarity = catalogueFilters.locator("details").filter({
        has: page
          .locator("summary")
          .filter({ hasText: locale === "fr" ? "Rareté" : "Rarity" })
      });
      if ((await rarity.getAttribute("open")) === null)
        await rarity.locator("summary").click();
      await rarity.getByRole("button", { name: "LR", exact: true }).click();
      await page.waitForFunction(() => {
        const cards = [
          ...document.querySelectorAll("dialog[open] .yk-catalogue-card")
        ];
        return (
          cards.length > 0 &&
          cards.every(card => card.getAttribute("aria-label").endsWith("LR"))
        );
      });
      const category = catalogueFilters.locator("details").filter({
        has: page
          .locator("summary")
          .filter({ hasText: locale === "fr" ? "Catégorie" : "Category" })
      });
      if ((await category.getAttribute("open")) === null)
        await category.locator("summary").click();
      await category
        .getByRole("button", { name: "COMICS", exact: true })
        .click();
      await cards
        .filter({ has: page.getByText(/^Batman \(Christmas\)$/i) })
        .waitFor();
      await rarity.getByRole("button", { name: "LR", exact: true }).click();
      await rarity.getByRole("button", { name: "SSR", exact: true }).click();
      await dialog
        .getByText(
          locale === "fr"
            ? "Aucune carte ne correspond à ces filtres."
            : "No cards match these filters.",
          { exact: true }
        )
        .waitFor();
      await catalogueFilters
        .getByRole("button", {
          name: locale === "fr" ? "Réinitialiser les filtres" : "Reset filters",
          exact: true
        })
        .click();
      await cards
        .filter({ has: page.getByText(/^Hisoka \(Christmas\)$/i) })
        .waitFor();
      if (width <= 760)
        await catalogueFilters
          .getByRole("button", {
            name: locale === "fr" ? "Fermer les filtres" : "Close filters",
            exact: true
          })
          .click();
      const dimensions = await dialog.evaluate(element => ({
        scroll: element.scrollWidth,
        client: element.clientWidth,
        width: element.getBoundingClientRect().width
      }));
      if (dimensions.scroll > dimensions.client || dimensions.width > width)
        throw new Error(`Picker overflow at ${width}px`);
      await page.screenshot({
        path: `.playwright-cli/request-picker-${locale}-${width}.png`
      });
      const choice = cards.filter({
        has: page.getByText(/^Hisoka \(Christmas\)$/i)
      });
      // The exact catalogue id and visible edition are preserved through selection.
      await choice.click();
      const another = cards.filter({
        has: page.getByText(/^Nezuko Kamado \(Christmas\)$/i)
      });
      await another.click();
      if (
        (await choice.getAttribute("aria-pressed")) !== "true" ||
        (await another.getAttribute("aria-pressed")) !== "true"
      )
        throw new Error("Selected cards must remain checked in the catalogue");
      const toolbar = dialog.locator(".yk-request-selection-bar");
      await toolbar
        .getByRole("button", {
          name: locale === "fr" ? "Définir les prix" : "Set prices",
          exact: true
        })
        .click();
      const inputs = dialog.locator(".yk-request-individual-price input");
      if ((await inputs.count()) !== 2)
        throw new Error("Two selected cards require two prices");
      await inputs.nth(0).fill("8000");
      await inputs.nth(1).fill("5500");
      if (
        !/13[\s ,]?500/.test(
          await dialog.locator(".yk-request-total").innerText()
        )
      )
        throw new Error("Incorrect bulk reserve total");
      await dialog.locator(".yk-request-sale-art img").first().waitFor();
      await page.screenshot({
        path: `.playwright-cli/request-price-${locale}-${width}.png`
      });
      await dialog
        .getByRole("button", {
          name: locale === "fr" ? "Modifier la sélection" : "Edit selection",
          exact: true
        })
        .click();
      await cards.first().waitFor();
      if ((await choice.getAttribute("aria-pressed")) !== "true")
        throw new Error("Returning to the catalogue must retain the selection");
      await dialog
        .getByRole("button", {
          name: locale === "fr" ? "Retour aux classeurs" : "Back to binders",
          exact: true
        })
        .click();
      await binders.getByRole("searchbox").fill("Christmas");
      await binders
        .getByRole("button", {
          name:
            locale === "fr"
              ? "Ouvrir le classeur Christmas"
              : "Open binder Christmas",
          exact: true
        })
        .click();
      await choice.waitFor();
      if ((await choice.getAttribute("aria-pressed")) !== "true")
        throw new Error(
          "Changing binders must retain the request selection and prices"
        );
      await dialog
        .locator(".yk-request-selection-bar")
        .getByRole("button", {
          name: locale === "fr" ? "Vider la sélection" : "Clear selection",
          exact: true
        })
        .click();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      results.push(
        `${locale} ${width}px: binder first, exact Christmas membership, catalogue filters, bulk selection, exact editions, individual prices, total, selection retention across binder navigation and Escape passed; no financial writes`
      );
    }
  }
  if (errors.length) throw new Error(errors.join("\n"));
  await page
    .context()
    .addCookies([
      { name: "yokkai_locale", value: "v1:manual:fr:seen", url: origin }
    ]);
  await page.setViewportSize({ width: 1440, height: 1000 });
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
