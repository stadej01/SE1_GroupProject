"""Variable declarations shared by validation, export, and playtest."""

import json


def index_variables(variables):
    # Later declarations replace earlier ones only within the same scope.
    return {(var.get("node_id"), var["name"]): var for var in variables}


def resolve_variable(bindings, node_id, name):
    return bindings.get((node_id, name)) or bindings.get((None, name))


def initial_value(variable, *, integer=int):
    raw = variable["initial_value"]
    kind = variable["type"]
    if kind == "integer":
        return integer(raw)
    if kind == "boolean":
        return raw.lower() == "true"
    if kind == "string":
        return json.loads(raw)
    return raw
