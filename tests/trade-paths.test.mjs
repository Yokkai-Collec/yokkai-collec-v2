import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { readRpcPages } from "../lib/data/rpc-pages.mjs";
import {
  intl,
  gameMessages,
  socialMessages,
  loadLocaleModule
} from "./helpers/i18n.mjs";
const require = createRequire(import.meta.url);
const friend = "f9100000-0000-4000-8000-000000000001";
function load(file, mocks) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX
      }
    }).outputText,
    {
      exports,
      process: { env: { NODE_ENV: "test" } },
      console,
      document: { visibilityState: "visible" },
      require: mocks
    }
  );
  return exports;
}
function apiHarness({
  rpc = async () => ({ data: true, error: null }),
  enrich = async cards => cards
} = {}) {
  const invalidations = [];
  const api = load("lib/data/trades.ts", name => {
    if (name === "@/lib/data/trade-offer-ownership")
      return {
        withTradeOfferOwnership: (_offers, enriched) => enriched
      };
    if (name === "@/lib/data/trade-context")
      return load("lib/data/trade-context.ts", () => ({}));
    if (name === "@/utils/supabase/client")
      return { createClient: () => ({ rpc }) };
    if (name === "@/lib/data/cards")
      return {
        withLiveCardFranchises: enrich,
        invalidatePlayerSnapshots: scopes => invalidations.push(scopes)
      };
    if (name === "@/lib/data/rpc-pages.mjs") return { readRpcPages };
    if (name.startsWith("@/messages/"))
      return {
        default: JSON.parse(readFileSync(name.replace("@/", ""), "utf8"))
      };
    throw Error(name);
  });
  return { api, invalidations };
}
test("trade context enriches both inventories in a single batch without changing instance ownership or snapshots", async () => {
  const own = [{ id: "same", instanceId: "own", customImageUrl: "own.png" }],
    other = [
      { id: "same", instanceId: "friend", customImageUrl: "friend.gif" }
    ];
  let calls = 0;
  const { api } = apiHarness({
    rpc: async (name, args) => {
      if (name === "get_trade_context_compact")
        return { data: null, error: { code: "PGRST202" } };
      assert.equal(name, "get_trade_context");
      assert.equal(args.p_friend_id, friend);
      return {
        data: {
          friend: { id: friend, pseudo: "Friend" },
          balance: 42,
          ownCards: own,
          friendCards: other
        },
        error: null
      };
    },
    enrich: async cards => {
      calls++;
      assert.deepEqual(
        Array.from(cards, c => c.instanceId),
        ["own", "friend"]
      );
      return cards.map(c => ({ ...c, anime: "Live franchise" }));
    }
  });
  const result = await api.getTradeContext(friend);
  assert.equal(calls, 1);
  assert.equal(result.balance, 42);
  assert.equal(result.ownCards[0].instanceId, "own");
  assert.equal(result.friendCards[0].instanceId, "friend");
  assert.equal(result.ownCards[0].customImageUrl, "own.png");
  assert.equal(result.friendCards[0].customImageUrl, "friend.gif");
  assert.equal(own[0].anime, undefined);
});
test("compact trade context preserves copy data and ownership without a second request", async () => {
  const { api } = apiHarness({
    rpc: async (name, args) => {
      assert.equal(name, "get_trade_context_compact");
      assert.equal(args.p_friend_id, friend);
      return {
        data: {
          friend: { id: friend, pseudo: "Friend" },
          balance: 42,
          catalogue: [
            ["card", "Name", "Anime", " License ", "LR", "front.webp"]
          ],
          own: [["a", 0, 7, "2026-11-29T00:00:00Z", "custom.webp", "folder"]],
          other: [["b", 0, 0, "2026-11-29T00:00:00Z", null, null]],
          owned: [[0, 3, 2]],
          friendOwned: [[0, 1, 4]]
        },
        error: null
      };
    },
    enrich: () =>
      assert.fail("compact data already includes current franchises")
  });
  const context = await api.getTradeContext(friend);
  const [own] = context.ownCards;
  assert.equal(own.id, "card");
  assert.equal(own.instanceId, "a");
  assert.equal(own.anime, "License");
  assert.equal(own.catalogueImage, "front.webp");
  assert.equal(own.customImageUrl, "custom.webp");
  assert.equal(own.folderId, "folder");
  assert.ok(own.shiny && own.isEvolved && own.isFirstOwner);
  assert.equal(context.friendCards[0].instanceId, "b");
  assert.equal(context.friendCards[0].shiny, false);
  assert.equal(context.friendOwnedVariants[0].count, 4);
  assert.equal(context.friendOwnedVariants[0].shiny, true);
  assert.equal(context.friendOwnedVariants[0].isEvolved, false);
  assert.equal(context.ownedVariants[0].count, 2);
  assert.equal(context.ownedVariants[0].isEvolved, true);
});

