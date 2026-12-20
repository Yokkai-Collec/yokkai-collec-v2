import runpy
import unittest
from pathlib import Path
from unittest.mock import Mock


class DatabaseTests(unittest.TestCase):
    def test_shared_memory(self):
        check = runpy.run_path(str(Path(__file__).with_name("yokkai-monitor")))["check_shm"]
        for used, expected in [(79, []), (80, [1]), (95, [2])]:
            check.__globals__["run"] = Mock(return_value=(0, f"shm 100 {used} {100-used} {used}% /dev/shm", ""))
            issues, metrics = [], {}
            check(issues, metrics, [])
            self.assertEqual([i[1] for i in issues], expected)
            self.assertEqual(metrics["shmUsedBytes"], used * 1024)
            self.assertEqual(metrics["shmTotalBytes"], 102400)
        check.__globals__["run"] = Mock(return_value=(124, "", "timeout"))
        issues = []
        check(issues, {}, [])
        self.assertEqual(issues[0][0], "db.shmUnavailable")
