// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Evaluated by playwright-cli run-code.
async function checkMarketNavigation(page) {
  const origin = "http://127.0.0.1:3118";
  const failures = [];
  page.on("pageerror", error => failures.push(error.message));
  const results = [];
  for (const locale of ["fr", "en"]) {
    await page.context().addCookies([
      {
        name: "yokkai_locale",
        value: `v1:manual:${locale}:seen`,
        url: origin
      }
    ]);
    await page.goto(origin + "/market?view=browse");
    const labels =
      locale === "fr"
        ? ["Enchères", "Demandes", "Mes enchères", "Mes demandes"]
        : ["Auctions", "Requests", "My auctions", "My requests"];
    const nav = page.locator(".yk-market-navigation");
    await nav.getByRole("link", { name: labels[0], exact: true }).waitFor();
    if ((await nav.count()) !== 1)
      throw new Error("Market must have one navigation");
    const actual = await nav.locator("a").allTextContents();
    if (JSON.stringify(actual.map(s => s.trim())) !== JSON.stringify(labels))
      throw new Error(JSON.stringify(actual));
    for (const index of [1, 2, 3, 0]) {
      await nav.getByRole("link", { name: labels[index], exact: true }).click();
      await nav
        .locator('a[aria-current="page"]')
        .filter({ hasText: labels[index] })
        .waitFor();
      if ((await nav.locator('a[aria-current="page"]').count()) !== 1)
        throw new Error("Exactly one current view");
      if (index === 1 || index === 3) {
        const content = page.locator(".yk-market-requests");
        await content.locator(".yk-request-list > li").first().waitFor();
        if (
          index === 3 &&
          (await content
            .getByRole("button", { name: /^(Vendre pour|Sell for)/ })
            .count()) > 0
        )
          throw new Error("My requests includes another buyer");
      } else if (index === 2) {
        await page
          .locator(".yk-market-sidebar")
          .getByText(locale === "fr" ? "Statut" : "Status", { exact: true })
          .waitFor();
      } else {
        await page.locator("[data-market-auction]").first().waitFor();
      }
      await page.reload();
      await nav
        .locator('a[aria-current="page"]')
        .filter({ hasText: labels[index] })
        .waitFor();
    }
    for (const path of ["/market?view=browse", "/market/requests"]) {
      await page.goto(origin + path);
      const tiles = page.locator(
        path.includes("requests")
          ? ".yk-request-list > li"
          : "[data-market-auction]"
      );
      await tiles.first().waitFor();
      const arts = tiles.locator(".yk-card-shell img");
      if ((await arts.count()) < 8) throw new Error("Card visuals are missing");
      if (path.includes("requests")) {
        const authors = tiles.locator(".yk-request-buyer");
        if ((await authors.count()) !== (await tiles.count()))
          throw new Error("Each request must show its author");
        const sellable = tiles.filter({
          has: page.getByRole("button", { name: /^(Vendre pour|Sell for)/ })
        });
        if (
          (await sellable.locator(".yk-market-owned").count()) !==
          (await sellable.count())
        )
          throw new Error(
            "Each sellable request must show the ownership badge"
          );
        await sellable
          .first()
          .getByText(
            locale === "fr" ? "Vous possédez la carte" : "You own this card",
            { exact: true }
          )
          .waitFor();
        const styled = authors.filter({ hasText: "AcheteurLocal" }).first();
        await styled.locator('[data-name-effect="neon"]').waitFor();
        await styled.locator('[data-avatar-frame="bloodmoon"]').waitFor();
        if ((await styled.getAttribute("href")) !== "/profile/AcheteurLocal")
          throw new Error("Author must link to their profile");
        const avatar = styled.getByRole("img", {
          name: "AcheteurLocal",
          exact: true
        });
        const src = await avatar.getAttribute("src");
        if (!src.endsWith(".gif") || src.includes("/_next/image"))
          throw new Error("Animated avatar must use its original URL");
        const response = await page.request.get(src);
        if (
          !response.ok() ||
          !(await response.body()).subarray(0, 3).equals(Buffer.from("GIF"))
        )
          throw new Error("Real local animated avatar failed to load");
        const basic = authors.filter({ hasText: "YumeLocal" }).first();
        await basic.waitFor();
        if (await basic.locator('[data-pro-badge="true"]').count())
          throw new Error("Basic author must retain their normal identity");
      }
      for (const width of [320, 375, 540, 768, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: 1000 });
        const size = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          client: document.documentElement.clientWidth
        }));
        if (size.scroll > size.client)
          throw new Error(
            `${locale} ${path} ${width}px overflow ${JSON.stringify(size)}`
          );
        const title = page.getByRole("heading", {
          name: locale === "fr" ? "Marché" : "Market",
          exact: true
        });
        const titleRect = await title.boundingBox(),
          navRect = await nav.boundingBox();
        if (titleRect.y + titleRect.height > navRect.y + 1)
          throw new Error("Market navigation must follow the title");
        if (width === 320 || width === 1440) {
          await page.screenshot({
            path: `.playwright-cli/market-${path.includes("requests") ? "requests" : "auctions"}-${locale}-${width}.png`,
            fullPage: true
          });
        }
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.evaluate(() => {
        document.documentElement.style.zoom = "2";
      });
      const zoom = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth
      }));
      if (zoom.scroll > zoom.client) throw new Error("200% zoom overflow");
      await page.evaluate(() => {
        document.documentElement.style.zoom = "";
      });
      results.push(
        `${locale} ${path}: card visuals, title then shared tabs, seven widths and 200% CSS zoom passed`
      );
    }
    await page.goto(origin + "/market/requests");
    await page.setViewportSize({ width: 320, height: 900 });
    await page.locator(".yk-mobile-filter-trigger").click();
    const filters = page.locator("#request-filters");
    await filters
      .getByRole("searchbox", {
        name: locale === "fr" ? "Rechercher une demande" : "Search requests"
      })
      .fill("Hisoka");
    await filters
      .getByRole("button", {
        name: locale === "fr" ? "Fermer les filtres" : "Close filters",
        exact: true
      })
      .click();
    await page
      .locator(".yk-request-list > li")
      .filter({ hasNotText: "HISOKA" })
      .waitFor({ state: "hidden" });
    const sale = page
      .locator(".yk-request-list")
      .getByRole("button", { name: /^(Vendre pour|Sell for)/ })
      .first();
    await sale.click();
    const dialog = page.getByRole("dialog", {
      name:
        locale === "fr"
          ? "Confirmer la vente immédiate"
          : "Confirm immediate sale"
    });
    await dialog.waitFor();
    await dialog.getByRole("combobox").waitFor();
    await dialog
      .getByText(
        locale === "fr"
          ? "Tu recevras 8 000 Karas (sans frais de marché)."
          : "You will receive 8,000 Karas (no market fees).",
        { exact: true }
      )
      .waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    results.push(
      `${locale}: mobile filters and real sale confirmation accessible`
    );
  }
  if (failures.length) throw new Error(failures.join("\n"));
  await page
    .context()
    .addCookies([
      { name: "yokkai_locale", value: "v1:manual:fr:seen", url: origin }
    ]);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(origin + "/market/requests");
  return results;
}
