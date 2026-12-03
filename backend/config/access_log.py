from gunicorn.glogging import Logger


class AccessLogger(Logger):
    """Keep one-time reset URLs out of the hosted server's combined access log."""

    def atoms(self, resp, req, environ, request_time):
        atoms = super().atoms(resp, req, environ, request_time)
        if atoms["U"].startswith("/accounts/reset/"):
            atoms["U"] = "/accounts/reset/[redacted]/"
            atoms["r"] = f'{atoms["m"]} {atoms["U"]} {atoms["H"]}'
        if "/accounts/reset/" in atoms["f"]:
            atoms["f"] = "[redacted]"
        return atoms
