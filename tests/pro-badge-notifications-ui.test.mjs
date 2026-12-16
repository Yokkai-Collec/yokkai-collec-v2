import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createTranslator } from "next-intl";
import { fixture } from "./helpers/pr5-render.mjs";

test("the bell shows the earned badge, total months and settings link in both languages", () => {
  for (const locale of ["en", "fr"]) {
    const { notificationItem } = fixture(locale).page(
      "lib/notification-item.ts"
    );
    const messages = JSON.parse(
      readFileSync("messages/" + locale + ".json", "utf8")
    );
    const translate = namespace =>
      createTranslator({ locale, messages, namespace });
    const names = translate("loyalty.names");
    const item = month =>
      notificationItem(
        { id: "notice", type: "pro_badge_unlocked", proBadgeMonth: month },
        translate("topbar"),
        "now",
        undefined,
        undefined,
        undefined,
        undefined,
        names
      );
    for (let i = 0; i < 13; i++) {
      const n = item(i);
      assert.equal(n.kind, "pro-badge");
      assert.equal(n.href, "/settings#subscription");
      assert.ok(n.text.includes(names("tier" + i)));
      assert.ok(n.title.includes("PRO"));
      assert.ok(n.proBadgeSrc.startsWith("/loyalty/"));
      assert.ok(
        readFileSync("public" + n.proBadgeSrc, "utf8").includes("<svg")
      );
    }
    assert.ok(!item(0).text.includes("0"));
    assert.equal(
      item(4).text,
      locale === "fr"
        ? "Tu as débloqué Platine après 4 mois de PRO."
        : "You unlocked Platinum after 4 months of PRO."
    );
    assert.equal(item(12).proBadgeSrc, "/loyalty/still/monarque.svg");
    assert.equal(item(13).proBadgeSrc, undefined);
    assert.ok(!item(undefined).text.includes("undefined"));
  }
});
