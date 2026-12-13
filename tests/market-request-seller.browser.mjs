// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Evaluated by playwright-cli run-code.
async function sellerAlert(page) {
  const origin = "http://127.0.0.1:3118";
  const id = "2570d376-cdad-48e0-a352-d279a3b15bca";
  const createdAt = new Date().toISOString();
  const rpc =
    /^http:\/\/127\.0\.0\.1:47321\/rest\/v1\/rpc\/(list_notifications|mark_notification_read|browse_market_requests|sell_request_copies|fill_market_request)$/;
  const results = [];
  const cards = ["HISOKA", "ASTA", "SHANKS", "NEZUKO", "BATMAN", "MAKIMA"].map(
    name => ({
      name,
      rarity: "LR",
      shiny: false,
      isEvolved: false,
      image:
        "/assets/events/christmas/cards/" +
        name.toLowerCase() +
        (name === "HISOKA" ? ".jpg" : ".webp")
    })
  );
  let count,
    read,
    stale,
    sold = false;
  const respond = async route => {
    const req = route.request();
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "POST,OPTIONS"
    };
    if (req.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    const json = data => route.fulfill({ json: data, headers });
    if (/sell_request_copies|fill_market_request/.test(req.url())) {
      sold = true;
      return route.abort();
    }
    if (req.url().endsWith("mark_notification_read")) {
      read = req.postDataJSON().p_notification_id;
      return json(true);
    }
    if (req.url().endsWith("list_notifications")) {
      return json({
        progressUnread: 0,
        items: [
          {
            id,
            type: "market_request_open",
            createdAt,
            readAt: read ? createdAt : null,
            cardName: "HISOKA",
            karaAmount: 850,
            requestCount: count,
            requestCards: cards.slice(0, Math.min(4, count))
          },
          {
            id: "reward",
            type: "referral_event_tier",
            referralReward: 100,
            createdAt,
            readAt: null
          }
        ]
      });
    }
    const items =
      req.postDataJSON().p_notice === id && !stale
        ? cards.slice(0, count).map(({ name, image }, i) => ({
            id: name,
            buyerId: "buyer",
            buyer: { pseudo: "Acheteur", avatarUrl: null, profileStyle: {} },
            mine: false,
            price: 850 - i * 100,
            net: 850 - i * 100 - Math.floor((850 - i * 100) / 20),
            status: "open",
            refundPending: false,
            createdAt,
            expiresAt: new Date(Date.now() + 86400000).toISOString(),
            saleId: null,
            card: {
              id: name,
              name,
              rarity: "LR",
              category: "Anime",
              anime: "Christmas",
              image,
              shiny: false,
              isEvolved: false
            },
            copies: [{ id: "copy-" + i, obtainedAt: createdAt }]
          }))
        : [];
    return json({ items, notificationsEnabled: true });
  };
  await page.route(rpc, respond);
  try {
    for (const [locale, width] of [
      ["en", 1440],
      ["fr", 320],
      ["en", 375],
      ["fr", 768],
      ["en", 1024],
      ["fr", 393]
    ]) {
      count = width === 320 || width === 393 ? 6 : locale === "fr" ? 2 : 1;
      read = null;
      stale = false;
      await page.context().addCookies([
        {
          name: "yokkai_locale",
          value: "v1:manual:" + locale + ":seen",
          url: origin
        }
      ]);
      await page.setViewportSize({ width, height: 852 });
      await page.goto(origin + "/market/requests");
      await page
        .locator('button[aria-controls="notifications-panel"]')
        .click({ timeout: 15000 });
      const link = page
        .locator('[data-notification-kind="request-offer"] a')
        .filter({ hasText: "850" });
      await link.waitFor({ timeout: 7000 });
      if (
        !(await link.innerText()).includes(
          count > 1 ? count + " demandes" : "HISOKA"
        )
      )
        throw Error(await link.innerText());
      await link.locator(".yk-offer-icon .yk-karas-gem").waitFor();
      const reward = page.locator('[data-notification-kind="mission"]');
      if (
        !(await reward.innerText()).includes("✦") ||
        (await reward.locator(".yk-offer-icon").count())
      )
        throw Error("Mission icon changed");
      const previews = link.locator(".yk-notification-cards");
      await previews.waitFor();
      if ((await previews.locator("img").count()) !== Math.min(count, 4))
        throw Error("Preview count");
      await previews
        .locator("img")
        .evaluateAll(images =>
          Promise.all(images.map(image => image.decode()))
        );
      if (count > 4 && !(await previews.innerText()).includes("+2"))
        throw Error("Hidden cards count");
      if (
        await previews.evaluate(
          row =>
            row.scrollWidth > row.clientWidth ||
            Array.from(row.children).some(
              c => c.getBoundingClientRect().right > innerWidth
            )
        )
      )
        throw Error("Preview overflow");
      await link.click();
      await page.waitForURL(origin + "/market/requests?notice=" + id, {
        timeout: 10000
      });
      const buttons = page.locator(".yk-request-list .yk-bid-quick");
      await buttons.first().waitFor({ timeout: 10000 });
      if (read !== id || (await buttons.count()) !== count || sold)
        throw Error("Unexpected seller flow");
      if (
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth
        )
      )
        throw Error("Overflow");
      if (width === 1440) {
        const overflow = await page.evaluate(() => {
          document.documentElement.style.zoom = "2";
          const wide =
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth;
          document.documentElement.style.zoom = "";
          return wide;
        });
        if (overflow) throw Error("200% zoom overflow");
      }
      await buttons.first().click();
      const dialog = page.locator("dialog.yk-request-sale-modal[open]");
      await dialog.waitFor({ timeout: 5000 });
      if (!(await dialog.innerText()).includes("850"))
        throw Error("Missing offer price");
      await dialog.getByText(/808 Karas/).waitFor();
      await page.keyboard.press("Escape");
      stale = true;
      await page.reload();
      await page
        .getByText(
          locale === "fr"
            ? "Tu n’as plus de carte"
            : "These requests have closed",
          { exact: false }
        )
        .waitFor({ timeout: 10000 });
      await page
        .getByRole("link", {
          name:
            locale === "fr" ? "Voir toutes les demandes" : "View all requests"
        })
        .click();
      await page.waitForURL(origin + "/market/requests", { timeout: 10000 });
      if (sold) throw Error("Unexpected sale");
      results.push([locale, width, count, "ok"]);
    }
  } finally {
    await page.unroute(rpc, respond);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(origin + "/market/requests");
  }
  return results;
}
