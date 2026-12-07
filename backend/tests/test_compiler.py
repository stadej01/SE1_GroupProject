import json
import unittest
from datetime import datetime, timezone
from pathlib import Path

from dialogue_graph import (
    SCHEMA_VERSION,
    GraphValidationError,
    compile_to_json,
    error_log,
    parse_markdown_to_ast,
)

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures"


def compile_markdown(md):
    return compile_to_json(parse_markdown_to_ast(md))


def compile_errors(md):
    ast = parse_markdown_to_ast(md)
    try:
        compile_to_json(ast)
    except GraphValidationError as failure:
        return ast, failure.diagnostics
    raise AssertionError("Expected compilation to fail.")


def line_ids(export):
    """Every dialogue line and choice as {(node id, kind, text): line_id}."""
    found = {}
    for node in export["nodes"]:
        for item in node["sequence"]:
            if item["type"] == "dialogue":
                found[(node["id"], "dialogue", item["text"])] = item["line_id"]
        for choice in node["choices"]:
            found[(node["id"], "choice", choice["text"])] = choice["line_id"]
    return found


class MerchantExport(unittest.TestCase):
    """US-25 AC1: a valid script compiles to JSON that keeps its narrative data."""

    def setUp(self):
        markdown = (FIXTURES / "merchant.md").read_text(encoding="utf-8")
        self.export, self.warnings = compile_markdown(markdown)
        self.nodes = {node["id"]: node for node in self.export["nodes"]}

    def test_has_schema_version_snapshot_and_start(self):
        self.assertEqual(self.export["schema_version"], SCHEMA_VERSION)
        self.assertEqual(len(self.export["snapshot_id"]), 64)
        self.assertEqual(self.export["start_nodes"], ["Node_Merchant_Greeting"])
        self.assertEqual(self.warnings, [])

    def test_keeps_every_unique_node_id_in_written_order(self):
        self.assertEqual(
            [node["id"] for node in self.export["nodes"]],
            [
                "Node_Merchant_Greeting",
                "Node_Merchant_Annoyed",
                "Node_Buy_Dagger",
                "Node_Hand_In_Quest",
                "Node_Browse_Shop",
                "Node_Exit",
            ],
        )

    def test_keeps_dialogue_blocks_with_speaker_and_line_id(self):
        dialogue = [
            item for item in self.nodes["Node_Merchant_Greeting"]["sequence"]
            if item["type"] == "dialogue"
        ]
        self.assertEqual(
            dialogue[0],
            {
                "type": "dialogue",
                "speaker": "Merchant",
                "text": "Ah, welcome back, traveler!",
                "line_id": "dlg_mrc_001",
            },
        )
        self.assertEqual(len(dialogue), 3)

    def test_keeps_dialogue_jumps_and_mutations_interleaved(self):
        kinds = [item["type"] for item in self.nodes["Node_Merchant_Greeting"]["sequence"]]
        self.assertEqual(
            kinds, ["dialogue", "mutation", "mutation", "dialogue", "jump", "dialogue"]
        )

    def test_keeps_jump_destination_and_condition(self):
        jump = self.nodes["Node_Merchant_Greeting"]["sequence"][4]
        self.assertEqual(
            jump,
            {"type": "jump", "target": "Node_Merchant_Annoyed", "condition": "talk_count > 5"},
        )

    def test_keeps_choices_with_text_condition_and_destination(self):
        choices = self.nodes["Node_Merchant_Greeting"]["choices"]
        self.assertEqual(len(choices), 4)
        self.assertEqual(
            choices[0],
            {
                "text": "I'll buy the enchanted dagger (50 Gold).",
                "target": "Node_Buy_Dagger",
                "condition": "gold >= 50",
                "line_id": "chc_mrc_001",
            },
        )
        self.assertIsNone(choices[2]["condition"])

    def test_every_destination_is_an_exported_node(self):
        for node in self.export["nodes"]:
            jumps = [item for item in node["sequence"] if item["type"] == "jump"]
            for item in [*jumps, *node["choices"]]:
                self.assertIn(item["target"], self.nodes)

    def test_leaves_out_editor_only_data(self):
        text = json.dumps(self.export)
        self.assertNotIn("source_line", text)
        self.assertNotIn("REVIEW", text)
        self.assertNotIn("diagnostics", self.export)

    def test_export_is_plain_json(self):
        self.assertEqual(json.loads(json.dumps(self.export)), self.export)


