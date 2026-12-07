import json
import unittest
from pathlib import Path

from dialogue_graph import (
    GraphValidationError,
    compile_to_json,
    error_log,
    parse_markdown_to_ast,
)
from dialogue_graph.export_schema import validate_export

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures"


def merchant_export():
    markdown = (FIXTURES / "merchant.md").read_text(encoding="utf-8")
    export, _ = compile_to_json(parse_markdown_to_ast(markdown))
    return export


def fields(issues):
    return [issue["field"] for issue in issues]


class ExportContract(unittest.TestCase):
    """US-17: valid exports stay exactly as they are and pass the schema."""

    def test_merchant_export_matches_the_saved_snapshot(self):
        saved = json.loads((FIXTURES / "merchant.export.json").read_text(encoding="utf-8"))
        self.assertEqual(merchant_export(), saved)

    def test_merchant_export_passes_the_schema(self):
        self.assertEqual(validate_export(merchant_export()), [])

    def test_auto_jump_is_required_on_every_node(self):
        export = merchant_export()
        del export["nodes"][0]["auto_jump"]
        self.assertEqual(fields(validate_export(export)), ["nodes[0].auto_jump"])

    def test_auto_jump_must_point_at_a_jump_in_sequence(self):
        export = merchant_export()
        export["nodes"][0]["auto_jump"][0]["sequence_index"] = 0
        self.assertEqual(fields(validate_export(export)), ["nodes[0].auto_jump[0].sequence_index"])

    def test_auto_jump_target_must_be_a_name(self):
        export = merchant_export()
        export["nodes"][0]["auto_jump"][0]["target"] = ""
        self.assertEqual(fields(validate_export(export)), ["nodes[0].auto_jump[0].target"])

    def test_null_condition_and_line_id_are_allowed(self):
        export = merchant_export()
        export["nodes"][0]["choices"][0]["condition"] = None
        export["nodes"][0]["choices"][0]["line_id"] = None
        self.assertEqual(validate_export(export), [])


class SchemaChecks(unittest.TestCase):
    """US-17 AC2: each structural problem is reported with the field that failed."""

    def test_missing_top_level_field_is_named(self):
        export = merchant_export()
        del export["schema_version"]
        self.assertEqual(fields(validate_export(export)), ["schema_version"])

    def test_missing_dialogue_speaker_is_named_with_its_path(self):
        export = merchant_export()
        del export["nodes"][0]["sequence"][0]["speaker"]
        self.assertEqual(fields(validate_export(export)), ["nodes[0].sequence[0].speaker"])

    def test_missing_choice_target_is_named(self):
        export = merchant_export()
        del export["nodes"][0]["choices"][0]["target"]
        self.assertEqual(fields(validate_export(export)), ["nodes[0].choices[0].target"])

    def test_wrong_type_is_named(self):
        export = merchant_export()
        export["nodes"][0]["choices"][0]["target"] = 7
        issues = validate_export(export)
        self.assertEqual(fields(issues), ["nodes[0].choices[0].target"])
        self.assertIn("string", issues[0]["message"])

    def test_unknown_sequence_type_is_named(self):
        export = merchant_export()
        export["nodes"][0]["sequence"][0]["type"] = "shout"
        self.assertEqual(fields(validate_export(export)), ["nodes[0].sequence[0].type"])

    def test_every_problem_is_listed(self):
        export = merchant_export()
        del export["nodes"][0]["sequence"][0]["speaker"]
        export["nodes"][1]["id"] = ""
        self.assertEqual(
            fields(validate_export(export)),
            ["nodes[0].sequence[0].speaker", "nodes[1].id"],
        )


class CompilerBlocksBadStructure(unittest.TestCase):
    def broken_ast(self):
        ast = parse_markdown_to_ast(
            '<!-- start: Node_A -->\n# Node_A\nNarrator: Hello.\n* "Go" -> Node_A\n'
        )
        del ast["nodes"][0]["sequence"][0]["speaker"]
        return ast

    def failure(self, ast):
        with self.assertRaises(GraphValidationError) as raised:
            compile_to_json(ast)
        return raised.exception.diagnostics

    def test_missing_field_blocks_the_export_and_names_it(self):
        error = next(item for item in self.failure(self.broken_ast()) if item["severity"] == "error")
        self.assertEqual(error["field"], "nodes[0].sequence[0].speaker")
        self.assertEqual(error["node_id"], "Node_A")
        self.assertEqual(error["line"], 3)
        self.assertIn("nodes[0].sequence[0].speaker", error["message"])

    def test_unknown_item_type_blocks_instead_of_crashing(self):
        ast = self.broken_ast()
        ast["nodes"][0]["sequence"][0] = {"type": "shout", "source_line": 3}
        named = [item.get("field") for item in self.failure(ast)]
        self.assertIn("nodes[0].sequence[0].type", named)

    def test_missing_choice_target_blocks_instead_of_crashing(self):
        ast = self.broken_ast()
        del ast["nodes"][0]["choices"][0]["target"]
        named = [item.get("field") for item in self.failure(ast)]
        self.assertIn("nodes[0].choices[0].target", named)

    def test_error_log_keeps_the_field(self):
        log = error_log(self.failure(self.broken_ast()), "abc")
        self.assertEqual(log["diagnostics"][0]["field"], "nodes[0].sequence[0].speaker")


class BrokenLinksNameTheirField(unittest.TestCase):
    """US-17 AC2: a broken link blocks the export and names the field that failed."""

    def errors(self, markdown):
        with self.assertRaises(GraphValidationError) as raised:
            compile_to_json(parse_markdown_to_ast(markdown))
        return [item for item in raised.exception.diagnostics if item["severity"] == "error"]

    def test_missing_choice_target_names_its_field(self):
        errors = self.errors('<!-- start: Node_A -->\n# Node_A\nNarrator: Hi.\n* "Go" -> Node_Missing\n')
        self.assertEqual(errors[0]["field"], "nodes[0].choices[0].target")
        self.assertEqual(errors[0]["line"], 4)
        self.assertIn("Node_Missing", errors[0]["message"])
        self.assertIn("nodes[0].choices[0].target", errors[0]["message"])

    def test_missing_jump_target_names_its_field(self):
        errors = self.errors("<!-- start: Node_A -->\n# Node_A\nNarrator: Hi.\n<<jump: Node_Missing>>\n")
        self.assertEqual(errors[0]["field"], "nodes[0].sequence[1].target")

    def test_missing_start_node_names_its_field(self):
        errors = self.errors("<!-- start: Node_Gone -->\n# Node_A\nNarrator: Hi.\n")
        self.assertEqual(errors[0]["field"], "start_nodes[0]")

    def test_duplicate_node_id_names_the_second_one(self):
        errors = self.errors("<!-- start: Node_A -->\n# Node_A\nNarrator: Hi.\n\n# Node_A\nNarrator: Again.\n")
        self.assertEqual(errors[0]["field"], "nodes[1].id")

    def test_blank_choice_text_names_its_field(self):
        errors = self.errors('<!-- start: Node_A -->\n# Node_A\n* "  " -> Node_A\n')
        self.assertEqual(errors[0]["field"], "nodes[0].choices[0].text")



if __name__ == "__main__":
    unittest.main()