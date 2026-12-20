import runpy
import unittest
from pathlib import Path
from unittest.mock import Mock


class MarketAlertTests(unittest.TestCase):
    def test_delivery(self):
        monitor = runpy.run_path(str(Path(__file__).with_name("yokkai-monitor")))
        notify = monitor["notify_market"]
        context = notify.__globals__
        post = context["discord"] = Mock(return_value=(204, {}))
        metrics = context["METRICS"]["db"] = {}
        cfg = {"MARKET_ALERT_WEBHOOK_URL": "test"}
        state = {}

        def tick(retrying, isolated):
            context["psql"] = lambda _: [(retrying, isolated)]
            issues = []
            monitor["check_market_alerts"](issues, metrics)
            previous = state.copy()
            notify(cfg, previous, state, {k: {"lvl": l, "msg": m} for k, l, m in issues})

        tick(0, 0)
        post.assert_not_called()
        tick(1, 0)
        tick(2, 0)
        post.assert_called_once()
        post.return_value = (500, {})
        tick(0, 1)
        self.assertEqual(state["marketSent"], monitor["WARN"])
        post.return_value = (204, {})
        tick(0, 1)
        self.assertEqual(state["marketSent"], monitor["CRIT"])
        metrics.clear()
        notify(cfg, state.copy(), state, {})
        self.assertEqual(post.call_count, 3)
        tick(0, 0)
        tick(0, 0)
        self.assertEqual(post.call_count, 4)
        self.assertEqual(state["marketSent"], monitor["OK"])


if __name__ == "__main__":
    unittest.main()
