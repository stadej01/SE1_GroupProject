"""Shape of the JSON export (schema version 1.0) and a checker for it.

validate_export returns one issue per problem. Each issue names the failing
field by its path in the export, for example nodes[1].choices[0].target.
"""

SEQUENCE_ITEMS = {
    "dialogue": {"speaker": "name", "text": "string", "line_id": "nullable"},
    "jump": {"target": "name", "condition": "nullable"},
    "mutation": {"op": "name", "var": "name", "expr": "string"},
}
CHOICE_FIELDS = {
    "text": "string",
    "target": "name",
    "condition": "nullable",
    "line_id": "nullable",
}
AUTO_JUMP_FIELDS = {
    "target": "name",
    "condition": "nullable",
}
NODE_FIELDS = {"id": "name"}
TOP_FIELDS = {"schema_version": "name", "snapshot_id": "name"}

_KINDS = {
    "name": (lambda v: isinstance(v, str) and v.strip() != "", "a non-empty string"),
    "string": (lambda v: isinstance(v, str), "a string"),
    "nullable": (lambda v: v is None or isinstance(v, str), "a string or null"),
    "index": (lambda v: isinstance(v, int) and not isinstance(v, bool) and v >= 0,
              "a non-negative integer"),
}


def _path_text(path):
    text = ""
    for part in path:
        if isinstance(part, int):
            text += f"[{part}]"
        else:
            text += f".{part}" if text else part
    return text


def _issue(issues, path, message):
    issues.append({"path": path, "field": _path_text(path), "message": message})


def _check_fields(obj, spec, path, issues):
    for key, kind in spec.items():
        if key not in obj:
            _issue(issues, (*path, key), "required field is missing")
        elif not _KINDS[kind][0](obj[key]):
            _issue(issues, (*path, key), f"must be {_KINDS[kind][1]}")


def _list_field(obj, key, path, issues):
    if key not in obj:
        _issue(issues, (*path, key), "required field is missing")
    elif not isinstance(obj[key], list):
        _issue(issues, (*path, key), "must be a list")
    else:
        return obj[key]
    return []


def _each_object(items, path, issues):
    for index, item in enumerate(items):
        if isinstance(item, dict):
            yield (*path, index), item
        else:
            _issue(issues, (*path, index), "must be an object")


def _check_sequence_item(item, path, issues):
    if "type" not in item:
        _issue(issues, (*path, "type"), "required field is missing")
        return
    kind = item["type"]
    if not isinstance(kind, str) or kind not in SEQUENCE_ITEMS:
        _issue(issues, (*path, "type"), "must be one of: " + ", ".join(SEQUENCE_ITEMS))
        return
    _check_fields(item, SEQUENCE_ITEMS[kind], path, issues)


def _check_node(node, path, issues):
    _check_fields(node, NODE_FIELDS, path, issues)
    if "metadata" not in node:
        _issue(issues, (*path, "metadata"), "required field is missing")
    elif not isinstance(node["metadata"], dict):
        _issue(issues, (*path, "metadata"), "must be an object")
    else:
        for key, value in node["metadata"].items():
            if not isinstance(value, str):
                _issue(issues, (*path, "metadata", key), "must be a string")
    sequence = _list_field(node, "sequence", path, issues)
    for item_path, item in _each_object(sequence, (*path, "sequence"), issues):
        _check_sequence_item(item, item_path, issues)
    choices = _list_field(node, "choices", path, issues)
    for choice_path, choice in _each_object(choices, (*path, "choices"), issues):
        _check_fields(choice, CHOICE_FIELDS, choice_path, issues)
    auto_jumps = _list_field(node, "auto_jump", path, issues)
    for jump_path, jump in _each_object(auto_jumps, (*path, "auto_jump"), issues):
        _check_fields(jump, {**AUTO_JUMP_FIELDS, "sequence_index": "index"}, jump_path, issues)
        index = jump.get("sequence_index")
        if _KINDS["index"][0](index) and (
            index >= len(sequence)
            or not isinstance(sequence[index], dict)
            or sequence[index].get("type") != "jump"
        ):
            _issue(issues, (*jump_path, "sequence_index"), "must point to a jump in sequence")


def validate_export(export):
    """Return a list of issues; an empty list means the export matches the schema."""
    issues = []
    if not isinstance(export, dict):
        _issue(issues, ("export",), "must be an object")
        return issues
    _check_fields(export, TOP_FIELDS, (), issues)
    for index, start in enumerate(_list_field(export, "start_nodes", (), issues)):
        if not _KINDS["name"][0](start):
            _issue(issues, ("start_nodes", index), f"must be {_KINDS['name'][1]}")
    nodes = _list_field(export, "nodes", (), issues)
    for node_path, node in _each_object(nodes, ("nodes",), issues):
        _check_node(node, node_path, issues)
    return issues