class ExportWarnings(unittest.TestCase):
    def test_missing_start_node_is_a_warning_not_a_failure(self):
        export, warnings = compile_markdown("# Node_A\nNarrator: Hello.\n")

        self.assertEqual([node["id"] for node in export["nodes"]], ["Node_A"])
        self.assertEqual([item["severity"] for item in warnings], ["warning"])


class BrokenScriptExport(unittest.TestCase):
    """US-25 AC2: a broken script does not compile and reports why."""

    def test_unrecognized_syntax_fails_with_its_line_and_node(self):
        _, diagnostics = compile_errors(
            "<!-- start: Node_A -->\n# Node_A\nNarrator: Hello.\n* \"Unclosed -> Node_A\n"
        )

        error = next(item for item in diagnostics if item["severity"] == "error")
        self.assertEqual(error["line"], 4)
        self.assertEqual(error["node_id"], "Node_A")
        self.assertIn("Unrecognized line", error["message"])

    def test_content_before_the_first_header_fails(self):
        _, diagnostics = compile_errors("Narrator: Too early.\n# Node_A\nNarrator: Hi.\n")

        self.assertEqual(diagnostics[0]["line"], 1)

    def test_empty_script_fails(self):
        _, diagnostics = compile_errors("")

        self.assertIn("header", diagnostics[0]["message"])

    def test_missing_destination_fails(self):
        _, diagnostics = compile_errors(
            "<!-- start: Node_A -->\n# Node_A\nNarrator: Hi.\n<<jump: Node_Missing>>\n"
        )

        self.assertTrue(any("Node_Missing" in item["message"] for item in diagnostics))

    def test_error_log_has_message_time_stamp_and_source(self):
        ast, diagnostics = compile_errors("# Node_A\nthis is not dialogue\n")
        when = datetime(2026, 11, 10, 21, 30, tzinfo=timezone.utc)

        log = error_log(diagnostics, ast["snapshot_id"], detected_at=when)

        self.assertFalse(log["ok"])
        self.assertEqual(log["detected_at"], "2026-11-10T21:30:00Z")
        self.assertEqual(log["snapshot_id"], ast["snapshot_id"])
        entry = log["diagnostics"][0]
        self.assertEqual(entry["severity"], "error")
        self.assertIn("Unrecognized line", entry["message"])
        self.assertEqual(entry["detected_at"], "2026-11-10T21:30:00Z")
        self.assertEqual((entry["line"], entry["node_id"]), (2, "Node_A"))
        self.assertEqual(entry["snapshot_id"], ast["snapshot_id"])

    def test_error_log_without_a_line_still_lists_the_message(self):
        log = error_log([{"severity": "error", "message": "Broken."}], "abc")

        self.assertEqual(log["diagnostics"][0]["line"], None)
        self.assertTrue(log["detected_at"].endswith("Z"))

