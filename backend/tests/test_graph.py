
import json
import unittest
from pathlib import Path

from dialogue_graph import GraphValidationError, build_graph, parse_markdown_to_ast
from dialogue_graph.validator import check_continuity


FIXTURES = Path(__file__).resolve().parents[2] / "fixtures"


def graph_for(md):
    """Parse Markdown into an AST and build the graph."""
    return build_graph(parse_markdown_to_ast(md))


class NodeSpeakerTests(unittest.TestCase):
    def test_each_node_can_repeat_its_own_speaker(self):
        graph = graph_for('# A\n@speaker: Ada\nAda: Hello\nAda: Follow me\njump: B\n# B\nBen: Welcome')
        self.assertEqual(len(graph["nodes"][0]["dialogue_lines"]), 2)

    def test_mixed_speakers_report_the_conflicting_line(self):
        with self.assertRaises(GraphValidationError) as failure:
            graph_for("# A\nAda: Hello\nBen: Goodbye")
        issue, = [item for item in failure.exception.diagnostics if item["severity"] == "error"]
        self.assertEqual((issue["severity"], issue["node_id"], issue["line"]), ("error", "A", 3))
        self.assertIn('this line uses "Ben"', issue["message"])

    def test_declared_speaker_must_match_dialogue(self):
        with self.assertRaises(GraphValidationError) as failure:
            graph_for("# A\n@speaker: Ben\nAda: Hello")
        issue, = [item for item in failure.exception.diagnostics if item["severity"] == "error"]
        self.assertEqual(issue["field"], "nodes[0].metadata.speaker")


class MerchantFixture(unittest.TestCase):
    """Tests for valid Markdown using the merchant dialogue fixture."""

    def setUp(self):
        """Load the merchant dialogue and index its connections by ID."""
        self.graph = graph_for(
            (FIXTURES / "merchant.md").read_text(encoding="utf-8")
        )
        self.edges = {edge["id"]: edge for edge in self.graph["edges"]}

    def test_parses_cleanly(self):
        """US-01 AC1: Valid Markdown produces a graph without errors."""
        self.assertEqual(self.graph["diagnostics"], [])

    def test_greeting_has_jump_and_choice_edges(self):
        """US-01 AC1 / US-29 AC1: Preserve choices and jump connections."""
        out = [
            edge for edge in self.graph["edges"]
            if edge["source"] == "Node_Merchant_Greeting"
        ]
        self.assertEqual(
            [edge["kind"] for edge in out],
            ["jump"] + ["choice"] * 4
        )

    def test_jump_keeps_condition_and_target(self):
        """US-01 AC1: A jump retains its condition and destination."""
        jump = self.edges["Node_Merchant_Greeting:jump:0"]
        self.assertEqual(jump["target"], "Node_Merchant_Annoyed")
        self.assertEqual(jump["condition"], "talk_count > 5")

    def test_choice_keeps_text_condition_and_target(self):
        """US-01 AC1: A choice retains its text, condition, and destination."""
        choice = self.edges["Node_Merchant_Greeting:choice:0"]
        self.assertEqual(
            choice["label"],
            "I'll buy the enchanted dagger (50 Gold)."
        )
        self.assertEqual(choice["condition"], "gold >= 50")
        self.assertEqual(choice["target"], "Node_Buy_Dagger")

    def test_unconditional_choice_has_no_condition(self):
        """US-01 AC1: Choices without requirements store None."""
        self.assertIsNone(
            self.edges["Node_Merchant_Greeting:choice:3"]["condition"]
        )

    def test_metadata_read_and_review_comment_ignored(self):
        """US-01 AC1: Preserve node metadata and dialogue preview."""
        greeting = self.graph["nodes"][0]
        self.assertEqual(
            (greeting["category"], greeting["color"]),
            ("shop", "blue")
        )
        self.assertTrue(
            greeting["preview"].startswith("Merchant: Ah, welcome back")
        )

    def test_loops_are_preserved_as_edges(self):
        """US-01 AC1 / US-29 AC2: Preserve backward links and self-loops."""
        self.assertEqual(
            self.edges["Node_Hand_In_Quest:jump:0"]["target"],
            "Node_Merchant_Greeting"
        )
        self.assertEqual(
            self.edges["Node_Browse_Shop:choice:1"]["target"],
            "Node_Browse_Shop"
        )

    def test_jump_at_end_of_node_is_marked(self):
        """US-29: Jumps ending a node are marked for solid connections."""
        self.assertTrue(
            self.edges["Node_Merchant_Annoyed:jump:0"]["ends_node"]
        )
        self.assertTrue(
            self.edges["Node_Hand_In_Quest:jump:0"]["ends_node"]
        )

    def test_mid_dialogue_jump_is_not_marked(self):
        """US-29: Jumps followed by more content are not marked as final."""
        self.assertFalse(
            self.edges["Node_Merchant_Greeting:jump:0"]["ends_node"]
        )

    def test_choices_never_marked(self):
        """US-29: Player choices are not marked as final jumps."""
        self.assertFalse(
            any(
                edge["ends_node"]
                for edge in self.graph["edges"]
                if edge["kind"] == "choice"
            )
        )

    def test_matches_checked_in_contract(self):
        """US-01 AC4: Match the JSON fixture while allowing newer graph fields."""
        expected = json.loads(
            (FIXTURES / "merchant.graph.json").read_text(encoding="utf-8")
        )

        # Compare the original fields without rejecting newly added ones.
        for key, value in expected.items():
            if key in ("nodes", "edges"):
                actual_items = self.graph[key]
                self.assertEqual(len(actual_items), len(value))

                for actual_item, expected_item in zip(actual_items, value):
                    for field, expected_value in expected_item.items():
                        self.assertEqual(actual_item[field], expected_value)
            else:
                self.assertEqual(self.graph[key], value)