test("a successful SQL decline returning false is success to conversation callers; acceptance is not forged", async () => {
  for (const action of ["accept", "decline"]) {
    const { api, invalidations } = apiHarness({
      rpc: async (name, args) => {
        assert.equal(name, "respond_trade_offer");
        assert.equal(args.p_action, action);
        return { data: false, error: null };
      }
    });
    assert.equal(
      await api.respondTradeOffer("offer", action),
      action === "decline"
    );
    assert.equal(invalidations.length, 0);
  }
  const { api, invalidations } = apiHarness();
  assert.equal(await api.respondTradeOffer("offer", "accept"), true);
  assert.deepEqual(Array.from(invalidations[0]), ["collection", "balance"]);
  const rejected = apiHarness({
    rpc: async () => ({ data: null, error: { message: "TRADE_NOT_PENDING" } })
  });
  await assert.rejects(
    rejected.api.respondTradeOffer("offer", "decline"),
    /no longer pending/
  );
});
function componentHarness(
  adapter,
  props = {},
  lookupEdition = async () => undefined
) {
  const state = [],
    effects = [];
  let poll;
  let index = 0,
    dirty = true,
    tree;
  const same = (a, b) =>
    a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const hooks = {
    useSyncExternalStore(_subscribe, _getSnapshot, getServerSnapshot) {
      return getServerSnapshot();
    },
    useState(initial) {
      const i = index++;
      state[i] ??= {
        value: typeof initial === "function" ? initial() : initial
      };
      return [
        state[i].value,
        v => {
          state[i].value = typeof v === "function" ? v(state[i].value) : v;
          dirty = true;
        }
      ];
    },
    useRef(initial) {
      const i = index++;
      return (state[i] ??= { current: initial });
    },
    useMemo(fn, deps) {
      const i = index++;
      if (!state[i] || !same(state[i].deps, deps))
        state[i] = { deps, value: fn() };
      return state[i].value;
    },
    useEffect(fn, deps) {
      const i = index++;
      if (!state[i] || !same(state[i].deps, deps)) {
        effects.push(() => {
          state[i]?.cleanup?.();
          state[i] = { deps, cleanup: fn() };
        });
      }
    },
    useId: () => "id-" + index++
  };
  const ui = Object.fromEntries(
    [
      "Avatar",
      "Button",
      "Chip",
      "Feedback",
      "Karas",
      "Modal",
      "StatusPill",
      "Tabs"
    ].map(n => [n, Object.defineProperty(() => null, "name", { value: n })])
  );
  const { api } = apiHarness();
  const { createDemandPager } = load("lib/data/demand-pages.ts", () => ({}));
  const translators = new Map();
  const scopedIntl = {
    ...intl,
    useTranslations(namespace) {
      if (!translators.has(namespace))
        translators.set(namespace, intl.useTranslations(namespace));
      return translators.get(namespace);
    }
  };
  const { TradesPanel } = load("components/trades.tsx", name => {
    if (name === "react") return hooks;
    if (name === "react/jsx-runtime") return require(name);
    if (name === "next-intl") return scopedIntl;
    if (name === "@/i18n/game-messages") return gameMessages;
    if (name === "@/i18n/social-messages") return socialMessages;
    if (name === "@/i18n/locale") return loadLocaleModule();
    if (name === "@/components/ui") return ui;
    if (name === "@/components/edition-check")
      return load("components/edition-check.tsx", id => {
        if (id === "react") return hooks;
        if (id === "@/lib/data/mystery-editions") return { lookupEdition };
        return {};
      });
    if (name === "@/components/trade-collection-browser")
      return { CardPicker: function CardPicker() {} };
    if (name === "@/lib/data/trades") return api;
    if (name === "@/lib/data/demand-pages") return { createDemandPager };
    if (name === "@/lib/data/friends")
      return {
        groupFriendships: items => ({
          friends: items.filter(i => i.bucket === "friends").map(i => i.friend),
          incoming: [],
          outgoing: []
        }),
        friendshipItems: lists =>
          lists.friends.map(friend => ({ bucket: "friends", friend }))
      };
    if (name === "@/lib/ui/visible-polling")
      return {
        startVisiblePolling: fn => {
          poll = fn;
          return () => {};
        }
      };
    if (name === "@/components/trade-owned-label") return {};
    if (name === "@/lib/ui/collection-groups")
      return load("lib/ui/collection-groups.ts", () => ({}));
    return {};
  });
  function render() {
    index = 0;
    dirty = false;
    tree = TradesPanel({ adapter, pollIntervalMs: null, ...props });
    return tree;
  }
  function all(root = tree) {
    const found = [];
    function walk(n) {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) {
        n.forEach(walk);
        return;
      }
      found.push(n);
      walk(n.props?.children);
    }
    walk(root);
    return found;
  }
  async function settle() {
    for (let i = 0; i < 12; i++) {
      if (dirty) render();
      effects.splice(0).forEach(f => f());
      await new Promise(r => setImmediate(r));
      if (!dirty && !effects.length) break;
    }
    if (dirty) render();
  }
  render();
  return {
    render,
    settle,
    poll: () => poll?.(),
    all,
    find: name => all().find(n => n.type?.name === name),
    modal: title =>
      all().find(n => n.type === ui.Modal && n.props.title === title)
  };
}
const offer = () => ({
  id: "offer",
  fromUser: friend,
  toUser: "viewer",
  fromPseudo: "Friend",
  toPseudo: "Viewer",
  incoming: true,
  offeredCards: [],
  requestedCards: [],
  offeredKaras: 10,
  requestedKaras: 0,
  status: "pending",
  parentOfferId: null,
  createdAt: "2026-10-29T00:00:00Z"
});
function adapter(overrides = {}) {
  return {
    friendships: async () => ({
      friends: [{ id: friend, pseudo: "Alias", isOnline: true }],
      incoming: [],
      outgoing: []
    }),
    listOffers: async () => [offer()],
    context: async () => ({
      friend: { id: friend, pseudo: "Alias" },
      balance: 100,
      ownCards: [],
      friendCards: []
    }),
    create: async () => "created",
    cancel: async () => true,
    respond: async () => true,
    ...overrides
  };
}
test("trades start with online friends and All allows searching and expanding the complete list", async () => {
  const people = Array.from({ length: 102 }, (_, i) =>
    i
      ? { id: String(i), pseudo: "Player " + i, isOnline: false }
      : { id: friend, pseudo: "Alias", isOnline: true }
  );
  const h = componentHarness(
    adapter({
      friendships: async () => ({ friends: people, incoming: [], outgoing: [] })
    })
  );
  const chips = () => h.all().filter(n => n.type?.name === "Chip");
  const amount = () =>
    h.all().find(n => n.type === "input" && n.props.type === "number");
  const back = () => h.all().find(n => n.props?.className === "yk-trade-back");
  const more = () =>
    h.all().find(n => n.props?.className === "yk-more-partners");
  const collapse = () =>
    h.all().find(n => n.props?.className === "yk-collapse-partners");
  const search = value =>
    h
      .all()
      .find(n => n.props?.type === "search")
      .props.onChange({ target: { value } });
  const filters = () =>
    h.all().find(n => n.props?.className === "yk-partner-filters").props
      .children;
  await h.settle();
  assert.equal(filters()[0].props["aria-pressed"], true);
  assert.equal(filters()[1].props["aria-pressed"], false);
  assert.deepEqual(
    chips().map(chip => chip.props["aria-label"]),
    ["Alias"]
  );
  filters()[1].props.onClick();
  await h.settle();
  assert.equal(filters()[1].props["aria-pressed"], true);
  assert.equal(chips().length, 20);
  assert.equal(more().props.children[0], "Show 20 more friends");
  assert.equal(collapse(), undefined);
  search("player 101");
  await h.settle();
  assert.equal(chips().length, 1);
  assert.equal(chips()[0].props["aria-label"], "Player 101");
  assert.equal(more(), undefined);
  search("");
  await h.settle();
  for (const count of [40, 60, 80, 100, 102]) {
    assert.equal(
      more().props.children[0],
      count === 102 ? "Show 2 more friends" : "Show 20 more friends"
    );
    more().props.onClick();
    await h.settle();
    assert.equal(chips().length, count);
    assert.equal(collapse().props.children[0], "Show fewer");
  }
  assert.equal(more(), undefined);
  collapse().props.onClick();
  await h.settle();
  assert.equal(chips().length, 20);
  more().props.onClick();
  await h.settle();
  assert.equal(chips().length, 40);
  chips()[0].props.onClick();
  await h.settle();
  assert.equal(chips().length, 0);
  amount().props.onChange({ target: { value: "30" } });
  await h.settle();
  back().props.onClick();
  await h.settle();
  assert.equal(chips().length, 40);
  assert.equal(back(), undefined);
  assert.equal(amount(), undefined);
  assert.ok(!h.all().some(n => n.props?.className === "yk-trade-composer"));
  chips()[0].props.onClick();
  await h.settle();
  assert.equal(amount().props.value, "30");
});