class US34VariableExport(unittest.TestCase):

    def test_preserves_variable_definitions(self):
        md = """<!-- start: Node_A -->
[var: global boolean has_key = false]
# Node_A
[var: local integer coins = 10]
Narrator: Welcome!
"""
        export, _ = compile_markdown(md)

        self.assertEqual(export["variables"], [
            {
                "name": "has_key",
                "type": "boolean",
                "scope": "global",
                "initial_value": False
            },
            {
                "name": "coins",
                "type": "integer",
                "scope": "local",
                "initial_value": 10,
                "node_id": "Node_A"
            }
        ])
        
    def test_invalid_integer_fails_with_location(self):
        md = """<!-- start: Node_A -->
[var: global integer coins = ten]
# Node_A
Narrator: Hello!
"""
        _, diagnostics = compile_errors(md)

        error = next(
            item for item in diagnostics
            if "coins" in item["message"]
        )

        self.assertEqual(error["line"], 2)
        self.assertIn("integer", error["message"])

    def test_preserves_string_variable(self):
        md = """<!-- start: Node_A -->
[var: global string player_name = "Alex"]
# Node_A
Narrator: Welcome!
"""
        export, _ = compile_markdown(md)

        self.assertEqual(export["variables"][0], {
            "name": "player_name",
            "type": "string",
            "scope": "global",
            "initial_value": "Alex"
        })

    def test_global_variable_shared_across_nodes(self):
        md = """<!-- start: Node_A -->
[var: global boolean has_key = false]
# Node_A
[set: has_key = true]
<<jump: Node_B>>
# Node_B
[set: has_key = false]
Narrator: Goodbye!
"""
        export, _ = compile_markdown(md)

        node_a = export["nodes"][0]
        node_b = export["nodes"][1]

        mutation_a = node_a["sequence"][0]
        mutation_b = node_b["sequence"][0]

        self.assertEqual(mutation_a["var"], "has_key")
        self.assertEqual(mutation_b["var"], "has_key")

        self.assertEqual(mutation_a["scope"], "global")
        self.assertEqual(mutation_b["scope"], "global")

        self.assertEqual(len(export["variables"]), 1)

    def test_choice_effect_subtracts_coins(self):
        md = """<!-- start: Node_Shop -->
[var: global integer coins = 10]
# Node_Shop
* "Buy an apple" -> Node_Buy
[effect: coins -= 5]
* "Leave" -> Node_Exit
# Node_Buy
Narrator: Enjoy your apple!
# Node_Exit
Narrator: Goodbye!
"""
        export, _ = compile_markdown(md)

        shop = export["nodes"][0]
        buy = shop["choices"][0]
        leave = shop["choices"][1]

        # Initial value remains unchanged
        self.assertEqual(
            export["variables"][0]["initial_value"], 10
        )

        # Only buying the apple subtracts coins
        self.assertEqual(buy["effects"], [
            {
                "var": "coins",
                "scope": "global",
                "op": "subtract",
                "value": 5
            }
        ])

        self.assertEqual(leave.get("effects", []), [])

    def test_invalid_boolean_choice_effect(self):
        md = """<!-- start: Node_A -->
[var: global boolean has_key = false]
# Node_A
* "Use key" -> Node_B
[effect: has_key -= 5]
# Node_B
Narrator: Goodbye!
"""
        _, diagnostics = compile_errors(md)

        error = next(
            item for item in diagnostics
            if "has_key" in item["message"]
        )

        self.assertEqual(error["line"], 4)
        self.assertEqual(error["node_id"], "Node_A")
        self.assertIn("boolean", error["message"])
        self.assertIn("Use key", error["message"])


