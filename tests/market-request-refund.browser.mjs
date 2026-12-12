// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Evaluated by playwright-cli run-code.
async function requestRefund(page) {
  const origin = "http://127.0.0.1:3118";
  const results = [];
  let notices = [],
    read = [];
  const rpc =
    /^http:\/\/127\.0\.0\.1:47321\/rest\/v1\/rpc\/(list_notifications|mark_notification_read)$/;
  const respond = async route => {
    const req = route.request();
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "POST,OPTIONS"
    };
    if (req.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    if (req.url().endsWith("mark_notification_read")) {
      read.push(req.postDataJSON().p_notification_id);
      return route.fulfill({ json: true, headers });
    }
    return route.fulfill({
      headers,
      json: {
        progressUnread: 0,
        items: notices.map(n => ({
          ...n,
          readAt: read.includes(n.id) ? new Date().toISOString() : null
        }))
      }
    });
  };
  await page.route(rpc, respond);
  try {
    for (const [locale, width] of [
      ["fr", 393],
      ["en", 1440],
      ["fr", 320]
    ]) {
      read = [];
      const info = {
        id: "refund",
        type: "market_request_locked",
        cardName: "FRANKY",
        karaAmount: 850,
        createdAt: new Date().toISOString()
      };
      notices = [info, { ...info, id: "other", type: "market_request_open" }];
      if (width === 320)
        notices.push({
          ...info,
          id: "second",
          cardName: "NAMI",
          type: "market_request_unavailable"
        });
      if (width === 1440) {
        notices[0] = {
          ...info,
          karaAmount: 950,
          refundCards: [
            { name: "FRANKY", amount: 850 },
            { name: "NAMI", amount: 100 }
          ]
        };
      }
      await page.context().addCookies([
        {
          name: "yokkai_locale",
          value: "v1:manual:" + locale + ":seen",
          url: origin
        }
      ]);
      await page.setViewportSize({ width, height: 852 });
      await page.goto(origin + "/market/requests");
      const popup = page.locator("dialog.yk-request-refund[open]");
      await popup.waitFor({ timeout: 15000 });
      if (width === 1440) await popup.locator("summary").click();
      const body = await popup.innerText();
      if (
        !body.includes("FRANKY") ||
        !body.includes("850") ||
        !body.includes(locale === "fr" ? "verrouillé" : "unlocked") ||
        (width === 1440 && (!body.includes("950") || !body.includes("NAMI"))) ||
        (width === 320 && !body.includes("NAMI"))
      )
        throw Error(body);
      if (
        await popup.evaluate(
          d =>
            d.scrollWidth > d.clientWidth ||
            d.getBoundingClientRect().right > innerWidth
        )
      )
        throw Error("Popup overflow");
      await popup.evaluate(d =>
        Promise.all(d.getAnimations().map(a => a.finished.catch(() => {})))
      );
      if (
        !(await popup.evaluate(
          d => getComputedStyle(d).opacity === "1" && d.matches(":modal")
        ))
      )
        throw Error("Refund is not visible");
      await page.screenshot({
        animations: "disabled",
        path: ".playwright-cli/refund-" + width + ".png"
      });
      const ack = page.waitForResponse(
        res =>
          res.url().endsWith("mark_notification_read") &&
          res.request().method() === "POST"
      );
      await popup
        .getByRole("button", { name: locale === "fr" ? "Compris" : "Got it" })
        .click();
      await ack;
      await popup.waitFor({ state: "detached" });
      await page.waitForTimeout(300);
      if (
        read.sort().join(",") !== (width === 320 ? "refund,second" : "refund")
      )
        throw Error("Read unrelated notification or missed refund");
      notices[0] = {
        ...info,
        karaAmount: 925,
        refundCards: [
          { name: "FRANKY", amount: 850 },
          { name: "BROOK", amount: 75 }
        ]
      };
      const feed = page.waitForResponse(
        res =>
          res.url().endsWith("list_notifications") &&
          res.request().method() === "POST"
      );
      await page.reload();
      await feed;
      await page.waitForTimeout(450);
      if (await popup.count()) throw Error("Repeated refund popup");
      await page.locator('button[aria-controls="notifications-panel"]').click();
      const entry = page
        .locator('[data-notification-kind="request-refund"]')
        .filter({ hasText: "925" });
      await entry.locator("a").click();
      await popup.getByText("BROOK", { exact: true }).waitFor();
      if (!(await popup.innerText()).includes("925"))
        throw Error("Refund total missing");
      await page.keyboard.press("Escape");
      await popup.waitFor({ state: "detached" });
      results.push([locale, width, "ok"]);
    }
  } finally {
    await page.unroute(rpc, respond);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(origin + "/market/requests");
  }
  return results;
}