test("choosing a friend shows the draft while the collections load and polling does not start a duplicate load", async () => {
  let requests = 0;
  let resolveContext;
  const pending = new Promise(resolve => {
    resolveContext = resolve;
  });
  const h = componentHarness(
    adapter({
      context: () => {
        requests++;
        return pending;
      }
    }),
    { pollIntervalMs: 100 }
  );
  const button = label =>
    h.all().find(n => n.type?.name === "Button" && n.props.children === label);

  await h.settle();
  h.find("Chip").props.onClick();
  h.render();
  assert.ok(h.all().some(n => n.props?.className === "yk-trade-composer"));
  assert.ok(h.all().some(n => n.props?.children === "Trade with Alias"));
  assert.ok(
    h
      .all()
      .some(
        n =>
          n.props?.role === "status" &&
          n.props.children === "Loading collection…"
      )
  );
  assert.equal(button("Add cards from my collection").props.disabled, true);
  assert.equal(button("Browse cards from Alias").props.disabled, true);
  assert.equal(button("Send offer").props.disabled, true);
  h.poll();
  await h.settle();
  assert.equal(requests, 1);

  resolveContext(await adapter().context());
  await h.settle();
  assert.equal(button("Browse cards from Alias").props.disabled, false);
  const openPicker = () =>
    h.all().find(n => n.type?.name === "CardPicker" && n.props.open);
  assert.equal(openPicker(), undefined);
  button("Browse cards from Alias").props.onClick();
  h.render();
  assert.equal(openPicker().props.title, "Choose from Alias's collection");
});