class EdgeCases(unittest.TestCase):
    """Tests for invalid Markdown, source locations, and graph consistency."""

    def test_unallocated_start_does_not_mark_first_node_as_start(self):
        """US-12: A node is not a start unless the document designates it."""
        graph = graph_for("# A\nNarrator: Hello.\n")

        self.assertEqual(graph["start_nodes"], [])
        self.assertEqual(graph["end_nodes"], [])
        self.assertIsNone(graph["start"])

    def test_end_directives_are_returned_and_validated(self):
        graph = graph_for(
            '<!-- start: A -->\n<!-- end: B -->\n'
            '# A\nNarrator: Start.\n<<jump: B>>\n'
            "# B\nNarrator: Finish.\n"
        )

        self.assertEqual(graph["end_nodes"], ["B"])
        for source in (
            "<!-- end: Missing -->\n# A\n",
            "<!-- end: A -->\n<!-- end: A -->\n# A\n",
            "# A\n<!-- end: A -->\n",
        ):
            with self.subTest(source=source), self.assertRaises(GraphValidationError):
                graph_for(source)

    def test_unmarked_terminal_node_is_a_continuity_issue(self):
        result = check_continuity(parse_markdown_to_ast(
            '<!-- start: A -->\n# A\n<<jump: B>>\n# B\nNarrator: End.\n'
        ))

        self.assertTrue(any(
            issue["node_id"] == "B" and "not marked as an end node" in issue["message"]
            for issue in result["issues"]
        ))

    def test_marked_terminal_node_is_not_a_continuity_issue(self):
        result = check_continuity(parse_markdown_to_ast(
            '<!-- start: A -->\n<!-- end: B -->\n'
            '# A\n<<jump: B>>\n# B\nNarrator: End.\n'
        ))

        self.assertEqual(result, {"status": "clean", "issues": []})

    def test_marked_end_node_with_outgoing_link_is_a_continuity_issue(self):
        result = check_continuity(parse_markdown_to_ast(
            '<!-- start: A -->\n<!-- end: A -->\n'
            "# A\n<<jump: B>>\n# B\nNarrator: End.\n"
        ))

        self.assertTrue(any(
            issue["node_id"] == "A" and "marked as an end node" in issue["message"]
            for issue in result["issues"]
        ))

    def test_continuity_reports_choice_with_missing_destination(self):
        result = check_continuity(parse_markdown_to_ast(
            '<!-- start: A -->\n# A\nNarrator: Hello.\n* "Go" -> Missing\n'
        ))

        self.assertEqual(result["status"], "issues")
        self.assertTrue(any(
            issue["node_id"] == "A" and issue["line"] == 4
            and "Missing" in issue["message"]
            for issue in result["issues"]
        ))

    def test_continuity_reports_clean_graph(self):
        result = check_continuity(parse_markdown_to_ast(
            '<!-- start: A -->\n<!-- end: B -->\n# A\nNarrator: Hello.\n* "Go" -> B\n'
            "# B\nNarrator: The end.\n"
        ))

        self.assertEqual(result, {"status": "clean", "issues": []})

    def test_continuity_detects_cycle_without_recursing(self):
        result = check_continuity(parse_markdown_to_ast(
            '<!-- start: A -->\n# A\nNarrator: A.\n* "Next" -> B\n'
            '# B\nNarrator: B.\n* "Next" -> C\n'
            '# C\nNarrator: C.\n* "Back" -> A\n'
        ))

        self.assertEqual(result["status"], "issues")
        self.assertTrue(any("A -> B -> C -> A" in issue["message"] for issue in result["issues"]))

    def test_continuity_warns_when_conditional_exits_have_no_fallback(self):
        result = check_continuity(parse_markdown_to_ast(
            '<!-- start: A -->\n# A\n[if has_key] <<jump: B>>\n'
            "# B\nNarrator: End.\n"
        ))

        self.assertEqual(result["status"], "issues")
        self.assertTrue(any(
            issue["node_id"] == "A" and "unconditional fallback" in issue["message"]
            for issue in result["issues"]
        ))

    def test_missing_target_blocks_graph(self):
        """US-01 AC2: Links to nonexistent nodes prevent graph generation."""
        with self.assertRaises(GraphValidationError) as caught:
            graph_for('# A\n* "Go" -> Nowhere\n')

        self.assertIn(
            "does not exist",
            caught.exception.diagnostics[0]["message"]
        )

    def test_unconditional_jump(self):
        """US-01 AC1: An unconditional jump has no condition."""
        g = graph_for("# A\n<<jump: B>>\n# B\n")
        self.assertEqual(
            (g["edges"][0]["kind"], g["edges"][0]["condition"]),
            ("jump", None)
        )

    def test_unknown_line_reports_line_number(self):
        """US-01 AC2: Unsupported syntax reports the error line."""
        with self.assertRaises(GraphValidationError) as caught:
            graph_for("# A\n??? what\n")

        self.assertEqual(
            caught.exception.diagnostics[0]["line"],
            2
        )

    def test_duplicate_ids_reported(self):
        """US-01 AC2: Duplicate node IDs produce a validation error."""
        with self.assertRaises(GraphValidationError) as caught:
            graph_for("# A\n# A\n")

        self.assertIn(
            "Duplicate",
            caught.exception.diagnostics[0]["message"]
        )

    def test_empty_script_and_blank_choices_block_graph(self):
        """US-01 AC2: Empty files and blank choices are invalid."""
        for source in ["", " \n\n", '# A\n* " " -> A\n']:
            with self.subTest(source=source), self.assertRaises(
                GraphValidationError
            ):
                graph_for(source)

    def test_source_spans_cover_exact_sections(self):
        """US-01 AC3: Nodes retain their original Markdown line ranges."""
        source = "# A\r\nNarrator: Hello.\r\n\r\n# B\r\nNarrator: Goodbye."
        nodes = graph_for(source)["nodes"]

        self.assertEqual(
            [
                (n["source_line"], n["source_end_line"])
                for n in nodes
            ],
            [(1, 3), (4, 5)]
        )

    def test_text_only_edit_changes_snapshot_but_not_edge_ids(self):
        """US-01 AC1/AC3: Text edits update snapshots without changing edges."""
        source = '# A\nNarrator: Hello.\n* "Go" -> A'

        before = graph_for(source)
        after = graph_for(source.replace("Hello.", "Goodbye."))

        self.assertNotEqual(
            before["snapshot_id"],
            after["snapshot_id"]
        )
        self.assertEqual(before["edges"], after["edges"])
        self.assertEqual(
            graph_for(source)["snapshot_id"],
            before["snapshot_id"]
        )

    def test_sequence_order_and_expressions_are_preserved_without_execution(self):
        """US-01 AC1: Preserve dialogue order and unevaluated expressions."""
        ast = parse_markdown_to_ast(
            '# A\n'
            'Narrator: Hello\n'
            '[set: coins = coins - 5]\n'
            '[if coins > 0] <<jump: A>>\n'
            'Narrator: Goodbye'
        )

        items = ast["nodes"][0]["sequence"]

        self.assertEqual(
            [item["type"] for item in items],
            ["dialogue", "mutation", "jump", "dialogue"]
        )
        self.assertEqual(items[1]["expr"], "coins - 5")
        self.assertEqual(items[2]["condition"], "coins > 0")


if __name__ == "__main__":
    unittest.main()
