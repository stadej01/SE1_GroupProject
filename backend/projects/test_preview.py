from django.test import SimpleTestCase

from .preview import MAX_EDGES, MAX_NODES, NODE_H, NODE_W, build_preview, thumbnail

SHOP = """<!-- start: Intro -->
# Intro
@color: blue
Narrator: Welcome to the shop.
<<jump: Shop>>
Narrator: Still here.
* "Leave" -> Exit
# Shop
Merchant: Buy something.
<<jump: Exit>>
# Exit
"""


class BuildPreviewTests(SimpleTestCase):
    def test_nodes_and_edges_follow_the_parsed_graph(self):
        preview = build_preview(SHOP, {"Intro": (10, 20), "Shop": (400.25, 20), "Exit": (800, 300)})

        self.assertEqual(preview["nodes"], [
            {"id": "Intro", "color": "blue", "summary": "Narrator · 2\u00a0lines · 1\u00a0choice · 1\u00a0jump",
             "x": 10.0, "y": 20.0, "start": True},
            {"id": "Shop", "color": None, "summary": "Merchant · 1\u00a0line · jump",
             "x": 400.2, "y": 20.0, "start": False},
            {"id": "Exit", "color": None, "summary": "No lines · ends", "x": 800.0, "y": 300.0, "start": False},
        ])
        self.assertEqual(preview["edges"], [
            {"source": "Intro", "target": "Shop", "kind": "jump", "mid": True, "loop": False},
            {"source": "Intro", "target": "Exit", "kind": "choice", "mid": False, "loop": False},
            {"source": "Shop", "target": "Exit", "kind": "jump", "mid": False, "loop": False},
        ])
        self.assertEqual(preview["node_count"], 3)

    def test_a_jump_that_is_the_only_exit_is_not_mid(self):
        preview = build_preview("# A\n<<jump: B>>\nNarrator: After.\n# B\n", {})

        self.assertEqual(preview["edges"], [
            {"source": "A", "target": "B", "kind": "jump", "mid": False, "loop": False},
        ])

    def test_a_link_back_to_an_earlier_node_is_marked_as_a_loop(self):
        preview = build_preview('# A\n* "Go" -> B\n# B\n<<jump: A>>\n* "Stay" -> B\n', {})

        self.assertEqual([(e["source"], e["target"], e["loop"]) for e in preview["edges"]],
                         [("A", "B", False), ("B", "A", True), ("B", "B", True)])

    def test_markdown_with_errors_has_no_preview(self):
        for markdown in ("", "Narrator: no header.", '# A\n* "Go" -> Missing\n'):
            with self.subTest(markdown=markdown):
                self.assertIsNone(build_preview(markdown, {}))

    def test_nodes_without_positions_go_in_a_grid_below_placed_nodes(self):
        markdown = "".join(f"# N{i}\n" for i in range(6))

        unplaced = build_preview(markdown, {})
        self.assertEqual(
            [(node["x"], node["y"]) for node in unplaced["nodes"]],
            [(0, 0), (360, 0), (720, 0), (1080, 0), (0, 136), (360, 136)],
        )

        mixed = build_preview(markdown, {"N0": (100, 50), "N3": (-20, 400)})
        self.assertEqual(
            [(node["x"], node["y"]) for node in mixed["nodes"]],
            [(100, 50), (-20, 536), (340, 536), (-20, 400), (700, 536), (1060, 536)],
        )

    def test_large_graphs_are_capped_and_long_text_is_cut(self):
        count = 100
        ids = [f"Node_{i:03d}_" + "x" * 61 for i in range(count)]
        blocks = []
        for i, node_id in enumerate(ids):
            choices = "".join(
                f'* "Go" -> {ids[target]}\n' for target in (i + 1, i + 2, i + 3) if target < count
            )
            blocks.append(f"# {node_id}\n@color: {'c' * 40}\nNarrator: {'y' * 100}\n{choices}")

        preview = build_preview("".join(blocks), {})

        self.assertEqual(len(preview["nodes"]), MAX_NODES)
        self.assertEqual(len(preview["edges"]), MAX_EDGES)
        self.assertEqual(preview["node_count"], count)
        self.assertEqual(preview["nodes"][0]["id"], ids[0][:60])
        self.assertTrue(all(len(node["id"]) == 60 for node in preview["nodes"]))
        self.assertTrue(all(node["summary"] == "Narrator · 1\u00a0line · 3\u00a0choices" for node in preview["nodes"][:5]))
        self.assertTrue(all(len(node["summary"]) <= 80 for node in preview["nodes"]))
        self.assertTrue(all(len(node["color"]) == 20 for node in preview["nodes"]))
        kept = {node["id"] for node in preview["nodes"]}
        for edge in preview["edges"]:
            self.assertIn(edge["source"], kept)
            self.assertIn(edge["target"], kept)
            self.assertLessEqual(len(edge["target"]), 60)