test("targeted review waits for offers, works with a fixed friend, and does not wait for friendship lookup", async () => {
  let resolveOffers,
    friendReads = 0,
    contexts = 0;
  const loaded = new Promise(r => (resolveOffers = r));
  const h = componentHarness(
    adapter({
      friendships: () => {
        friendReads++;
        return new Promise(() => {});
      },
      listOffers: () => loaded,
      context: async () => {
        contexts++;
        return {
          friend: { id: friend, pseudo: "Alias" },
          balance: 100,
          ownCards: [],
          friendCards: []
        };
      }
    }),
    { initialOfferId: "offer", fixedFriendId: friend }
  );
  assert.equal(
    h.modal("Review trade").props.open,
    false,
    "initially nested modal stays closed"
  );
  await h.settle();
  assert.equal(friendReads, 0);
  assert.equal(
    contexts,
    0,
    "reviewing snapshots does not download both inventories"
  );
  resolveOffers([offer()]);
  await h.settle();
  assert.equal(h.modal("Review trade").props.open, true);
  assert.equal(h.find("TradeReview").props.offer.id, "offer");
  h.find("TradeReview").props.onClose();
  h.render();
  h.find("Tabs").props.onChange("compose");
  await h.settle();
  assert.equal(contexts, 1);
});
test("legacy pseudo links resolve to a canonical friend before filtering received offers", async () => {
  const h = componentHarness(adapter(), {
    fixedFriendId: "Alias",
    initialOfferId: "offer"
  });
  await h.settle();
  assert.equal(h.find("TradeReview").props.offer?.id, "offer");
  h.find("Tabs").props.onChange("received");
  h.render();
  assert.equal(h.find("OfferList").props.offers.length, 1);
});
test("a committed acceptance remains accepted when refresh fails, and double confirmation sends one mutation", async () => {
  let reads = 0,
    responds = 0,
    release;
  const action = new Promise(r => (release = r));
  const h = componentHarness(
    adapter({
      listOffers: async () => {
        if (++reads > 1) throw Error("offline");
        return [offer()];
      },
      respond: async () => {
        responds++;
        return action;
      }
    }),
    { fixedFriendId: friend, initialOfferId: "offer" }
  );
  await h.settle();
  h.find("TradeReview").props.onAccept();
  h.render();
  const confirm = h
    .all(h.modal("This can't be undone"))
    .find(node => node.props?.className === "yk-trade-accept");
  assert.ok(confirm);
  const one = confirm.props.onClick();
  const two = confirm.props.onClick();
  assert.equal(responds, 1);
  release(true);
  await Promise.all([one, two]);
  await h.settle();
  assert.equal(h.find("TradeReview").props.offer.status, "accepted");
  assert.equal(h.modal("This can't be undone").props.open, false);
});