class US24LineHashes(unittest.TestCase):
    """US-24: every dialogue line and choice gets a stable, unique line ID."""

    SCRIPT = (
        "<!-- start: Node_Greeting -->\n"
        "# Node_Greeting\n"
        "Merchant: Welcome, traveler.\n"
        '* "Browse the shop" -> Node_Shop\n'
        "# Node_Shop\n"
        "Merchant: Take your time.\n"
        "<<jump: Node_Greeting>>\n"
    )
    REORDERED = (
        "<!-- start: Node_Greeting -->\n"
        "# Node_Shop\n"
        "Merchant: Take your time.\n"
        "<<jump: Node_Greeting>>\n"
        "# Node_Greeting\n"
        "Merchant: Welcome, traveler.\n"
        '* "Browse the shop" -> Node_Shop\n'
    )

    def test_every_dialogue_line_and_choice_gets_a_unique_id(self):
        export, _ = compile_markdown(self.SCRIPT)
        ids = line_ids(export)

        self.assertEqual(len(ids), 3)
        for value in ids.values():
            self.assertRegex(value, r"^ln_[0-9a-f]{12}$")
        self.assertEqual(len(set(ids.values())), 3)

    def test_the_same_script_always_gets_the_same_ids(self):
        first, _ = compile_markdown(self.SCRIPT)
        second, _ = compile_markdown(self.SCRIPT)

        self.assertEqual(line_ids(first), line_ids(second))

    def test_reordering_nodes_keeps_every_id(self):
        original, _ = compile_markdown(self.SCRIPT)
        reordered, _ = compile_markdown(self.REORDERED)

        self.assertEqual(
            [node["id"] for node in reordered["nodes"]], ["Node_Shop", "Node_Greeting"]
        )
        self.assertEqual(line_ids(original), line_ids(reordered))

    def test_the_same_line_in_two_nodes_gets_different_ids(self):
        export, _ = compile_markdown(
            "<!-- start: Node_A -->\n# Node_A\nNarrator: Hello.\n<<jump: Node_B>>\n"
            "# Node_B\nNarrator: Hello.\n"
        )

        first = export["nodes"][0]["sequence"][0]["line_id"]
        second = export["nodes"][1]["sequence"][0]["line_id"]
        self.assertNotEqual(first, second)

    def test_a_repeated_line_in_one_node_gets_different_ids(self):
        export, _ = compile_markdown(
            "<!-- start: Node_A -->\n# Node_A\nNarrator: Again.\nNarrator: Again.\n"
        )

        ids = [item["line_id"] for item in export["nodes"][0]["sequence"]]
        self.assertEqual(len(set(ids)), 2)

    def test_inserting_a_line_does_not_change_the_other_ids(self):
        before, _ = compile_markdown(
            "<!-- start: Node_A -->\n# Node_A\nNarrator: One.\nNarrator: Two.\n"
        )
        after, _ = compile_markdown(
            "<!-- start: Node_A -->\n# Node_A\nNarrator: Zero.\nNarrator: One.\nNarrator: Two.\n"
        )

        ids_after = line_ids(after)
        for key, value in line_ids(before).items():
            self.assertEqual(ids_after[key], value)

    def test_editing_a_line_gives_it_a_new_id(self):
        old, _ = compile_markdown("<!-- start: Node_A -->\n# Node_A\nNarrator: One.\n")
        new, _ = compile_markdown("<!-- start: Node_A -->\n# Node_A\nNarrator: Won.\n")

        self.assertNotEqual(
            old["nodes"][0]["sequence"][0]["line_id"],
            new["nodes"][0]["sequence"][0]["line_id"],
        )

    def test_a_hand_written_id_is_kept(self):
        export, _ = compile_markdown(
            "<!-- start: Node_A -->\n# Node_A\n"
            "Narrator: Tagged. <!-- #line:dlg_001 -->\nNarrator: Untagged.\n"
        )

        tagged, untagged = export["nodes"][0]["sequence"]
        self.assertEqual(tagged["line_id"], "dlg_001")
        self.assertRegex(untagged["line_id"], r"^ln_[0-9a-f]{12}$")


US32_SCRIPT = """<!-- start: Node_Shop -->
<!-- end: Node_Buy -->
<!-- end: Node_Annoyed -->
# Node_Shop
Merchant: Welcome back.
[if talk_count > 5] jump: Node_Annoyed
Merchant: This dagger is 50 gold.
* "I'll buy it." -> Node_Buy
* [if gold < 50] "Too expensive." -> Node_Annoyed

# Node_Buy
Merchant: Pleasure doing business.

# Node_Annoyed
Merchant: You again?
"""