class ThumbnailTests(SimpleTestCase):
    PREVIEW = {
        "nodes": [
            {"id": "A", "color": "blue", "summary": "Narrator · 1\u00a0line · 2\u00a0choices", "x": 0, "y": 0, "start": True},
            {"id": "B", "color": None, "summary": "", "x": 360, "y": 0, "start": False},
        ],
        "edges": [
            {"source": "A", "target": "B", "kind": "choice", "mid": False},
            {"source": "A", "target": "B", "kind": "jump", "mid": True},
            {"source": "B", "target": "Gone", "kind": "choice", "mid": False},
        ],
    }

    def test_small_graph_geometry(self):
        drawing = thumbnail(self.PREVIEW)

        self.assertEqual((drawing["width"], drawing["height"]), (280, 160))
        # Bounds -40..620 by -40..112, grown in height to the 280:160 shape.
        self.assertEqual(drawing["view_box"], "-40 -152.6 660 377.1")
        self.assertEqual(drawing["nodes"], [
            {"x": 0, "y": 0, "w": NODE_W, "h": NODE_H, "color": "#3d5a80",
             "id": "A", "summary": "Narrator · 1\u00a0line · 2\u00a0choices", "start": True},
            {"x": 360, "y": 0, "w": NODE_W, "h": NODE_H, "color": "#6b7280",
             "id": "B", "summary": "", "start": False},
        ])
        self.assertEqual(drawing["edges"], [
            {"d": "M 220,36 C 290,36 290,36 360,36", "stroke": "#3d5a80", "dashed": False},
            {"d": "M 220,36 C 290,36 290,36 360,36", "stroke": "#8a5a00", "dashed": True},
        ])

    def test_tall_graph_is_widened_and_links_back_loop_under_the_nodes(self):
        preview = {
            "nodes": [
                {"id": "A", "color": "red", "summary": "", "x": 0, "y": 0, "start": False},
                {"id": "B", "color": "purple", "summary": "", "x": 0, "y": 600, "start": False},
            ],
            "edges": [{"source": "B", "target": "A", "kind": "jump", "mid": False}],
        }

        drawing = thumbnail(preview)

        # The loop runs 28 below B, to 700; bounds 780 high, widened to 1365 and centred.
        self.assertEqual(drawing["view_box"], "-572.5 -40 1365 780")
        self.assertEqual([node["color"] for node in drawing["nodes"]], ["#b23a48", "#6b4e9b"])
        self.assertEqual(
            drawing["edges"],
            [{"d": "M 220,636 L 264,636 Q 278,636 278,650 L 278,686 Q 278,700 264,700 "
                   "L -44,700 Q -58,700 -58,686 L -58,50 Q -58,36 -44,36 L 0,36",
              "stroke": "#8a5a00", "dashed": False}],
        )

    def test_a_link_back_along_the_row_stays_inside_the_picture(self):
        preview = {
            "nodes": [
                {"id": "Greeting", "color": "blue", "summary": "", "x": 0, "y": 0, "start": True},
                {"id": "Exit", "color": "gray", "summary": "", "x": 600, "y": 0, "start": False},
            ],
            "edges": [{"source": "Exit", "target": "Greeting", "kind": "choice", "mid": False}],
        }

        drawing = thumbnail(preview)
        left, top, width, height = map(float, drawing["view_box"].split())

        # As in the editor, the link loops right of Exit (878), under both nodes (100),
        # and in from the left of Greeting (-58), instead of cutting through them.
        self.assertIn("L -44,100", drawing["edges"][0]["d"])
        self.assertLessEqual(left, -58 - 40)
        self.assertGreaterEqual(left + width, 878 + 40)
        self.assertGreaterEqual(top + height, 100 + 40)

    def test_empty_or_unusable_previews_have_no_thumbnail(self):
        for preview in (None, {}, {"nodes": []}, {"nodes": [{"id": "A", "x": "1", "y": 2}]},
                        {"nodes": [{"id": "A", "x": float("nan"), "y": 2}]}, []):
            with self.subTest(preview=preview):
                self.assertIsNone(thumbnail(preview))

    def test_text_stays_plain_and_paths_hold_only_numbers(self):
        preview = {
            "nodes": [
                {"id": "<b>A</b>", "color": "javascript:x", "summary": '<script>alert("x")</script>',
                 "x": 0, "y": 0, "start": False},
                {"id": "B", "color": None, "summary": "", "x": 300.04, "y": -0.04, "start": False},
            ],
            "edges": [{"source": "<b>A</b>", "target": "B", "kind": "<b>", "mid": True}],
        }

        drawing = thumbnail(preview)

        self.assertEqual(drawing["nodes"][0]["id"], "<b>A</b>")
        self.assertEqual(drawing["nodes"][0]["summary"], '<script>alert("x")</script>')
        self.assertEqual(drawing["nodes"][0]["color"], "#6b7280")
        [edge] = drawing["edges"]
        self.assertRegex(edge["d"], r"^M [-\d.,]+ C [-\d.,]+ [-\d.,]+ [-\d.,]+$")
        self.assertEqual(edge, {"d": "M 220,36 C 280,36 240,36 300,36", "stroke": "#3d5a80",
                                "dashed": False})
        self.assertRegex(drawing["view_box"], r"^[-\d. ]+$")

    def test_a_preview_built_from_markdown_draws(self):
        drawing = thumbnail(build_preview(SHOP, {}))

        self.assertEqual([node["id"] for node in drawing["nodes"]], ["Intro", "Shop", "Exit"])
        self.assertEqual([edge["dashed"] for edge in drawing["edges"]], [True, False, False])