test("received offers accept directly from the list once without opening review or confirmation", async () => {
  let status = "pending",
    calls = 0,
    release;
  const pending = new Promise(resolve => {
    release = resolve;
  });
  const h = componentHarness(
    adapter({
      listOffers: async () => [{ ...offer(), status }],
      respond: async (id, action) => {
        assert.equal(id, "offer");
        assert.equal(action, "accept");
        calls++;
        await pending;
        status = "accepted";
        return true;
      }
    }),
    { fixedFriendId: friend }
  );
  await h.settle();
  h.find("Tabs").props.onChange("received");
  await h.settle();
  const list = h.find("OfferList");
  list.props.onAccept(list.props.offers[0]);
  list.props.onAccept(list.props.offers[0]);
  assert.equal(calls, 1);
  h.render();
  assert.equal(h.find("TradeReview").props.offer, undefined);
  assert.equal(h.modal("This can't be undone").props.open, false);
  release();
  await h.settle();
  assert.equal(h.find("OfferList").props.offers.length, 0);
  h.find("Tabs").props.onChange("sent");
  await h.settle();
  assert.equal(h.find("OfferList").props.onAccept, undefined);
});

test("a pre-acceptance polling response cannot restore Pending; reconciliation waits for a fresh read", async () => {
  let reads = 0,
    release;
  let status = "pending";
  const stale = new Promise(r => (release = r));
  const h = componentHarness(
    adapter({
      listOffers: async () => {
        reads++;
        if (reads === 2) return stale;
        return [{ ...offer(), status }];
      },
      respond: async () => {
        status = "accepted";
        return true;
      }
    }),
    { fixedFriendId: friend, initialOfferId: "offer", pollIntervalMs: 100 }
  );
  await h.settle();
  h.poll();
  await h.settle();
  assert.equal(reads, 2);
  h.find("TradeReview").props.onAccept();
  h.render();
  const confirm = h
    .all(h.modal("This can't be undone"))
    .find(node => node.props?.className === "yk-trade-accept");
  assert.ok(confirm);
  const response = confirm.props.onClick();
  await h.settle();
  assert.equal(h.find("TradeReview").props.offer.status, "accepted");
  release([offer()]);
  await response;
  await h.settle();
  assert.equal(reads, 3);
  assert.equal(h.find("TradeReview").props.offer.status, "accepted");
});
test("send failure preserves a draft; committed send with failed refresh clears it and permits a fresh composer", async () => {
  for (const failSend of [true, false]) {
    let reads = 0,
      creates = 0,
      contexts = 0;
    const h = componentHarness(
      adapter({
        context: async () => {
          contexts++;
          return {
            friend: { id: friend, pseudo: "Alias" },
            balance: 100,
            ownCards: [],
            friendCards: []
          };
        },
        listOffers: async () => {
          if (++reads > 1) throw Error("offline");
          return [offer()];
        },
        create: async () => {
          creates++;
          if (failSend) throw Error("send rejected");
          return "new-offer";
        }
      }),
      { fixedFriendId: friend }
    );
    await h.settle();
    const input = h
      .all()
      .find(n => n.type === "input" && n.props.type === "number");
    input.props.onChange({ target: { value: "9" } });
    h.render();
    const send = h
      .all()
      .find(
        n => n.type?.name === "Button" && n.props.children === "Send offer"
      );
    await send.props.onClick();
    await h.settle();
    assert.equal(creates, 1);
    if (failSend) {
      assert.equal(h.find("Tabs").props.value, "compose");
      assert.equal(
        h.all().find(n => n.type === "input" && n.props.type === "number").props
          .value,
        "9"
      );
    } else {
      assert.equal(h.find("Tabs").props.value, "sent");
      assert.equal(contexts, 1);
      h.find("Tabs").props.onChange("compose");
      await h.settle();
      assert.equal(contexts, 2);
      assert.equal(
        h.all().find(n => n.type === "input" && n.props.type === "number").props
          .value,
        "0"
      );
    }
  }
});

