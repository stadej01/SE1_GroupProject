from pathlib import Path
from unittest import TestCase

from dialogue_graph import build_graph, compile_to_json, parse_markdown_to_ast


class SyntaxGuideTests(TestCase):
    def test_every_lesson_and_the_reference_parse_build_and_export(self):
        fixtures = Path(__file__).resolve().parents[2] / "fixtures"
        paths = [fixtures / "tutorial" / f"lesson-{number}.md" for number in range(1, 8)]
        for path in [*paths, fixtures / "syntax-reference.md"]:
            with self.subTest(script=path.name):
                ast = parse_markdown_to_ast(path.read_text(encoding="utf-8"))
                self.assertEqual(ast["diagnostics"], [])
                graph = build_graph(ast)
                exported, warnings = compile_to_json(ast)
                self.assertEqual(graph["diagnostics"], warnings)
                if path.name == "lesson-1.md":
                    # The learner adds the starting node in the second lesson.
                    self.assertEqual(len(warnings), 1)
                    self.assertEqual(warnings[0]["severity"], "warning")
                    self.assertIn("Starting nodes have not been allocated", warnings[0]["message"])
                else:
                    self.assertEqual(warnings, [])
                self.assertEqual(len(exported["nodes"]), len(graph["nodes"]))