class US32ChoicesAndAutoJumps(unittest.TestCase):
    """US-32 AC1: choices go to the choices array and jump commands to auto_jump."""

    def setUp(self):
        self.export, self.warnings = compile_markdown(US32_SCRIPT)
        self.shop = self.export["nodes"][0]

    def test_choice_text_and_target_go_into_choices(self):
        self.assertEqual(
            [(c["text"], c["target"], c["condition"]) for c in self.shop["choices"]],
            [("I'll buy it.", "Node_Buy", None),
             ("Too expensive.", "Node_Annoyed", "gold < 50")],
        )

    def test_jump_command_goes_into_auto_jump(self):
        self.assertEqual(
            self.shop["auto_jump"],
            [{"target": "Node_Annoyed", "condition": "talk_count > 5", "sequence_index": 1}],
        )

    def test_auto_jump_points_at_the_jump_in_written_order(self):
        kinds = [item["type"] for item in self.shop["sequence"]]
        self.assertEqual(kinds, ["dialogue", "jump", "dialogue"])
        index = self.shop["auto_jump"][0]["sequence_index"]
        self.assertEqual(self.shop["sequence"][index]["target"], "Node_Annoyed")

    def test_every_node_has_an_auto_jump_list(self):
        for node in self.export["nodes"]:
            self.assertIsInstance(node["auto_jump"], list)
        self.assertEqual(self.export["nodes"][1]["auto_jump"], [])

    def test_unconditional_jump_has_null_condition(self):
        export, _ = compile_markdown(
            "<!-- start: Node_A -->\n# Node_A\nNarrator: Hi.\n<<jump: Node_B>>\n"
            "# Node_B\nNarrator: Bye.\n"
        )
        self.assertEqual(
            export["nodes"][0]["auto_jump"],
            [{"target": "Node_B", "condition": None, "sequence_index": 1}],
        )

    def test_bare_and_angled_jump_forms_compile_the_same(self):
        tail = "# Node_B\nNarrator: Bye.\n"
        bare, _ = compile_markdown("# Node_A\n[if x > 1] jump: Node_B\n" + tail)
        angled, _ = compile_markdown("# Node_A\n[if x > 1] <<jump: Node_B>>\n" + tail)
        self.assertEqual(bare["nodes"], angled["nodes"])


class US32MissingTargets(unittest.TestCase):
    """US-32 AC2: a choice or jump to a missing node logs an error and stops the export."""

    def assert_blocked(self, markdown, field, *phrases):
        ast, diagnostics = compile_errors(markdown)
        errors = [item for item in diagnostics if item.get("field") == field]
        self.assertEqual(len(errors), 1, diagnostics)
        for phrase in ("does not exist", "missing", *phrases):
            self.assertIn(phrase, errors[0]["message"])
        log = error_log(diagnostics, ast["snapshot_id"])
        self.assertFalse(log["ok"])
        self.assertTrue(any(field in entry["message"] for entry in log["diagnostics"]))

    def test_choice_to_missing_node(self):
        self.assert_blocked(
            US32_SCRIPT.replace("-> Node_Buy", "-> Node_Gone"),
            "nodes[0].choices[0].target", "Node_Gone", "choice \"I'll buy it.\"",
        )

    def test_conditional_jump_to_missing_node(self):
        self.assert_blocked(
            US32_SCRIPT.replace("jump: Node_Annoyed", "jump: Node_Gone"),
            "nodes[0].sequence[1].target", "Node_Gone", "conditional jump [if talk_count > 5]",
        )

    def test_deleting_a_node_that_is_still_targeted_blocks_the_export(self):
        without_annoyed = US32_SCRIPT.split("# Node_Annoyed")[0].replace(
            "<!-- end: Node_Annoyed -->\n", "")
        ast, diagnostics = compile_errors(without_annoyed)
        missing = sorted(item["field"] for item in diagnostics
                         if "Node_Annoyed" in item["message"])
        self.assertEqual(missing, ["nodes[0].choices[1].target", "nodes[0].sequence[1].target"])


if __name__ == "__main__":
    unittest.main()