test("collection card links preselect exactly the friend's instance and polling prunes it when unavailable", async () => {
  let available = true;
  const chosen = {
    id: "card",
    instanceId: "chosen",
    name: "Chosen",
    rarity: "LR"
  };
  const h = componentHarness(
    adapter({
      context: async () => ({
        friend: { id: friend, pseudo: "Alias" },
        balance: 100,
        ownCards: [],
        friendCards: available ? [chosen] : []
      })
    }),
    {
      fixedFriendId: "Alias",
      initialRequestedCardId: "chosen",
      pollIntervalMs: 100
    }
  );
  await h.settle();
  const friendLot = () => h.all().filter(n => n.type?.name === "OfferCards")[1];
  assert.equal(h.all().filter(n => n.type?.name === "OfferCards").length, 2);
  assert.equal(friendLot().props.cards[0].instanceId, "chosen");
  available = false;
  h.poll();
  await h.settle();
  assert.equal(friendLot().props.cards.length, 0);
  assert.equal(
    h
      .all()
      .find(n => n.type?.name === "Button" && n.props.children === "Send offer")
      .props.disabled,
    true
  );
});

test("inline removal edits both counteroffer lots without restoring removed copies on polling or changing Karas", async () => {
  const card = instanceId => ({
    id: "same-card",
    instanceId,
    name: "Same card",
    rarity: "SSR",
    obtainedAt: "2026-11-01T00:00:00Z"
  });
  const ownCards = [card("own-one"), card("own-two"), card("own-keep")];
  const friendCards = [card("friend-one"), card("friend-keep")];
  const incoming = {
    ...offer(),
    requestedCards: ownCards,
    offeredCards: friendCards,
    requestedKaras: 15,
    offeredKaras: 40
  };
  let submitted;
  const h = componentHarness(
    adapter({
      listOffers: async () => [incoming],
      context: async () => ({
        friend: { id: friend, pseudo: "Alias" },
        balance: 100,
        ownCards,
        friendCards
      }),
      create: async input => {
        submitted = input;
        return "created";
      }
    }),
    { fixedFriendId: friend, initialOfferId: "offer", pollIntervalMs: 100 }
  );
  await h.settle();
  h.find("TradeReview").props.onCounter();
  await h.settle();
  const lots = () => h.all().filter(n => n.type?.name === "OfferCards");
  lots()[0].props.onRemove(["own-one", "own-two"]);
  lots()[1].props.onRemove(["friend-one"]);
  await h.settle();
  h.poll();
  await h.settle();
  assert.deepEqual(
    Array.from(lots()[0].props.cards, c => c.instanceId),
    ["own-keep"]
  );
  assert.deepEqual(
    Array.from(lots()[1].props.cards, c => c.instanceId),
    ["friend-keep"]
  );
  const send = h
    .all()
    .find(
      n => n.type?.name === "Button" && n.props.children === "Send counteroffer"
    );
  await send.props.onClick();
  await h.settle();
  assert.deepEqual(Array.from(submitted.offeredCardIds), ["own-keep"]);
  assert.deepEqual(Array.from(submitted.requestedCardIds), ["friend-keep"]);
  assert.equal(submitted.offeredKaras, 15);
  assert.equal(submitted.requestedKaras, 40);
  assert.equal(submitted.parentOfferId, "offer");
  assert.equal(
    incoming.requestedCards.length,
    3,
    "the received offer snapshot stays intact"
  );
});

