"""Name resolution shared by effect validation, export, and playtest."""


def index_variables(variables):
    # Later declarations replace earlier ones only within the same scope.
    return {(var.get("node_id"), var["name"]): var for var in variables}


def resolve_variable(bindings, node_id, name):
    return bindings.get((node_id, name)) or bindings.get((None, name))
