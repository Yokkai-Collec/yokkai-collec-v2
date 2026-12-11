// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Evaluated by playwright-cli run-code.
async function checkSharedMarketFilters(page) {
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
    await page.setViewportSize({ width: 1440, height: 1000 });
    let auctionMarkup;
    for (const path of ["/market?view=browse", "/market/requests"]) {
      await page.goto(origin + path);
      const panel = page.locator(
        path.includes("requests") ? "#request-filters" : "#market-filters"
      );
      await panel.getByRole("searchbox").waitFor();
      const resetButton = panel.locator(".yk-filter-reset");
      if (await resetButton.isEnabled()) await resetButton.click();
      await page.waitForFunction(
        selector =>
          document.querySelector(selector + " .yk-filter-reset")?.disabled,
        path.includes("requests") ? "#request-filters" : "#market-filters"
      );
      const common = await panel.evaluate(element =>
        [".yk-sidebar-mobile-head", ".yk-filter-reset", ".yk-filter-search"]
          .map(selector => element.querySelector(selector).cloneNode(true))
          .map(clone => {
            for (const node of [clone, ...clone.querySelectorAll("*")]) {
              const attributes = [...node.attributes].sort((a, b) =>
                a.name.localeCompare(b.name)
              );
              for (const attribute of attributes)
                node.removeAttribute(attribute.name);
              for (const attribute of attributes)
                node.setAttribute(attribute.name, attribute.value);
            }
            return clone.outerHTML
              .replaceAll("market-query", "query")
              .replaceAll("request-query", "query");
          })
          .join("")
      );
      if (path.includes("requests")) {
        if (common !== auctionMarkup)
          throw new Error(
            "Auctions and requests must use identical reset/search/mobile-header markup"
          );
        const extras = panel.locator(".yk-request-extras");
        await extras
          .getByRole("checkbox", {
            name: locale === "fr" ? "Cartes que je possède" : "Cards I own",
            exact: true
          })
          .waitFor();
        const rect = await extras.boundingBox();
        const sort = await panel
          .getByRole("group", {
            name: locale === "fr" ? "Trier par" : "Sort by",
            exact: true
          })
          .boundingBox();
        if (rect.y + rect.height > sort.y + 1)
          throw new Error("All three request controls must precede Sort by");
      } else auctionMarkup = common;
      const rarity = panel.locator("details.yk-filter-section").filter({
        has: page
          .locator("summary")
          .filter({ hasText: locale === "fr" ? "Rareté" : "Rarity" })
      });
      if ((await rarity.locator(".yk-rarity-chip").count()) !== 5)
        throw new Error("Both markets need the same five rarity chips");
    }
    const panel = page.locator("#request-filters");
    const openSection = async title => {
      const section = panel
        .locator("details.yk-filter-section")
        .filter({ has: page.locator("summary").filter({ hasText: title }) });
      if ((await section.getAttribute("open")) === null)
        await section.locator("summary").click();
      return section;
    };
    const rarity = await openSection(locale === "fr" ? "Rareté" : "Rarity");
    const category = await openSection(
      locale === "fr" ? "Catégorie" : "Category"
    );
    const filter = async (action, verify) => {
      const response = page.waitForResponse(
        response =>
          response.url().endsWith("/browse_market_requests") &&
          response.request().method() === "POST" &&
          verify(response.request().postDataJSON())
      );
      await action();
      const data = await (await response).json();
      await page.waitForFunction(
        count =>
          document.querySelectorAll(".yk-request-list > li").length === count,
        data.items.length
      );
      return data;
    };
    const ssr = await filter(
      () => rarity.getByRole("button", { name: "SSR", exact: true }).click(),
      args => args.p_rarity === "SSR"
    );
    if (!ssr.items.length || ssr.items.some(item => item.card.rarity !== "SSR"))
      throw new Error("SSR filter failed");
    const multiple = await filter(
      () => rarity.getByRole("button", { name: "LR", exact: true }).click(),
      args => args.p_rarity?.startsWith("[")
    );
    if (
      !multiple.items.some(item => item.card.rarity === "LR") ||
      !multiple.items.some(item => item.card.rarity === "SSR")
    )
      throw new Error("Multi-rarity filter failed");
    const comics = await filter(
      () =>
        category.getByRole("button", { name: "COMICS", exact: true }).click(),
      args => args.p_category === "COMICS"
    );
    if (
      !comics.items.length ||
      comics.items.some(item => item.card.category !== "COMICS")
    )
      throw new Error("Category filter failed");
    const empty = await filter(
      () => rarity.getByRole("button", { name: "LR", exact: true }).click(),
      args => args.p_rarity === "SSR" && args.p_category === "COMICS"
    );
    if (empty.items.length || !empty.categories.includes("ANIME/MANGA"))
      throw new Error("Combined filters or unfiltered category choices failed");
    const reset = await filter(
      () =>
        panel
          .getByRole("button", {
            name:
              locale === "fr" ? "Réinitialiser les filtres" : "Reset filters",
            exact: true
          })
          .click(),
      args => !args.p_rarity && !args.p_category && args.p_sort === "desc"
    );
    if (reset.items.length < 8)
      throw new Error("Reset failed to restore real local requests");
    const ascending = await filter(
      () =>
        panel
          .getByRole("button", {
            name: locale === "fr" ? "Prix croissant" : "Price: low to high",
            exact: true
          })
          .click(),
      args => args.p_sort === "asc"
    );
    if (
      ascending.items.some(
        (item, index) =>
          index > 0 && item.price < ascending.items[index - 1].price
      )
    )
      throw new Error("Server price sort failed");
    await filter(
      () =>
        panel
          .getByRole("button", {
            name:
              locale === "fr" ? "Réinitialiser les filtres" : "Reset filters",
            exact: true
          })
          .click(),
      args => args.p_sort === "desc"
    );
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      if (width <= 760) await page.locator(".yk-mobile-filter-trigger").click();
      await panel.evaluate(async element => {
        await Promise.all(
          element
            .getAnimations()
            .map(animation => animation.finished.catch(() => {}))
        );
      });
      const dimensions = await panel.evaluate(element => ({
        scroll: element.scrollWidth,
        client: element.clientWidth,
        x: element.getBoundingClientRect().x
      }));
      if (dimensions.scroll > dimensions.client || dimensions.x < -1)
        throw new Error(`Filter panel clipped at ${width}px`);
      await page.screenshot({
        path: `.playwright-cli/shared-request-filters-${locale}-${width}.png`,
        fullPage: width > 760
      });
      if (width <= 760) {
        await panel.getByRole("searchbox").focus();
        await page.keyboard.press("Escape");
        if (
          await panel
            .getAttribute("class")
            .then(value => value.includes("yk-sidebar-open"))
        )
          throw new Error("Escape must close the shared mobile drawer");
      }
    }
    results.push(
      `${locale}: identical auction/request filter panel, request controls above sorting, rarity/category combinations, price sorting, reset, five widths and mobile Escape passed`
    );
  }
  if (errors.length) throw new Error(errors.join("\n"));
  await page
    .context()
    .addCookies([
      { name: "yokkai_locale", value: "v1:manual:fr:seen", url: origin }
    ]);
  await page.goto(origin + "/market/requests");
  return results;
}
