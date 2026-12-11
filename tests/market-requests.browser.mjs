// eslint-disable-next-line @typescript-eslint/no-unused-vars -- The Playwright CLI evaluates this function as an expression.
async function marketRequestsBrowser(page) {
  const origin = "http://127.0.0.1:3118";
  const outputs = ".playwright-cli";
  const card = {
    id: "card-christmas",
    name: "Hisoka (Christmas)",
    rarity: "SSR",
    category: "Anime",
    anime: "Hunter x Hunter",
    image: "/assets/events/christmas/cards/hisoka.jpg",
    shiny: false,
    isEvolved: false
  };
  const make = () => ({
    id: "request-open",
    buyerId: "buyer",
    buyer: {
      pseudo: "StyledBuyer",
      avatarUrl: "/assets/premium-examples/gojo-custom.gif",
      profileStyle: {
        active: true,
        style: { effect: "neon", font: "gothic", avatarFrame: "bloodmoon" }
      }
    },
    mine: false,
    price: 8000,
    net: 8000,
    status: "open",
    refundPending: false,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
    saleId: null,
    card,
    copies: [
      { id: "copy-1", obtainedAt: "2026-01-01T10:00:00Z" },
      { id: "copy-2", obtainedAt: "2026-01-02T10:00:00Z" }
    ]
  });
  let items = [make()],
    enabled = false,
    filledCopy = "",
    createdPrice = 0,
    createdCard = "",
    createdBatch = [],
    batchAttempts = 0,
    failBatch = false,
    failedBatch;
  // Use the seeded local account so Next prefetches keep a valid server session.
  await page.unrouteAll({ behavior: "wait" });
  await page.context().clearCookies();
  await page
    .context()
    .addCookies([
      { name: "yokkai_locale", value: "v1:manual:fr:seen", url: origin }
    ]);
  await page.goto(origin + "/login");
  await page.locator("#email").fill("marche-local@example.com");
  await page.locator('input[name="password"]').fill("YokkaiLocal!2026");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await page.waitForURL(url => !url.pathname.startsWith("/login"));
  const authCookie = (await page.context().cookies(origin))
    .filter(cookie => cookie.name.startsWith("sb-127-auth-token"))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(cookie => cookie.value)
    .join("");
  const { user } = JSON.parse(
    Buffer.from(authCookie.replace(/^base64-/, ""), "base64url").toString()
  );
  if (!user?.id) throw new Error("Seeded local authentication required");
  await page.addInitScript(user => {
    localStorage.setItem("yokkai-referral-reminder-dismissed:" + user.id, "1");
  }, user);
  await page.routeWebSocket(/ws:\/\/127\.0\.0\.1:(?:47921|47321)\//, () => {});
  await page.route(origin + "/api/pro/benefits", route =>
    route.fulfill({ json: { active: false } })
  );
  await page.route(/http:\/\/127\.0\.0\.1:(?:47921|47321)\//, async route => {
    const request = route.request(),
      name = request.url().split("/").pop().split("?")[0];
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,OPTIONS"
    };
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    const args = request.postDataJSON() || {};
    let value;
    if (name === "get_market_counts") {
      value = {
        auctions: 12,
        requests: items.filter(r => r.status === "open").length
      };
    } else if (name === "browse_market_requests") {
      value = {
        notificationsEnabled: enabled,
        items: items.filter(
          r =>
            (args.p_mine ? r.mine : r.status === "open") &&
            (!args.p_query ||
              r.card.name.toLowerCase().includes(args.p_query.toLowerCase())) &&
            (!args.p_owned || r.copies.length > 0)
        )
      };
    } else if (name === "fill_market_request") {
      filledCopy = args.p_copy_id;
      const r = items.find(r => r.id === args.p_id);
      r.status = "filled";
      r.saleId = "sale-complete";
      value = { status: "filled", saleId: r.saleId };
    } else if (name === "create_market_requests") {
      batchAttempts++;
      if (failBatch) {
        failedBatch = args.p_requests;
        return route.fulfill({
          status: 400,
          json: { code: "P0001", message: "INSUFFICIENT_KARAS" },
          headers
        });
      }
      createdBatch = args.p_requests;
      createdPrice = createdBatch[0].price;
      createdCard = createdBatch[0].card_id;
      items.push(
        ...createdBatch.map((draft, index) => ({
          ...make(),
          id: `request-created-${index}`,
          mine: true,
          price: draft.price,
          net: draft.price,
          copies: []
        }))
      );
      value = createdBatch.map((_, index) => `request-created-${index}`);
    } else if (name === "cancel_market_request") {
      items.find(r => r.id === args.p_id).status = "cancelled";
      value = "cancelled";
    } else if (name === "set_market_request_notifications") {
      enabled = args.p_enabled;
      value = enabled;
    } else if (name === "get_catalogue_cards_page")
      value = {
        items: args.p_query === "nothing-here" ? [] : [card],
        total: args.p_query === "nothing-here" ? 0 : 1
      };
    else if (name === "cards") {
      const offset = Number(
        new URL(request.url()).searchParams.get("offset") ?? 0
      );
      headers["access-control-expose-headers"] = "content-range";
      headers["content-range"] = offset ? "24-24/25" : "0-23/25";
      value = Array.from({ length: offset ? 1 : 24 }, (_, index) => ({
        id: offset ? "card-classic" : index ? `card-${index}` : card.id,
        nom: offset ? "Hisoka" : index ? `Card ${index}` : card.name,
        categorie: card.category,
        franchise: card.anime,
        rarete_base: card.rarity,
        image_url: card.image
      }));
    } else if (name === "get_game_info")
      value = {
        user: { id: user.id, name: "RequestPreview" },
        categories: ["Anime", "Comics"],
        karasBalance: 12000
      };
    else if (name === "user") value = user;
    else value = [];
    return route.fulfill({ status: 200, json: value, headers });
  });
  const failures = [];
  page.on("pageerror", error => failures.push(error.message));
  const results = [];
  for (const locale of ["en", "fr"]) {
    items = [make()];
    enabled = false;
    await page.context().addCookies([
      {
        name: "yokkai_locale",
        value: `v1:manual:${locale}:seen`,
        url: origin
      }
    ]);
    await page.goto(origin + "/design-system/market-requests-preview");
    await page
      .getByRole("heading", {
        name: locale === "fr" ? "Demandes ouvertes" : "Open requests",
        exact: true
      })
      .waitFor();
    const section = page.locator(".yk-market-requests");
    await section
      .getByRole("button", {
        name:
          locale === "fr" ? "Vendre pour 8 000 Karas" : "Sell for 8,000 Karas"
      })
      .waitFor();
    await section.locator(".yk-request-list img").first().waitFor();
    await section
      .locator(".yk-market-owned")
      .getByText(
        locale === "fr" ? "Vous possédez la carte" : "You own this card",
        { exact: true }
      )
      .waitFor();
    const author = section.locator(".yk-request-buyer");
    await author.getByText("StyledBuyer", { exact: true }).waitFor();
    if ((await author.getAttribute("href")) !== "/profile/StyledBuyer")
      throw new Error("Request author profile link absent");
    await author.locator('[data-name-effect="neon"]').waitFor();
    await author.locator('[data-avatar-frame="bloodmoon"]').waitFor();
    const avatar = author.getByRole("img", {
      name: "StyledBuyer",
      exact: true
    });
    if (!(await avatar.getAttribute("src")).endsWith(".gif"))
      throw new Error("Animated avatar URL must remain unchanged");
    for (const width of [320, 375, 540, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const size = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth
      }));
      if (size.scroll > size.client)
        throw new Error(
          `${locale} overflow at ${width}: ${JSON.stringify(size)}`
        );
      results.push(`${locale} ${width}px: no page overflow`);
      if (width === 320 || width === 1440)
        await page.screenshot({
          path: `${outputs}/${locale}-${width}.png`,
          fullPage: true
        });
    }
    await page.setViewportSize({ width: 320, height: 900 });
    await section
      .getByRole("button", { name: /^(Sell for|Vendre pour)/ })
      .click();
    const dialog = page.getByRole("dialog", {
      name:
        locale === "fr"
          ? "Confirmer la vente immédiate"
          : "Confirm immediate sale"
    });
    await dialog.waitFor();
    await dialog.getByRole("combobox").selectOption("copy-2");
    const net = await dialog.textContent();
    if (!net.includes(locale === "fr" ? "Tu recevras" : "You will receive"))
      throw new Error("Net amount absent");
    const size = await dialog.evaluate(el => ({
      scroll: el.scrollWidth,
      client: el.clientWidth
    }));
    if (size.scroll > size.client) throw new Error("Sale modal overflow");
    await page.screenshot({ path: `${outputs}/${locale}-sale-320.png` });
    await dialog
      .getByRole("button", { name: /^(Sell for|Vendre pour)/ })
      .click();
    await dialog.waitFor({ state: "hidden" });
    if (filledCopy !== "copy-2") throw new Error("Wrong selected copy sent");
    await section.locator(".yk-mobile-filter-trigger").click();
    await section
      .locator("#request-filters")
      .getByRole("button", {
        name: locale === "fr" ? "Créer une demande" : "Create a request"
      })
      .click();
    const creation = page.getByRole("dialog", {
      name: locale === "fr" ? "Créer une demande" : "Create a request"
    });
    const choice = creation.getByRole("button", {
      name: /^(Sélectionner|Select) Hisoka \(Christmas\)/
    });
    await choice.waitFor();
    await creation.locator(".yk-mobile-filter-trigger").click();
    if (await creation.getByRole("searchbox").inputValue())
      throw new Error("Cards must appear without typing a name");
    await choice.locator("img").first().waitFor();
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Page suivante" : "Next page",
        exact: true
      })
      .click();
    await creation
      .getByRole("button", {
        name:
          locale === "fr" ? "Sélectionner Hisoka · SSR" : "Select Hisoka · SSR",
        exact: true
      })
      .waitFor();
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Page précédente" : "Previous page",
        exact: true
      })
      .click();
    await choice.waitFor();
    await creation.getByRole("searchbox").fill("nothing-here");
    await creation
      .getByText(
        locale === "fr"
          ? "Aucune carte ne correspond à ces filtres."
          : "No cards match these filters.",
        { exact: true }
      )
      .waitFor();
    await creation.getByRole("searchbox").fill("");
    await choice.click();
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Définir les prix" : "Set prices",
        exact: true
      })
      .click();
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Modifier la sélection" : "Edit selection",
        exact: true
      })
      .click();
    if ((await choice.getAttribute("aria-pressed")) !== "true")
      throw new Error("Selection must survive returning from prices");
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Définir les prix" : "Set prices",
        exact: true
      })
      .click();
    for (const width of [320, 375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const bounds = await creation.evaluate(element => ({
        scroll: element.scrollWidth,
        client: element.clientWidth
      }));
      if (bounds.scroll > bounds.client)
        throw new Error(`Creation modal overflow at ${width}px`);
    }
    await creation.getByRole("spinbutton").fill("8000");
    await creation
      .getByRole("button", {
        name:
          locale === "fr"
            ? "Publier la demande et réserver les Karas"
            : "Publish the request and reserve Karas"
      })
      .click();
    await creation.waitFor({ state: "hidden" });
    if (createdPrice !== 8000 || createdCard !== card.id)
      throw new Error("Wrong firm price or exact catalogue card sent");
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(
      origin + "/design-system/market-requests-preview?view=mine"
    );
    await section.locator(".yk-mobile-filter-trigger").click();
    await section
      .locator('.yk-market-personal-filter a[aria-current="page"]')
      .filter({ hasText: locale === "fr" ? "Mes demandes" : "My requests" })
      .waitFor();
    await section
      .locator("#request-filters")
      .getByRole("button", {
        name: locale === "fr" ? "Fermer les filtres" : "Close filters",
        exact: true
      })
      .click();
    await section.locator(".yk-request-list > li").waitFor();
    if (await section.locator(".yk-market-owned").count())
      throw new Error("No ownership badge without an eligible copy");
    await section
      .getByRole("button", {
        name: locale === "fr" ? "Annuler et rembourser" : "Cancel and refund"
      })
      .click();
    await section
      .getByText(
        locale === "fr"
          ? "Annulée · remboursement intégral"
          : "Cancelled · fully refunded",
        { exact: true }
      )
      .waitFor();
    await section.locator(".yk-mobile-filter-trigger").click();
    await page.waitForFunction(() =>
      document
        .querySelector("#request-filters")
        ?.classList.contains("yk-sidebar-open")
    );
    const saved = page.waitForResponse(response =>
      response.url().endsWith("/set_market_request_notifications")
    );
    await section
      .locator("#request-filters")
      .getByRole("checkbox", {
        name:
          locale === "fr"
            ? "Me notifier des nouvelles demandes pour mes copies éligibles"
            : "Notify me about new requests for my eligible cards"
      })
      .check();
    await saved;
    if (!enabled) throw new Error("Notification preference not saved");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.evaluate(() => {
      document.documentElement.style.zoom = "2";
    });
    const zoom = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth
    }));
    if (zoom.scroll > zoom.client)
      throw new Error(`200% zoom overflow: ${JSON.stringify(zoom)}`);
    await page.screenshot({
      path: `${outputs}/${locale}-zoom-200.png`,
      fullPage: true
    });
    await page.evaluate(() => {
      document.documentElement.style.zoom = "";
    });
    await page
      .locator("main > section")
      .last()
      .getByRole("button", {
        name: locale === "fr" ? "Créer une demande" : "Create a request",
        exact: true
      })
      .click();
    await creation.getByRole("spinbutton").waitFor();
    if (await creation.locator(".yk-catalogue-grid").count())
      throw new Error(
        "Creation from a card detail must keep that card preselected"
      );
    await page.keyboard.press("Escape");
    await creation.waitFor({ state: "hidden" });
    items = [];
    await page.goto(origin + "/design-system/market-requests-preview");
    await section
      .locator("#request-filters")
      .getByRole("button", {
        name: locale === "fr" ? "Créer une demande" : "Create a request",
        exact: true
      })
      .click();
    await choice.waitFor();
    const selection = creation.locator(".yk-request-selection-bar");
    await selection
      .getByRole("button", {
        name: locale === "fr" ? "Sélectionner la page" : "Select this page",
        exact: true
      })
      .click();
    if (
      (await creation
        .locator('.yk-request-card-choice[aria-pressed="true"]')
        .count()) !==
      (await creation.locator(".yk-request-card-choice").count())
    )
      throw new Error("Select page must select the displayed cards");
    await selection
      .getByRole("button", {
        name: locale === "fr" ? "Vider la sélection" : "Clear selection",
        exact: true
      })
      .click();
    await choice.click();
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Page suivante" : "Next page",
        exact: true
      })
      .click();
    const classic = creation.getByRole("button", {
      name:
        locale === "fr" ? "Sélectionner Hisoka · SSR" : "Select Hisoka · SSR",
      exact: true
    });
    await classic.click();
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Page précédente" : "Previous page",
        exact: true
      })
      .click();
    if ((await choice.getAttribute("aria-pressed")) !== "true")
      throw new Error("Selection must survive pagination");
    await selection
      .getByRole("button", {
        name: locale === "fr" ? "Définir les prix" : "Set prices",
        exact: true
      })
      .click();
    const inputs = creation.getByRole("spinbutton");
    if ((await inputs.count()) !== 2)
      throw new Error("Each selected card needs its own price");
    await inputs.nth(0).fill("8000");
    await inputs.nth(1).fill("1200");
    if (
      !/9[\s ,]?200/.test(
        await creation.locator(".yk-request-total").innerText()
      )
    )
      throw new Error("Batch total must add each card price");
    if (
      await creation
        .getByRole("button", {
          name: /^(Choisir une autre carte|Choose another card)$/
        })
        .count()
    )
      throw new Error("The old change-card button must be removed");
    failBatch = true;
    const attemptsBefore = batchAttempts;
    const publish = creation.getByRole("button", {
      name:
        locale === "fr"
          ? "Publier 2 demandes et réserver les Karas"
          : "Publish 2 requests and reserve Karas",
      exact: true
    });
    await publish.click();
    await creation.getByRole("alert").waitFor();
    if (
      (await inputs.nth(0).inputValue()) !== "8000" ||
      (await inputs.nth(1).inputValue()) !== "1200"
    )
      throw new Error("A failed batch must preserve every price");
    failBatch = false;
    await publish.click({ clickCount: 2 });
    await creation.waitFor({ state: "hidden" });
    if (batchAttempts !== attemptsBefore + 2)
      throw new Error("Double click must submit a single batch");
    if (JSON.stringify(createdBatch) !== JSON.stringify(failedBatch))
      throw new Error("Retry must retain all idempotency keys and prices");
    if (
      JSON.stringify(createdBatch.map(item => [item.card_id, item.price])) !==
      JSON.stringify([
        [card.id, 8000],
        ["card-classic", 1200]
      ])
    )
      throw new Error(
        "Bulk publication must keep exact editions and individual prices"
      );
    results.push(
      `${locale}: sale, creation, cancellation, preference, 200% zoom, bulk selection across pages, individual prices, total and retry after insufficient balance passed`
    );
  }
  if (failures.length) throw new Error(failures.join("\n"));
  return results;
}
