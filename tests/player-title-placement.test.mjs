import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

test("the title picker is restricted to the edit-profile dialog", () => {
  const source = readFileSync(
    new URL("../components/profile-editor.tsx", import.meta.url),
    "utf8"
  );
  const ast = ts.createSourceFile(
    "profile.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const pickers = [];
  function visit(node) {
    if (
      ts.isJsxSelfClosingElement(node) &&
      node.tagName.getText(ast) === "PlayerTitlePicker"
    )
      pickers.push(node);
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.equal(pickers.length, 1);
  const ancestors = [];
  for (let node = pickers[0].parent; node; node = node.parent)
    ancestors.push(node);
  assert.ok(
    ancestors.some(
      node =>
        ts.isBinaryExpression(node) &&
        /mode === "profile"/.test(node.getText(ast))
    )
  );
  assert.ok(
    ancestors.some(
      node =>
        ts.isBinaryExpression(node) &&
        /profile\.unlockedTitleIds/.test(node.getText(ast).replace(/\s+/g, " "))
    )
  );
  const topbar = readFileSync(
    new URL("../components/topbar.tsx", import.meta.url),
    "utf8"
  );
  assert.ok(!topbar.includes("PlayerTitlePicker"));
  const editor = readFileSync(
    new URL("../components/profile-editor.tsx", import.meta.url),
    "utf8"
  );
  assert.ok(
    editor.indexOf("<PlayerTitlePicker") > editor.indexOf('type="file"')
  );
  assert.ok(
    editor.indexOf("<PlayerTitlePicker") < editor.indexOf('t("profileUi.bio")')
  );
  assert.match(editor, /onChange=\{setTitleId\}/);
  const picker = readFileSync(
    new URL("../components/player-title-picker.tsx", import.meta.url),
    "utf8"
  );
  assert.doesNotMatch(picker, /equipPlayerTitle|onSaved|await save/);
});

test("each Prestige Master title has a searchable binder and localized categories", () => {
  const binders = JSON.parse(
    readFileSync(
      new URL("../lib/ui/master-title-binders.json", import.meta.url),
      "utf8"
    )
  );
  for (const locale of ["en", "fr"]) {
    const { playerTitles } = JSON.parse(
      readFileSync(
        new URL("../messages/" + locale + ".json", import.meta.url),
        "utf8"
      )
    );
    assert.deepEqual(
      Object.keys(binders).sort(),
      Object.keys(playerTitles.names)
        .filter(id => id.startsWith("master_"))
        .sort()
    );
    for (const [id, [name, ...categories]] of Object.entries(binders)) {
      assert.ok(name.trim() && categories.length, id);
      for (const category of categories)
        assert.ok(playerTitles.catalog.categories[category], id);
    }
  }
  assert.deepEqual(binders.master_akira_film, ["Akira", "film"]);
  assert.deepEqual(binders.master_akira_anime, ["Akira", "animeManga"]);
  assert.ok(binders.master_rick_and_morty.includes("series"));
  assert.ok(binders.master_rick_and_morty.includes("animeManga"));
});
