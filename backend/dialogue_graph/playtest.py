"""Project the validated parser output into a browser playtest, retaining source lines."""

from .variables import index_variables, initial_value


def _integer(raw):
    # Preserve the spelling for the runner's range error if a JS number would round it.
    digits = raw.lstrip("+-").lstrip("0") or "0"
    if len(digits) > 16:
        return raw
    value = int(digits) * (-1 if raw.startswith("-") else 1)
    return value if abs(value) <= 2**53 - 1 else raw


def _choice(choice):
    result = {key: choice[key] for key in ("text", "target", "condition", "source_line")}
    result["effects"] = [{**effect, "value": _integer(effect["value"])} for effect in choice["effects"]]
    return result


def build_playtest(ast):
    return {
        "variables": [
            {**var, "initial_value": initial_value(var, integer=_integer)}
            for var in index_variables(ast["variables"]).values()
        ],
        "nodes": [{
            "id": node["id"],
            "sequence": [
                {key: value for key, value in item.items() if key != "line_id"}
                for item in node["sequence"]
            ],
            "choices": [_choice(choice) for choice in node["choices"]],
        } for node in ast["nodes"]],
    }


def describe_missing_targets(ast, diagnostics):
    """Add the writer's choice label or jump target to an existing validation error."""
    missing = {item["line"]: item for item in diagnostics if item.get("field", "").endswith(".target")}
    if missing:
        for node in ast["nodes"]:
            for choice in node["choices"]:
                if issue := missing.get(choice["source_line"]):
                    issue.update(transition_kind="choice", choice_text=choice["text"], target=choice["target"])
            for item in node["sequence"]:
                if item["type"] == "jump" and (issue := missing.get(item["source_line"])):
                    issue.update(transition_kind="jump", target=item["target"])
    return diagnostics
