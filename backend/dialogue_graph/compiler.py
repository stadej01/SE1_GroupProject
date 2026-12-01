import json
"""Compile a validated AST into the JSON export.

The export holds narrative data only. Editor data such as source line numbers,
node positions, and review comments is left out.
"""

from datetime import datetime, timezone

from .export_schema import CHOICE_FIELDS, SEQUENCE_ITEMS, validate_export
from .validator import GraphValidationError, validate_graph_integrity

SCHEMA_VERSION = "1.0"

def _sequence_item(item, variables, node_id):
    """Copy one dialogue line, jump, or mutation without its editor-only line number."""

    if item["type"] == "dialogue":
        return {
            "type": "dialogue",
            "speaker": item["speaker"],
            "text": item["text"],
            "line_id": item["line_id"]
        }

    if item["type"] == "jump":
        return {
            "type": "jump",
            "target": item["target"],
            "condition": item["condition"]
        }

    if item["type"] == "mutation":
        result = {
            "type": "mutation",
            "op": item["op"],
            "var": item["var"],
            "expr": item["expr"]
        }

def _pick(source, keys):
    """Copy the listed keys that exist, in order; a missing one is left for the schema check."""
    return {key: source[key] for key in keys if key in source}


def _sequence_item(item):
    """Copy one dialogue line, jump, or mutation without its editor-only line number."""
    kind = item.get("type")
    fields = SEQUENCE_ITEMS.get(kind, {}) if isinstance(kind, str) else {}
    return _pick(item, ("type", *fields))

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
    raise ValueError(f'Unknown sequence item type {item["type"]!r}.')

def _choice(choice, variables, node_id):
    result = {
        "text": choice["text"],
        "target": choice["target"],
        "condition": choice["condition"],
        "line_id": choice["line_id"]
def _choice(choice):
    return _pick(choice, CHOICE_FIELDS)


def _node(node):
    built = _pick(node, ("id", "metadata"))
    if isinstance(built.get("metadata"), dict):
        built["metadata"] = dict(built["metadata"])
    if "sequence" in node:
        built["sequence"] = [_sequence_item(item) for item in node["sequence"]]
    if "choices" in node:
        built["choices"] = [_choice(choice) for choice in node["choices"]]
    return built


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

    export = {
        "schema_version": SCHEMA_VERSION,
        **_pick(ast, ("snapshot_id",)),
        "start_nodes": list(ast.get("start_nodes", [])),
        "variables": [_variable(var) for var in ast.get("variables", [])],
        "nodes": [
            {
                "id": node["id"],
                "metadata": dict(node["metadata"]),
                "sequence": [
                    _sequence_item(item, ast.get("variables", []), node["id"])
                    for item in node["sequence"]
                    ],
                "choices": [
                    _choice(choice, ast.get("variables", []), node["id"])
                    for choice in node["choices"]],
            }
            for node in ast["nodes"]
        ],
        "nodes": [_node(node) for node in ast["nodes"]],
    }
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