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
  let activeOverride;
  const make = () => ({
    id: "request-open",
    buyerId: "buyer",
    buyer: {
      pseudo: "StyledBuyer",
      avatarUrl: "/assets/premium-examples/gojo-custom.gif",
      profileStyle: {
        active: true,
        style: {
          effect: "neon",
          font: "gothic",
          avatarFrame: "bloodmoon",
          badges: ["bolt", "gamepad", "crystal"]
        }
      }
    },
    mine: false,
    price: 8000,
    net: 7600,
    status: "open",
    refundPending: false,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3 * 86400000).toISOString(),
    saleId: null,
    card,
    copies: [
      { id: "copy-1", obtainedAt: "2026-01-01T10:00:00Z" },
      { id: "copy-2", obtainedAt: "2026-01-02T10:00:00Z" }
    ]
  });
  let items = [make()],
    outbid = false,
    enabled = false,
    duplicatesOnly = false,
    minimumPrice = 10,
    filledCopy = "",
    createdPrice = 0,
    createdCard = "",
    createdBatch = [],
    batchAttempts = 0,
    failBatch = false,
    failedBatch,
    failSelectionPage = false,
    failBinders = false,
    binderFavorite = false,
    previewBalance = 12000,
    failBalance = false;
  let lastOptions, sales, management;
  const catalogueCalls = [];
  const missingCalls = [];
  const binderCards = Array.from({ length: 75 }, (_, index) => ({
    ...card,
    id: `binder-${index}`,
    name: `BinderFixture ${index}`
  }));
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
    if (name === "get_active_market_request_count")
      value =
        activeOverride ??
        items.filter(
          r =>
            r.mine &&
            r.status === "open" &&
            Date.parse(r.expiresAt) > Date.now()
        ).length;
    else if (name === "get_market_counts") {
      value = {
        auctions: 12,
        requests: items.filter(r => r.status === "open").length
      };
    } else if (name === "browse_market_requests") {
      if (!args.p_card_id) lastOptions = args.p_options;
      value = {
        summary: args.p_mine
          ? { open: 2, filled: 0, expired: 0, reserved: 16000 }
          : null,
        notificationsEnabled: enabled,
        filters: { rarities: [], excluded: [], bestOnly: false, outbid },
        duplicatesOnly,
        minimumPrice,
        items: items.filter(
          r =>
            (args.p_mine
              ? r.mine && r.status !== "cancelled"
              : r.status === "open") &&
            (!args.p_query ||
              r.card.name.toLowerCase().includes(args.p_query.toLowerCase())) &&
            (!args.p_owned || r.copies.length > 0)
        )
      };
    } else if (name === "sell_request_copies") {
      sales = args;
      filledCopy = args.p_sales[0].copy_id;
      const r = items.find(r => r.id === args.p_sales[0].id);
      r.status = "filled";
      r.saleId = "sale-complete";
      value = 1;
    } else if (name === "manage_market_requests") {
      management = args;
      value = args.p_items.length;
    } else if (name === "market_request_card_status") {
      value = { eligible: true, requestedPrice: null, best: null };
    } else if (name === "market_card_sales") {
      value = [{ amount: 107, date: new Date().toISOString(), request: true }];
    } else if (name === "market_request_quotes") {
      value = Object.fromEntries(
        args.p_items.map(item => [item.key, { best: 110, issue: null }])
      );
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
          net: draft.price - Math.max(1, Math.floor(draft.price / 20)),
          copies: []
        }))
      );
      value = createdBatch.map((_, index) => `request-created-${index}`);
    } else if (name === "cancel_market_request") {
      items.find(r => r.id === args.p_id).status = "cancelled";
      value = "cancelled";
    } else if (name === "set_market_request_notifications") {
      enabled = args.p_enabled;
      outbid = args.p_filters.outbid;
      duplicatesOnly = args.p_duplicates;
      minimumPrice = args.p_minimum;
      value = enabled;
    } else if (name === "get_market_request_owned_counts")
      value = Object.fromEntries(
        args.p_card_ids.map(id => [
          id,
          id === card.id ? 3 : /^binder-[0-9]$/.test(id) ? 2 : 0
        ])
      );
    else if (name === "panini_album_favorites") {
      if (request.method() === "POST") {
        if (args.license !== "Test Binder" || args.user_id !== user.id)
          throw new Error(
            "Favorite must belong to the authenticated player and exact binder"
          );
        binderFavorite = true;
      } else if (request.method() === "DELETE") binderFavorite = false;
      value = {};
    } else if (
      name === "get_panini_albums_page" ||
      name === "get_binder_albums_page"
    ) {
      if (failBinders)
        return route.fulfill({
          status: 500,
          json: { message: "Binder read failed" },
          headers
        });
      value = {
        items:
          args.p_query === "nothing-here" ||
          args.p_category === "Comics" ||
          (args.p_favorites_only && !binderFavorite)
            ? []
            : [
                {
                  license: "Test Binder",
                  total: 25,
                  owned: 3,
                  percent: 12,
                  image: card.image,
                  favorite: binderFavorite
                }
              ],
        total: 1
      };
    } else if (name === "get_collection_cover_assets") {
      value = {
        images: { "Test Binder": "/assets/premium-examples/gojo-custom.gif" },
        frames: { "Test Binder": { x: 25, y: 70, zoom: 1.4, rotation: 90 } }
      };
    } else if (
      name === "get_market_request_binder_cards_page" &&
      args.p_missing
    ) {
      if (args.p_binder !== "Test Binder")
        throw new Error("A selected binder identity is required");
      missingCalls.push(args);
      const missing =
        args.p_query === "binderfixture" ? binderCards.slice(10) : [];
      value = {
        items: missing.slice(args.p_offset, args.p_offset + args.p_limit),
        total: missing.length
      };
    } else if (
      name === "get_market_request_binder_cards_page" &&
      args.p_query === "binderfixture"
    ) {
      catalogueCalls.push(args);
      if (failSelectionPage && args.p_limit === 60 && args.p_offset === 60)
        return route.fulfill({
          status: 500,
          json: { message: "Catalogue read failed" },
          headers
        });
      value = {
        items: binderCards.slice(args.p_offset, args.p_offset + args.p_limit),
        total: 75
      };
    } else if (name === "get_market_request_binder_cards_page") {
      if (args.p_binder !== "Test Binder")
        throw new Error("A selected binder identity is required");
      const all = args.p_query
        ? args.p_query === "nothing-here"
          ? []
          : [card]
        : Array.from({ length: 25 }, (_, index) => ({
            ...card,
            id:
              index === 24 ? "card-classic" : index ? `card-${index}` : card.id,
            name: index === 24 ? "Hisoka" : index ? `Card ${index}` : card.name
          }));
      value = {
        items: all.slice(args.p_offset, args.p_offset + args.p_limit),
        total: all.length
      };
    } else if (name === "get_catalogue_cards_page")
      value = {
        items: args.p_query === "nothing-here" ? [] : [card],
        total: args.p_query === "nothing-here" ? 0 : 1
      };
    else if (name === "cards") {
      const offset = Number(
        new URL(request.url()).searchParams.get("offset") ?? 0
      );
      const limit = Number(
        new URL(request.url()).searchParams.get("limit") ?? 24
      );
      headers["access-control-expose-headers"] = "content-range";
      const all = Array.from({ length: 25 }, (_, index) => ({
        id: index === 24 ? "card-classic" : index ? `card-${index}` : card.id,
        nom: index === 24 ? "Hisoka" : index ? `Card ${index}` : card.name,
        categorie: card.category,
        franchise: card.anime,
        rarete_base: card.rarity,
        image_url: card.image
      }));
      value = all.slice(offset, offset + limit);
      headers["content-range"] = `${offset}-${offset + value.length - 1}/25`;
    } else if (name === "get_game_info") {
      if (failBalance)
        return route.fulfill({
          status: 400,
          json: { message: "BALANCE_UNAVAILABLE" }
        });
      value = {
        user: { id: user.id, name: "RequestPreview" },
        categories: ["Anime", "Comics"],
        rarities: ["SSR", "LR"],
        dropRates: [],
        karasBalance: previewBalance
      };
    } else if (name === "user") value = user;
    else value = [];
    return route.fulfill({ status: 200, json: value, headers });
  });
  const failures = [];
  page.on("pageerror", error => failures.push(error.message));
  const results = [];
  for (const locale of ["en", "fr"]) {
    items = [make()];
    enabled = false;
    outbid = false;
    duplicatesOnly = false;
    minimumPrice = 10;
    previewBalance = 12000;
    failBalance = false;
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
    for (const width of [320, 375, 390, 430, 540, 760, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const size = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth
      }));
      if (size.scroll > size.client)
        throw new Error(
          `${locale} overflow at ${width}: ${JSON.stringify(size)}`
        );
      const badges = await author.evaluate(link => {
        const bounds = link.closest(".yk-request-tile").getBoundingClientRect();
        const pro = link
          .querySelector("[data-pro-badge]")
          ?.getBoundingClientRect();
        const name = link
          .querySelector(".yk-request-buyer-name")
          .getBoundingClientRect();
        return {
          fits:
            pro &&
            pro.width > 0 &&
            name.left >= bounds.left - 1 &&
            name.right <= bounds.right + 1 &&
            pro.right <= name.right + 1,
          decorations: [
            ...link.querySelectorAll(".yk-style-cosmetic-badge")
          ].filter(badge => badge.getClientRects().length).length
        };
      });
      if (!badges.fits || badges.decorations !== (width <= 760 ? 0 : 3))
        throw new Error(
          `Buyer badge layout at ${width}px: ${JSON.stringify(badges)}`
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
        name:
          locale === "fr"
            ? "Faire une demande d’achat immédiat"
            : "Place an instant buy request"
      })
      .click();
    const creation = page.getByRole("dialog", {
      name:
        locale === "fr"
          ? "Faire une demande d’achat immédiat"
          : "Place an instant buy request"
    });
    const choice = creation.getByRole("button", {
      name: /^(Sélectionner|Select) Hisoka \(Christmas\)/
    });
    let checkedBinderFilters = false;
    async function openBinder() {
      const binder = creation
        .locator(".yk-request-binder-picker .yk-panini-album-open")
        .first();
      await binder.or(choice).first().waitFor();
      if (await binder.isVisible()) {
        const cover = binder.locator(".yk-binder-cover img");
        if (
          (await cover.getAttribute("src")) !==
            "/assets/premium-examples/gojo-custom.gif" ||
          (await cover.evaluate(image => image.style.objectPosition)) !==
            "25% 70%" ||
          !/scale\(1\.4\).*rotate\(90deg\)/.test(
            await cover.getAttribute("style")
          )
        )
          throw new Error(
            "Request binders must preserve the player's animated cover, crop, zoom and rotation"
          );
        if (!checkedBinderFilters) {
          checkedBinderFilters = true;
          const picker = creation.locator(".yk-request-binder-picker");
          const search = picker.getByRole("searchbox");
          const empty = picker.getByText(
            locale === "fr"
              ? "Aucun classeur ne correspond à ces filtres."
              : "No binders match these filters.",
            { exact: true }
          );
          await search.fill("nothing-here");
          await empty.waitFor();
          await search.fill("");
          await binder.waitFor();
          await picker.getByRole("checkbox").check();
          await empty.waitFor();
          await picker.getByRole("checkbox").uncheck();
          await binder.waitFor();
          await picker.getByRole("combobox").selectOption("Comics");
          await empty.waitFor();
          await picker.getByRole("combobox").selectOption("Anime");
          await binder.waitFor();
          failBinders = true;
          await search.fill("retry");
          await picker.getByRole("alert").waitFor();
          failBinders = false;
          await picker
            .getByRole("button", {
              name: locale === "fr" ? "Réessayer" : "Try again",
              exact: true
            })
            .click();
          await binder.waitFor();
          if (
            (await cover.getAttribute("src")) !==
            "/assets/premium-examples/gojo-custom.gif"
          )
            throw new Error("Retry must preserve the player's cover");
          const star = picker.locator(".yk-panini-favorite");
          await star.click();
          await picker
            .locator('.yk-panini-favorite[aria-pressed="true"]')
            .waitFor();
          if (!(await picker.isVisible()))
            throw new Error("Favoriting a binder must not open it");
          await picker.getByRole("checkbox").check();
          await binder.waitFor();
          await picker.getByRole("checkbox").uncheck();
          await binder.waitFor();
          await star.click();
          await picker
            .locator('.yk-panini-favorite[aria-pressed="false"]')
            .waitFor();
        }
        await binder.click();
      }
    }
    await openBinder();
    await choice.waitFor();
    if (await choice.locator(".yk-panini-missing-card").count())
      throw new Error("Owned binder cards must keep their normal colors");
    for (const width of [320, 375, 390, 393, 430]) {
      await page.setViewportSize({ width, height: 900 });
      const tiles = creation.locator(".yk-request-choice");
      const columns = width >= 390 ? 3 : 2;
      const top = (await tiles.first().boundingBox()).y;
      for (let index = 0; index < columns; index++) {
        if (Math.abs((await tiles.nth(index).boundingBox()).y - top) > 2)
          throw new Error(
            "Request catalogue must show three cards on large phones and two on smaller screens"
          );
      }
      if ((await tiles.nth(columns).boundingBox()).y <= top)
        throw new Error(
          "Request catalogue cards must wrap after the phone column count"
        );
      const size = await creation.evaluate(element => ({
        scroll: element.scrollWidth,
        client: element.clientWidth
      }));
      if (size.scroll > size.client)
        throw new Error("Phone catalogue overflow");
    }
    await page.setViewportSize({ width: 320, height: 900 });
    await creation.locator(".yk-mobile-filter-trigger").click();
    if (await creation.getByRole("searchbox").inputValue())
      throw new Error("Cards must appear without typing a name");
    await choice.locator("img").first().waitFor();
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Dernière page" : "Last page",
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
    const missingChoice = creation.getByRole("button", {
      name:
        locale === "fr" ? "Sélectionner Hisoka · SSR" : "Select Hisoka · SSR",
      exact: true
    });
    const missingArt = missingChoice.locator(".yk-panini-missing-card");
    await missingArt.waitFor();
    if (
      !(await missingChoice.isEnabled()) ||
      !/grayscale\(1\)/.test(
        await missingArt.evaluate(card => getComputedStyle(card).filter)
      )
    )
      throw new Error(
        "Missing binder cards must use the collection's gray style and stay selectable"
      );
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Première page" : "First page",
        exact: true
      })
      .click();
    await openBinder();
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
    await creation.locator(".yk-request-individual-price input").fill("8000");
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
      .locator(".yk-request-list > li")
      .waitFor({ state: "detached" });
    if (
      await section
        .locator(".yk-order-dashboard button")
        .filter({ hasText: /Annulées|Cancelled/ })
        .count()
    )
      throw new Error("Cancelled history should be hidden");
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
    const purchaseGroup = section
      .locator("#request-filters")
      .getByRole("group", {
        name: locale === "fr" ? "Alertes d’achat" : "Purchase alerts"
      });
    const purchaseSwitch = purchaseGroup.getByRole("checkbox", {
      name:
        locale === "fr"
          ? "Me prévenir si un joueur propose plus que moi"
          : "Notify me if another player offers more than I do"
    });
    const purchaseSaved = page.waitForResponse(response =>
      response.url().endsWith("/set_market_request_notifications")
    );
    await purchaseSwitch.check();
    await purchaseSaved;
    if (enabled || !outbid)
      throw new Error("Purchase alerts must work independently");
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
    if (!enabled || !outbid)
      throw new Error("Notification preference not saved");
    const alerts = section.locator("#request-filters .yk-order-alerts");
    const summary = alerts.locator(".yk-alert-summary");
    await summary.click();
    const threshold = alerts.getByRole("textbox");
    const saveAlerts = alerts.locator("button[type=submit]");
    await threshold.fill("9");
    if (await saveAlerts.isEnabled())
      throw new Error("Invalid alert price accepted");
    await threshold.fill("250");
    const scope = locale === "fr" ? "Doublons" : "Duplicates";
    await alerts.getByRole("button", { name: scope, exact: true }).click();
    if (
      (await threshold.inputValue()) !== "250" ||
      duplicatesOnly ||
      minimumPrice !== 10
    )
      throw new Error("Draft must retain both settings until saved");
    await saveAlerts.click();
    await summary
      .filter({ hasText: scope })
      .filter({ hasText: "250" })
      .waitFor();
    if (!duplicatesOnly || minimumPrice !== 250)
      throw new Error("Alert settings not saved together");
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
    activeOverride = 250;
    await page
      .locator("main > section")
      .last()
      .getByRole("button", {
        name:
          locale === "fr"
            ? "Faire une demande d’achat immédiat"
            : "Place an instant buy request",
        exact: true
      })
      .click();
    await creation.locator(".yk-request-individual-price input").waitFor();
    await creation
      .locator(".yk-request-capacity")
      .filter({ hasText: "250 / 250" })
      .waitFor();
    await creation.locator(".yk-request-individual-price input").fill("100");
    await creation.getByRole("alert").filter({ hasText: "250" }).waitFor();
    if (
      !(await creation
        .getByRole("button", { name: /^(Publier|Publish)/ })
        .isDisabled())
    )
      throw new Error(
        "Cannot publish a preselected card at the active request limit"
      );
    activeOverride = undefined;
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
        name:
          locale === "fr"
            ? "Faire une demande d’achat immédiat"
            : "Place an instant buy request",
        exact: true
      })
      .click();
    await openBinder();
    await choice.waitFor();
    const selection = creation.locator(".yk-request-selection-bar");
    await creation
      .locator(".yk-request-selection-tools")
      .getByRole("button", {
        name: /^(Tout sélectionner selon les filtres|Select all matching cards)/
      })
      .click();
    await selection.getByRole("status").filter({ hasText: /25/ }).waitFor();
    if (
      (await creation
        .locator('.yk-request-card-choice[aria-pressed="true"]')
        .count()) !==
      (await creation.locator(".yk-request-card-choice").count())
    )
      throw new Error("Select all must include the displayed cards");
    if (!/25/.test(await selection.getByRole("status").innerText()))
      throw new Error("Select all must also include cards on other pages");
    await selection
      .getByRole("button", {
        name: locale === "fr" ? "Vider la sélection" : "Clear selection",
        exact: true
      })
      .click();
    await choice.click();
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Dernière page" : "Last page",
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
        name: locale === "fr" ? "Première page" : "First page",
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
    const inputs = creation.locator(".yk-request-individual-price input");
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
    items = [];
    await page.goto(origin + "/design-system/market-requests-preview");
    await section
      .locator("#request-filters")
      .getByRole("button", {
        name:
          locale === "fr"
            ? "Faire une demande d’achat immédiat"
            : "Place an instant buy request",
        exact: true
      })
      .click();
    await openBinder();
    await choice.waitFor();
    await creation
      .getByText(
        locale === "fr"
          ? "Déjà possédée · 3 exemplaires"
          : "Already owned · 3 copies",
        { exact: true }
      )
      .waitFor();
    const catalogueFilters = creation.locator("#catalogue-filters");
    await catalogueFilters.getByRole("searchbox").fill("BinderFixture");
    for (const [title, value] of [
      [locale === "fr" ? "Rareté" : "Rarity", "SSR"],
      [locale === "fr" ? "Catégorie" : "Category", "Anime"]
    ]) {
      const details = catalogueFilters
        .locator("details")
        .filter({ has: page.locator("summary").filter({ hasText: title }) });
      if ((await details.getAttribute("open")) === null)
        await details.locator("summary").click();
      await details.getByRole("button", { name: value, exact: true }).click();
    }
    const allMatching = creation.getByRole("button", {
      name:
        locale === "fr"
          ? "Tout sélectionner selon les filtres (75)"
          : "Select all matching cards (75)",
      exact: true
    });
    failSelectionPage = true;
    await allMatching.click();
    await creation.getByRole("alert").waitFor();
    if (
      !/^0\b/.test(
        await creation
          .locator(".yk-request-selection-bar")
          .getByRole("status")
          .innerText()
      )
    )
      throw new Error(
        "A failed later catalogue page must not partially select cards"
      );
    failSelectionPage = false;
    catalogueCalls.length = 0;
    await allMatching.click();
    await creation
      .locator(".yk-request-selection-bar")
      .getByText(
        locale === "fr" ? "75 cartes sélectionnées" : "75 cards selected",
        { exact: true }
      )
      .waitFor();
    const fullReads = catalogueCalls.filter(args => args.p_limit === 60);
    if (
      JSON.stringify(fullReads.map(args => args.p_offset)) !== "[0,60]" ||
      fullReads.some(
        args =>
          args.p_query !== "binderfixture" ||
          args.p_category !== "Anime" ||
          args.p_rarity !== "SSR"
      )
    )
      throw new Error(
        "Select all must preserve the exact query/category/rarity on every page"
      );
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Définir les prix" : "Set prices",
        exact: true
      })
      .click();
    const common = creation.getByRole("textbox", {
      name: locale === "fr" ? "Prix commun en Karas" : "Common price in Karas",
      exact: true
    });
    await common.fill("100");
    for (const invalid of ["e", "1e3", "-1", "1.5", "1,5"]) {
      await common.fill(invalid);
      if ((await common.inputValue()) !== "100")
        throw new Error(
          "Price inputs must reject letters, exponents, signs and decimals"
        );
    }
    const fillEmpty = creation.getByRole("button", {
      name: locale === "fr" ? "Remplir les prix vides" : "Fill empty prices",
      exact: true
    });
    await fillEmpty.click();
    const individual = creation.locator(".yk-request-individual-price input");
    if ((await individual.count()) !== 24)
      throw new Error("Only one 24-card pricing page should be mounted");
    const tiles = creation.locator(".yk-request-price-row");
    const headerBack = creation.getByRole("button", {
      name: locale === "fr" ? "Modifier la sélection" : "Edit selection",
      exact: true
    });
    if (
      (await headerBack.innerText()).trim() ||
      (await headerBack.locator("svg").count()) !== 1 ||
      (await creation
        .locator(".yk-request-pricing-footer")
        .getByRole("button", {
          name: locale === "fr" ? "Modifier la sélection" : "Edit selection",
          exact: true
        })
        .count())
    )
      throw new Error(
        "Return to selection must be an accessible header icon only"
      );
    const budget = creation.locator(".yk-request-budget");
    const budgetFooter = creation.locator(".yk-request-pricing-footer");
    const publishBudget = budgetFooter.getByRole("button", {
      name: /^(Publier|Publish)/
    });
    await budget
      .getByRole("group", {
        name:
          locale === "fr"
            ? "Après réservation : 4 500 Karas restants"
            : "After reservation: 4,500 Karas left",
        exact: true
      })
      .waitFor();
    if (
      (await tiles
        .first()
        .locator(".yk-request-price-card-caption strong")
        .innerText()) !== "BinderFixture 0"
    )
      throw new Error("Full card names must be shown below the artwork");
    if (
      !(await tiles.first().locator(".yk-field-label").isVisible()) ||
      !(await tiles.first().locator(".yk-field-suffix").isVisible())
    )
      throw new Error(
        "The price field must have a visible label and currency unit"
      );
    const applyAll = creation.getByRole("button", {
      name:
        locale === "fr"
          ? "Appliquer à tout le lot"
          : "Apply to the whole batch",
      exact: true
    });
    await common.fill("161");
    await applyAll.click();
    await budget
      .getByRole("group", {
        name:
          locale === "fr"
            ? "Budget dépassé de 75 Karas"
            : "Budget exceeded by 75 Karas",
        exact: true
      })
      .waitFor();
    if (
      !(await publishBudget.isDisabled()) ||
      (await budgetFooter.getAttribute("data-over-budget")) !== "true"
    )
      throw new Error("Over-budget batches must be red and cannot publish");
    const attemptsBeforeBudget = batchAttempts;
    await creation
      .locator(".yk-request-individual-price input")
      .first()
      .press("Enter");
    if (batchAttempts !== attemptsBeforeBudget)
      throw new Error("Enter must not publish an over-budget batch");
    await creation
      .locator(".yk-request-pricing-form")
      .evaluate(form => form.requestSubmit());
    if (batchAttempts !== attemptsBeforeBudget)
      throw new Error("The form itself must block over-budget submissions");
    await common.fill("160");
    await applyAll.click();
    await budget
      .getByRole("group", {
        name:
          locale === "fr"
            ? "Après réservation : 0 Karas restants"
            : "After reservation: 0 Karas left",
        exact: true
      })
      .waitFor();
    if (await publishBudget.isDisabled())
      throw new Error("The exact available balance must be allowed");
    await common.fill("100");
    await applyAll.click();
    const balanceChanged = () =>
      page.evaluate(() => {
        const channel = new BroadcastChannel("yokkai-player-snapshots");
        channel.postMessage(["balance"]);
        channel.close();
      });
    previewBalance = 7400;
    await balanceChanged();
    await budget
      .getByRole("group", {
        name:
          locale === "fr"
            ? "Budget dépassé de 100 Karas"
            : "Budget exceeded by 100 Karas",
        exact: true
      })
      .waitFor();
    failBalance = true;
    await balanceChanged();
    const retryBalance = budget.getByRole("button", {
      name: locale === "fr" ? "Recharger le solde" : "Reload balance",
      exact: true
    });
    await retryBalance.waitFor();
    if ((await budgetFooter.getAttribute("data-over-budget")) !== "false")
      throw new Error("An unknown balance must never be treated as zero");
    failBalance = false;
    previewBalance = 12000;
    await retryBalance.click();
    await budget
      .getByRole("group", {
        name:
          locale === "fr"
            ? "Après réservation : 4 500 Karas restants"
            : "After reservation: 4,500 Karas left",
        exact: true
      })
      .waitFor();
    for (const [width, columns] of [
      [1024, 6],
      [1440, 8],
      [1920, 10]
    ]) {
      await page.setViewportSize({ width, height: 1000 });
      const expectedPageSize = Math.ceil(24 / columns) * columns;
      await page.waitForFunction(
        count =>
          document.querySelectorAll("dialog[open] .yk-request-price-row")
            .length === count,
        expectedPageSize
      );
      const first = await tiles.first().boundingBox();
      for (let index = 0; index < columns; index++) {
        const tile = await tiles.nth(index).boundingBox();
        const art = await tiles
          .nth(index)
          .locator(".yk-request-sale-art")
          .boundingBox();
        const input = await tiles.nth(index).getByRole("textbox").boundingBox();
        if (Math.abs(tile.y - first.y) > 2 || input.y < art.y + art.height)
          throw new Error(
            `Pricing at ${width}px must show ${columns} full cards per row with price inputs below`
          );
      }
      if ((await tiles.nth(columns).boundingBox()).y <= first.y)
        throw new Error("The next pricing card must start a new row");
      const last = await tiles.last().boundingBox();
      const right = await tiles.nth(columns - 1).boundingBox();
      if (Math.abs(last.x + last.width - right.x - right.width) > 2)
        throw new Error(
          "Complete pricing pages must fill the last row to the right edge"
        );
    }
    for (const width of [390, 393, 430]) {
      await page.setViewportSize({ width, height: 852 });
      const top = (await tiles.first().boundingBox()).y;
      for (let index = 0; index < 3; index++) {
        if (Math.abs((await tiles.nth(index).boundingBox()).y - top) > 2)
          throw new Error("Large phones must show three pricing cards per row");
      }
      if ((await tiles.nth(3).boundingBox()).y <= top)
        throw new Error("The fourth phone pricing card must start a new row");
      const size = await creation.evaluate(element => ({
        scroll: element.scrollWidth,
        client: element.clientWidth
      }));
      if (size.scroll > size.client)
        throw new Error("Large-phone pricing grid overflow");
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await individual.first().fill("150");
    await individual.first().press("Enter");
    if (
      !(await individual
        .nth(1)
        .evaluate(element => document.activeElement === element)) ||
      batchAttempts !== attemptsBeforeBudget
    )
      throw new Error("Enter must move to the next price without publishing");
    await creation.getByRole("searchbox").press("Enter");
    if (!(await creation.isVisible()) || batchAttempts !== attemptsBeforeBudget)
      throw new Error("Searching must not publish a fully priced batch");
    await common.fill("80");
    await common.press("Enter");
    if (!(await creation.isVisible()))
      throw new Error(
        "Entering a common price must never implicitly publish the batch"
      );
    await fillEmpty.click();
    if ((await individual.first().inputValue()) !== "150")
      throw new Error("Fill empty prices must preserve individual overrides");
    await creation
      .getByRole("button", {
        name:
          locale === "fr"
            ? "Appliquer à tout le lot"
            : "Apply to the whole batch",
        exact: true
      })
      .click();
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Page suivante" : "Next page",
        exact: true
      })
      .click();
    await individual.first().fill("95");
    await creation
      .getByRole("searchbox", {
        name:
          locale === "fr"
            ? "Rechercher dans la sélection"
            : "Search selected cards",
        exact: true
      })
      .fill("BinderFixture 74");
    if ((await individual.count()) !== 1)
      throw new Error(
        "Selected-card search must find entries outside the current price page"
      );
    await individual.fill("9");
    const publish75 = creation.getByRole("button", {
      name:
        locale === "fr"
          ? "Publier 75 demandes et réserver les Karas"
          : "Publish 75 requests and reserve Karas",
      exact: true
    });
    if (!(await publish75.isDisabled()))
      throw new Error(
        "An invalid price must prevent publication even on another page"
      );
    await individual.fill("90");
    await individual.fill("");
    const onlyMissing = creation.getByRole("checkbox", {
      name:
        locale === "fr" ? "Prix manquants uniquement" : "Missing prices only",
      exact: true
    });
    await onlyMissing.check();
    await individual.focus();
    await individual.pressSequentially("1000");
    if ((await individual.inputValue()) !== "1000")
      throw new Error(
        "A missing-price row must stay mounted until editing finishes"
      );
    await individual.fill("90");
    await individual.press("Tab");
    await creation
      .getByText(
        locale === "fr"
          ? "Aucune carte sélectionnée ne correspond à ces filtres."
          : "No selected cards match these filters.",
        { exact: true }
      )
      .waitFor();
    await onlyMissing.uncheck();
    if (
      !/6[\s ,]?025/.test(
        await creation.locator(".yk-request-total").innerText()
      )
    )
      throw new Error("The total must include prices from every pricing page");
    await creation
      .locator(".yk-request-pricing-content")
      .evaluate(element => (element.scrollTop = element.scrollHeight));
    const footer = await creation
      .locator(".yk-request-pricing-footer")
      .boundingBox();
    if (footer.y < 0 || footer.y + footer.height > 1001)
      throw new Error(
        "Publication and total must remain visible while editing a long batch"
      );
    const backPosition = await headerBack.boundingBox();
    if (backPosition.y < 0 || backPosition.y + backPosition.height > 1001)
      throw new Error(
        "Header return must remain visible after changing pricing pages"
      );
    await publish75.click();
    await creation.waitFor({ state: "hidden" });
    if (
      createdBatch.length !== 75 ||
      createdBatch[24].price !== 95 ||
      createdBatch[74].price !== 90 ||
      createdBatch.some(
        (item, index) =>
          item.price !==
          ([24, 74].includes(index) ? (index === 24 ? 95 : 90) : 80)
      )
    )
      throw new Error(
        "Bulk price application must affect all selected cards while preserving later per-card edits"
      );
    await section
      .locator("#request-filters")
      .getByRole("button", {
        name:
          locale === "fr"
            ? "Faire une demande d’achat immédiat"
            : "Place an instant buy request",
        exact: true
      })
      .click();
    await openBinder();
    await choice.waitFor();
    await catalogueFilters.getByRole("searchbox").fill("BinderFixture");
    for (const [title, value] of [
      [locale === "fr" ? "Rareté" : "Rarity", "SSR"],
      [locale === "fr" ? "Catégorie" : "Category", "Anime"]
    ]) {
      const details = catalogueFilters
        .locator("details")
        .filter({ has: page.locator("summary").filter({ hasText: title }) });
      if ((await details.getAttribute("open")) === null)
        await details.locator("summary").click();
      await details.getByRole("button", { name: value, exact: true }).click();
    }
    await allMatching.waitFor();
    const catalogueNext = creation.getByRole("button", {
      name: locale === "fr" ? "Page suivante" : "Next page",
      exact: true
    });
    await catalogueNext.click();
    const missingCards = creation.getByRole("checkbox", {
      name:
        locale === "fr" ? "Cartes que je ne possède pas" : "Cards I don't own",
      exact: true
    });
    missingCalls.length = 0;
    await missingCards.check();
    const allMissing = creation.getByRole("button", {
      name:
        locale === "fr"
          ? "Tout sélectionner selon les filtres (65)"
          : "Select all matching cards (65)",
      exact: true
    });
    await allMissing.waitFor();
    if (
      missingCalls[0]?.p_offset !== 0 ||
      (await catalogueFilters.getByRole("searchbox").inputValue()) !==
        "BinderFixture"
    )
      throw new Error(
        "Ownership filter must reset pagination without clearing binder search"
      );
    await missingCards.uncheck();
    await allMatching.waitFor();
    await missingCards.check();
    await allMissing.waitFor();
    missingCalls.length = 0;
    await allMissing.click();
    await creation
      .locator(".yk-request-selection-bar")
      .getByRole("status")
      .filter({ hasText: "65" })
      .waitFor();
    const missingReads = missingCalls.filter(args => args.p_limit === 60);
    if (
      JSON.stringify(missingReads.map(args => args.p_offset)) !== "[0,60]" ||
      missingReads.some(
        args =>
          args.p_query !== "binderfixture" ||
          args.p_category !== "Anime" ||
          args.p_rarity !== "SSR"
      )
    )
      throw new Error(
        "Missing-card selection must use server-filtered pages with all binder filters"
      );
    await creation
      .getByRole("button", {
        name: locale === "fr" ? "Définir les prix" : "Set prices",
        exact: true
      })
      .click();
    const rarity = creation.locator(".yk-order-rarities");
    await rarity.locator("summary").click();
    await rarity.locator("input").fill("20");
    await rarity.getByRole("button").click();
    if ((await individual.first().inputValue()) !== "20")
      throw new Error("Missing rarity price");
    await rarity.locator("summary").click();
    await creation
      .locator(".yk-request-price-fields .yk-order-link")
      .first()
      .click();
    const history = page
      .locator("dialog[open]")
      .filter({ has: page.locator("time") })
      .last();
    await history
      .getByText("107", { exact: true })
      .first()
      .waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await history.waitFor({ state: "hidden", timeout: 5000 });
    await common.fill("20");
    await fillEmpty.click();
    await headerBack.click();
    if (
      !(await missingCards.isChecked()) ||
      (await catalogueFilters.getByRole("searchbox").inputValue()) !==
        "BinderFixture" ||
      !(await allMissing.isVisible())
    )
      throw new Error("Returning from prices must retain all binder filters");
    const viewport = creation.locator(".yk-request-selection-content");
    await viewport.evaluate(
      element => (element.scrollTop = element.scrollHeight)
    );
    const nextStep = creation.locator(".yk-request-next-step");
    const scroller = await viewport.boundingBox();
    const action = await nextStep.boundingBox();
    if (
      action.y < scroller.y + scroller.height - 1 ||
      action.y + action.height > page.viewportSize().height
    )
      throw new Error("The selection footer must stay visible below the cards");
    await nextStep.click();
    if ((await individual.first().inputValue()) !== "20")
      throw new Error("Returning to pricing must preserve the prepared prices");
    await creation
      .getByRole("button", {
        name:
          locale === "fr"
            ? "Publier 65 demandes et réserver les Karas"
            : "Publish 65 requests and reserve Karas",
        exact: true
      })
      .click();
    await creation.waitFor({ state: "hidden" });
    if (
      createdBatch.some(x => !x.cancel_on_acquisition || !x.require_missing) ||
      createdBatch.length !== 65 ||
      createdBatch.some(
        item =>
          !/^binder-\d+$/.test(item.card_id) ||
          Number(item.card_id.slice(7)) < 10 ||
          item.price !== 20
      )
    )
      throw new Error(
        "Only missing exact cards from all pages may be published"
      );
    results.push(
      `${locale}: sale, cancellation, preference, 200% zoom, all filtered pages, ownership badges, numeric-only entry, 75-card bulk prices, compact pagination, missing-price editing, total, retry and 65 missing cards across pages passed`
    );
  }
  items = [
    { ...make(), demand: 2, ownedCount: 1, copies: make().copies.slice(0, 1) }
  ];
  const preview = origin + "/design-system/market-requests-preview";
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto(preview);
  const section = page.locator(".yk-market-requests");
  const compare = section.getByRole("button", { name: "Voir les 2 offres" });
  const back = section.getByRole("button", {
    name: "← Voir toutes les demandes"
  });
  await compare.click();
  await back.click();
  await back.waitFor({ state: "hidden" });
  await compare.click();
  await back.waitFor();
  await section.locator(".yk-request-tile .yk-bid-quick").click();
  const last = page
    .locator("dialog[open]")
    .filter({ has: page.locator(".yk-request-warning") });
  const sell = last.locator(".yk-bid-quick");
  if (!(await sell.isDisabled())) throw new Error("Missing last copy guard");
  await last.getByRole("checkbox").check();
  if (!(await sell.isEnabled()))
    throw new Error("Last copy confirmation did not enable selling");
  await sell.click();
  await last.waitFor({ state: "hidden" });
  if (!sales.p_allow_last || sales.p_sales[0].price !== 8000)
    throw new Error("Missing price or consent");
  items = [
    make(),
    {
      ...make(),
      id: "next",
      card: { ...card, id: "second" },
      copies: [{ ...make().copies[1], id: "other" }],
      ownedCount: 2
    }
  ];
  await page.goto(preview);
  await section.locator(".yk-request-tile").first().waitFor();
  if (await section.locator(".yk-order-pick").count())
    throw new Error("Bulk controls must stay out of individual sales");
  const guideButton = section.locator(".yk-request-info");
  await guideButton.click();
  const guide = page.locator("dialog[open].yk-request-guide");
  await guide.waitFor();
  if ((await guide.locator("summary").count()) !== 5)
    throw new Error("Missing request guide topics");
  await guide.locator("summary").last().focus();
  await page.keyboard.press("Enter");
  await guide.locator("details[open] p").waitFor();
  await page.keyboard.press("Escape");
  await guide.waitFor({ state: "hidden" });
  if (!(await guideButton.evaluate(el => document.activeElement === el)))
    throw new Error("Guide focus not restored");
  const tile = section.locator(".yk-request-tile").first();
  if (((await tile.innerText()).match(/8.000/g) ?? []).length !== 1)
    throw new Error("Show the offer price only once per tile");
  await section.getByRole("button", { name: "Vendre mes doublons" }).click();
  const picks = section.locator(".yk-order-pick input");
  await picks.first().check();
  await picks.last().check();
  if (!lastOptions.duplicates || !lastOptions.grouped)
    throw new Error("Only the best offer per duplicate should be selected");
  await section
    .locator(".yk-duplicate-summary")
    .getByText(/15.200/)
    .waitFor();
  await section.getByRole("button", { name: "Vérifier la vente" }).click();
  const review = page
    .locator("dialog[open]")
    .filter({ has: page.locator(".yk-order-review") });
  await review.getByText(/16.000/).waitFor();
  const saleRows = review.locator(".yk-sale-row");
  if (
    (await saleRows.count()) !== 2 ||
    (await saleRows.locator("img").count()) !== 2
  )
    throw new Error("Missing card previews in the sale review");
  if (await saleRows.last().getByRole("combobox").count())
    throw new Error("Do not offer a choice when only one copy can be sold");
  const copyChoice = saleRows.first().getByRole("combobox");
  if ((await copyChoice.inputValue()) !== "copy-2")
    throw new Error("Unexpected default duplicate");
  await copyChoice.selectOption("copy-1");
  await review.getByRole("button", { name: "Retour" }).click();
  await review.waitFor({ state: "hidden" });
  await section.getByRole("button", { name: "Vérifier la vente" }).click();
  await review.getByText(/16.000/).waitFor();
  if ((await copyChoice.inputValue()) !== "copy-1")
    throw new Error("Going back must preserve the chosen duplicate");
  if (await review.evaluate(el => el.scrollWidth > el.clientWidth))
    throw new Error("Review overflow");
  await review.getByRole("button", { name: "Confirmer" }).click();
  await review.waitFor({ state: "hidden" });
  if (sales.p_allow_last || sales.p_sales.length !== 2)
    throw new Error("Sold a last copy in a batch");
  if (
    sales.p_sales[0].copy_id !== "copy-1" ||
    sales.p_sales[1].copy_id !== "other"
  )
    throw new Error("Wrong copies sold after the review");
  const originalItems = items;
  // A change during review must never silently sell an old quote or another copy.
  items = [
    make(),
    { ...make(), id: "next", card: { ...card, id: "second", name: "Second" } }
  ];
  await page.goto(preview);
  await section.locator(".yk-request-bulk-start").click();
  await section.locator(".yk-duplicate-select").click();
  const bar = section.locator(".yk-duplicate-summary");
  await bar.getByText(/15.200/).waitFor();
  await bar.locator("button").click();
  await review.waitFor();
  const previousSale = sales;
  items[0].price = 8100;
  items[0].net = 7695;
  const confirm = review.getByRole("button", {
    name: "Confirmer la vente",
    exact: true
  });
  await confirm.click();
  const accept = review.locator(".yk-sale-notice input");
  await accept.waitFor();
  if (sales !== previousSale || (await confirm.isEnabled()))
    throw new Error("Quote changed without reconfirmation");
  await review
    .locator(".yk-sale-total")
    .getByText(/16.100/)
    .waitFor();
  await review
    .locator(".yk-sale-total strong")
    .filter({ hasText: /15.295/ })
    .waitFor();
  await accept.check();
  items[0].copies = [];
  await confirm.click();
  await review.locator(".yk-sale-total").getByText(/8.000/).waitFor();
  if (
    sales !== previousSale ||
    (await confirm.isEnabled()) ||
    (await saleRows.count()) !== 1
  )
    throw new Error("Unavailable copy kept or valid order lost");
  await saleRows.locator(".yk-sale-cost button").click();
  await review.waitFor({ state: "hidden" });
  await bar.locator("button:disabled").waitFor();
  items = originalItems;
  items = items.map(x => ({ ...x, mine: true, status: "open", copies: [] }));
  await page.goto(preview + "?view=mine");
  await section
    .locator(".yk-order-dashboard")
    .getByRole("button", { name: /Actives/ })
    .click();
  await section
    .getByText("Sélectionner toutes les demandes actives filtrées")
    .click();
  await section
    .locator(".yk-order-batch")
    .getByText("Modifier le prix")
    .click();
  await review.locator("input").fill("8100");
  await review.getByText(/200 Karas/).waitFor();
  await review.getByRole("button", { name: "Confirmer" }).click();
  await review.waitFor({ state: "hidden" });
  if (
    management.p_action !== "edit" ||
    management.p_items.length !== 2 ||
    management.p_items.some(x => x.next_price !== 8100)
  )
    throw new Error("Bulk price was not applied");
  await section.getByText("Filtrer par classeur").click();
  await page
    .locator("dialog[open]")
    .getByText("Test Binder", { exact: true })
    .first()
    .click();
  await section
    .locator(".yk-order-dashboard")
    .getByText("Test Binder")
    .waitFor();
  await section
    .getByText("Sélectionner toutes les demandes actives filtrées")
    .click();
  await section
    .locator(".yk-order-batch")
    .getByText("Annuler et rembourser")
    .click();
  await review.getByRole("button", { name: "Confirmer" }).click();
  await review.waitFor({ state: "hidden" });
  if (
    management.p_action !== "cancel" ||
    lastOptions.binder !== "Test Binder" ||
    lastOptions.status !== "open"
  )
    throw new Error("Missing binder or status scope");
  results.push(
    "393px: grouped detail, last copy consent, batch sell, edit and binder cancellation"
  );
  if (failures.length) throw new Error(failures.join("\n"));
  return results;
}