test("prepared trade contexts are reused only for the selected friend and stale requests stay fenced", async () => {
  const { api } = apiHarness();
  const prepared = {
    friendId: friend,
    value: Promise.resolve({ balance: 42 })
  };
  let calls = 0;
  const load = async () => {
    calls++;
    return { balance: 7 };
  };
  const current = () => ({ friendId: friend, requestId: 1 });
  assert.equal(
    (await api.loadTradeContextIfCurrent(load, friend, 1, current, prepared))
      .balance,
    42
  );
  assert.equal(calls, 0);
  assert.equal(
    await api.loadTradeContextIfCurrent(load, friend, 2, current, prepared),
    undefined
  );
  const other = "other";
  assert.equal(
    (
      await api.loadTradeContextIfCurrent(
        load,
        other,
        1,
        () => ({ friendId: other, requestId: 1 }),
        prepared
      )
    ).balance,
    7
  );
  assert.equal(calls, 1);
});

test("a compact trade verifies 10,000 copies without any additional edition lookups", async () => {
  const { expandTradeContext } = load("lib/data/trade-context.ts", () => ({}));
  const calls = [];
  const { useEditionCheck } = load("components/edition-check.tsx", name => {
    if (name === "react")
      return {
        useEffect: fn => fn(),
        useState: initial => [initial, () => {}]
      };
    if (name === "@/lib/data/mystery-editions")
      return {
        lookupEdition: async id => {
          calls.push(id);
        }
      };
    return {};
  });
  const tiers = ["C", "R", "SR", "SSR", "LR"];
  const id = i => "f8100000-0000-4000-8000-" + String(i).padStart(12, "0");
  const closedAt = "2026-12-24T20:00:00Z";
  const compact = {
    catalogue: tiers.map(tier => [tier, tier, "Anime", null, tier, "image"]),
    own: Array.from({ length: 10000 }, (_, i) => [
      id(i),
      i % 5,
      0,
      closedAt,
      null,
      null
    ]),
    other: [[id(10000), 4, 2, closedAt, null, null]],
    owned: []
  };
  const origin = { closedAt, participants: 110 };
  const current = expandTradeContext({
    ...compact,
    mysteryEditions: { [id(3)]: origin, [id(10000)]: origin }
  });
  assert.equal(current.ownCards[3].mysteryEdition, origin);
  assert.equal(current.friendCards[0].mysteryEdition, origin);
  assert.equal(current.friendCards[0].isEvolved, true);
  const ready = useEditionCheck([...current.ownCards, ...current.friendCards]);
  assert.equal(ready.blocked, false);
  assert.equal(ready.specialCount, 2);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, []);

  const old = { ...compact, own: compact.own.slice(0, 5) };
  const legacy = expandTradeContext(old);
  assert.equal(useEditionCheck(legacy.ownCards).blocked, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [id(3), id(4)]);
  const malformed = expandTradeContext({
    ...old,
    mysteryEditions: { [id(3)]: { closedAt, participants: 1 } }
  });
  assert.equal(useEditionCheck(malformed.ownCards).blocked, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [id(3), id(4), id(3)]);
});

test("an unresolved Mystery edition blocks submission until a successful retry", async () => {
  const instanceId = "f8100000-0000-4000-8000-000000000001";
  let release,
    attempts = 0,
    sent = 0;
  const h = componentHarness(
    adapter({
      context: async () => ({
        friend: { id: friend, pseudo: "Alias" },
        balance: 100,
        ownCards: [],
        friendCards: [{ id: "card", instanceId, name: "Choice", rarity: "LR" }]
      }),
      create: async () => {
        sent++;
        return "created";
      }
    }),
    { fixedFriendId: "Alias", initialRequestedCardId: instanceId },
    async id => {
      assert.equal(id, instanceId);
      attempts++;
      if (attempts === 1)
        return new Promise(resolve => {
          release = resolve;
        });
      return { closedAt: "2026-01-01", participants: 100 };
    }
  );
  const button = () =>
    h
      .all()
      .find(
        n => n.type?.name === "Button" && n.props.children === "Send offer"
      );
  const check = () => h.find("OfferCards").props.check;
  await h.settle();
  assert.equal(check().checking, true);
  assert.equal(button().props.disabled, true);
  button().props.onClick();
  assert.equal(sent, 0);
  release(null);
  await h.settle();
  assert.equal(check().failed, true);
  assert.equal(button().props.disabled, true);
  button().props.onClick();
  assert.equal(sent, 0);
  check().retry();
  await h.settle();
  assert.equal(check().origins.get(instanceId).participants, 100);
  assert.equal(button().props.disabled, false);
  button().props.onClick();
  await h.settle();
  assert.equal(sent, 1);
});
