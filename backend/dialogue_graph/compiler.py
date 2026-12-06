"""Compile a validated AST into the JSON export.

The export holds narrative data only. Editor data such as source line numbers,
node positions, and review comments is left out.
"""

import hashlib
import json
from datetime import datetime, timezone

from .export_schema import AUTO_JUMP_FIELDS, CHOICE_FIELDS, SEQUENCE_ITEMS, validate_export
from .validator import GraphValidationError, validate_graph_integrity

SCHEMA_VERSION = "1.0"
LINE_ID_PREFIX = "ln_"
LINE_ID_LENGTH = 12


def _pick(source, keys):
    """Copy the listed keys that exist, in order; a missing one is left for the schema check."""
    return {key: source[key] for key in keys if key in source}


def _sequence_item(item, variables, node_id):
    """Copy one dialogue line, jump, or mutation without its editor-only line number."""
    kind = item.get("type")
    fields = SEQUENCE_ITEMS.get(kind, {}) if isinstance(kind, str) else {}
    result = _pick(item, ("type", *fields))
    if kind == "mutation" and "var" in item:
        scope = None

        for variable in variables:
            if variable["name"] != item["var"]:
                continue

            if variable["scope"] == "global":
                scope = "global"

            if variable["scope"] == "local" and variable.get("node_id") == node_id:
                scope = "local"
                break

        if scope is not None:
            result["scope"] = scope

    return result


def _choice(choice, variables, node_id):
    result = _pick(choice, CHOICE_FIELDS)

    effects = []

    for effect in choice.get("effects", []):
        scope = None

        for variable in variables:
            if variable["name"] != effect["var"]:
                continue

            if variable["scope"] == "global":
                scope = "global"

            if variable["scope"] == "local" and variable.get("node_id") == node_id:
                scope = "local"
                break

        exported_effect = {
            "var": effect["var"],
            "op": effect["op"],
            "value": int(effect["value"])
        }

        if scope is not None:
            exported_effect["scope"] = scope

        effects.append(exported_effect)

    if effects:
        result["effects"] = effects

    return result


def _variable(variable):
    raw = variable["initial_value"]

    if variable["type"] == "boolean":
        value = raw.lower() == "true"
    elif variable["type"] == "integer":
        value = int(raw)
    elif variable["type"] == "string":
        value = json.loads(raw)
    else:
        value = raw

    result = {
        "name": variable["name"],
        "type": variable["type"],
        "scope": variable["scope"],
        "initial_value": value
    }

    if variable["scope"] == "local":
        result["node_id"] = variable["node_id"]

    return result


def _node(node, variables):
    node_id = node.get("id")
    built = _pick(node, ("id", "metadata"))
    if isinstance(built.get("metadata"), dict):
        built["metadata"] = dict(built["metadata"])
    if "sequence" in node:
        built["sequence"] = [_sequence_item(item, variables, node_id) for item in node["sequence"]]
    if "choices" in node:
        built["choices"] = [_choice(choice, variables, node_id) for choice in node["choices"]]
    if "sequence" in node:
        built["auto_jump"] = _auto_jumps(node["sequence"])
    return built


def _auto_jumps(sequence):
    return [
        {**_pick(item, AUTO_JUMP_FIELDS), "sequence_index": index}
        for index, item in enumerate(sequence)
        if isinstance(item, dict) and item.get("type") == "jump"
    ]


def _line_hash(parts):
    """Deterministic ID from the parts; surrogatepass keeps odd text from crashing."""
    raw = "\x1f".join(parts).encode("utf-8", "surrogatepass")
    return LINE_ID_PREFIX + hashlib.sha256(raw).hexdigest()[:LINE_ID_LENGTH]


