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
    createdPrice = 0;
  const user = {
    id: "10000000-0000-4000-8000-000000000001",
    aud: "authenticated",
    role: "authenticated",
    email: "requests@example.test",
    app_metadata: {},
    user_metadata: { pseudo: "RequestPreview" },
    created_at: "2026-01-01T00:00:00Z"
  };
  const token =
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url"
    ) +
    "." +
    Buffer.from(
      JSON.stringify({
        sub: user.id,
        role: "authenticated",
        aud: "authenticated",
        exp: Math.floor(Date.now() / 1000) + 3600
      })
    ).toString("base64url") +
    ".fixture-signature";
  const session = JSON.stringify({
    access_token: token,
    refresh_token: "fixture-refresh",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: "bearer",
    user
  });
  const cookie = "base64-" + Buffer.from(session).toString("base64url");
  await page.addInitScript(
    ({ session, cookie, user }) => {
      localStorage.setItem(
        "yokkai-referral-reminder-dismissed:" + user.id,
        "1"
      );
      localStorage.setItem("sb-127-auth-token", session);
      document.cookie =
        "sb-127-auth-token=" + cookie + "; path=/; SameSite=Lax";
    },
    { session, cookie, user }
  );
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
    if (name === "browse_market_requests") {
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
    } else if (name === "create_market_request") {
      createdPrice = args.p_price;
      items.push({
        ...make(),
        id: "request-created",
        mine: true,
        price: args.p_price,
        net: args.p_price,
        copies: []
      });
      value = "request-created";
    } else if (name === "cancel_market_request") {
      items.find(r => r.id === args.p_id).status = "cancelled";
      value = "cancelled";
    } else if (name === "set_market_request_notifications") {
      enabled = args.p_enabled;
      value = enabled;
    } else if (name === "search_cards") value = [card];
    else if (name === "cards") value = [{ id: card.id, franchise: card.anime }];
    else if (name === "get_game_info")
      value = {
        user: { id: user.id, name: "RequestPreview" },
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
    const details = section.locator("details");
    await details.locator("summary").click();
    await details.getByRole("searchbox").fill("Hisoka");
    await details
      .getByRole("button", {
        name: locale === "fr" ? "Créer une demande" : "Create a request"
      })
      .click();
    const creation = page.getByRole("dialog", {
      name: locale === "fr" ? "Créer une demande" : "Create a request"
    });
    await creation.getByRole("spinbutton").fill("8000");
    await creation
      .getByRole("button", {
        name:
          locale === "fr"
            ? "Publier et réserver les Karas"
            : "Publish and reserve Karas"
      })
      .click();
    await creation.waitFor({ state: "hidden" });
    if (createdPrice !== 8000) throw new Error("Wrong firm price sent");
    await page.goto(
      origin + "/design-system/market-requests-preview?view=mine"
    );
    await section
      .locator('.yk-market-navigation a[aria-current="page"]')
      .filter({ hasText: locale === "fr" ? "Mes demandes" : "My requests" })
      .waitFor();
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
    const saved = page.waitForResponse(response =>
      response.url().endsWith("/set_market_request_notifications")
    );
    await section.locator(".yk-mobile-filter-trigger").click();
    await section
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
    results.push(
      `${locale}: copy selection, net amount, sale, creation, cancellation, preference and 200% CSS zoom passed`
    );
  }
  if (failures.length) throw new Error(failures.join("\n"));
  return results;
}
