import ast
import unittest
from pathlib import Path
from app.core import readiness


class ReadinessTests(unittest.TestCase):
    def test_storage_failure_precedes_partial_availability(self):
        def inspect():
            return {"volume": False, "space": True, "schema": True,
                    "worker": False, "parser": False, "index": False}
        self.assertEqual(readiness(inspect)["state"], "저장 불가")
        self.assertEqual(readiness(lambda: {**inspect(), "volume": True})["state"], "일부 기능 제한")

    def test_core_has_no_external_imports(self):
        nodes = ast.walk(ast.parse(Path("app/core.py").read_text()))
        self.assertFalse(any(isinstance(n, (ast.Import, ast.ImportFrom)) for n in nodes))

    def test_application_dependencies_do_not_form_a_cycle(self):
        modules = {p.stem:p for p in Path("app").glob("*.py")}
        edges = {name:set() for name in modules}
        for name, path in modules.items():
            for node in ast.walk(ast.parse(path.read_text())):
                if isinstance(node, ast.ImportFrom) and node.level == 1 and node.module in modules:
                    edges[name].add(node.module)
        def check(name, stack):
            self.assertNotIn(name, stack)
            for dependency in edges[name]:
                check(dependency, stack | {name})
        for module in modules:
            check(module, set())