def _assign_line_ids(nodes):
    """US-24: give each dialogue line and choice without a line_id a stable hash ID.

    The hash uses the node ID, kind, speaker, text and how many identical lines
    came before it in the same node. Position in the file and on the canvas are
    not used, so reordering or moving nodes never changes an ID. IDs the writer
    typed by hand are kept as they are.
    """
    used = {
        item["line_id"]
        for node in nodes
        for item in (*node.get("sequence", []), *node.get("choices", []))
        if isinstance(item.get("line_id"), str)
    }
    for node in nodes:
        repeats = {}
        lines = [("dialogue", item) for item in node.get("sequence", [])
                 if item.get("type") == "dialogue"]
        lines += [("choice", item) for item in node.get("choices", [])]
        for kind, item in lines:
            speaker = str(item.get("speaker", ""))
            text = str(item.get("text"))
            key = (kind, speaker, text)
            occurrence = repeats.get(key, 0)
            repeats[key] = occurrence + 1
            if "line_id" not in item or item["line_id"] is not None:
                continue
            parts = [kind, str(node.get("id")), speaker, text, str(occurrence)]
            candidate = _line_hash(parts)
            attempt = 0
            while candidate in used:
                attempt += 1
                candidate = _line_hash([*parts, f"collision-{attempt}"])
            used.add(candidate)
            item["line_id"] = candidate


def _schema_diagnostic(ast, issue):
    """Turn a schema issue into a diagnostic with the Markdown line and node when known."""
    path = issue["path"]
    node_id = line = None
    try:
        if len(path) > 1 and path[0] == "nodes":
            node = ast["nodes"][path[1]]
            node_id, line = node.get("id"), node.get("source_line")
            if len(path) > 3 and path[2] in ("sequence", "choices"):
                line = node[path[2]][path[3]].get("source_line", line)
    except (IndexError, KeyError, TypeError, AttributeError):
        pass
    return {
        "severity": "error",
        "line": line,
        "node_id": node_id,
        "field": issue["field"],
        "message": f'Export schema error at {issue["field"]}: {issue["message"]}.',
    }


def _name_field(item):
    """Put the failing field's path in an error's message, for the export report."""
    if item["severity"] == "error" and item.get("field"):
        return {**item, "message": f'{item["message"].rstrip(".")} (field: {item["field"]}).'}
    return item


def compile_to_json(ast):
    """Return the export for a valid AST.

    Raises GraphValidationError with every diagnostic when any of them is an
    error, or when the finished export does not match the export schema.
    Warnings do not block the export.
    """
    diagnostics = validate_graph_integrity(ast)
    if any(item["severity"] == "error" for item in diagnostics):
        raise GraphValidationError([_name_field(item) for item in diagnostics])

    variables = ast.get("variables", [])
    nodes = [_node(node, variables) for node in ast["nodes"]]
    _assign_line_ids(nodes)
    export = {
        "schema_version": SCHEMA_VERSION,
        **_pick(ast, ("snapshot_id",)),
        "start_nodes": list(ast.get("start_nodes", [])),
        "nodes": nodes,
    }
    if variables:
        export["variables"] = [_variable(var) for var in variables]

    schema_issues = validate_export(export)
    if schema_issues:
        raise GraphValidationError(
            [*diagnostics, *(_schema_diagnostic(ast, issue) for issue in schema_issues)]
        )
    warnings = [item for item in diagnostics if item["severity"] == "warning"]
    return export, warnings


def error_log(diagnostics, snapshot_id, detected_at=None):
    """Build the failed-export report: message, time stamp, and source of each failure.

    Every entry keeps the parser's message, severity, line, and node_id, and gains
    the time of the export attempt and the Markdown snapshot that was checked.
    Schema failures also carry the path of the failing field.
    """
    detected_at = detected_at or datetime.now(timezone.utc)
    stamp = detected_at.isoformat().replace("+00:00", "Z")
    return {
        "ok": False,
        "detected_at": stamp,
        "snapshot_id": snapshot_id,
        "diagnostics": [
            {
                "severity": item["severity"],
                "message": item["message"],
                "line": item.get("line"),
                "node_id": item.get("node_id"),
                "field": item.get("field"),
                "snapshot_id": snapshot_id,
                "detected_at": stamp,
            }
            for item in diagnostics
        ],
    }