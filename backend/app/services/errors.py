"""Application-level errors mapped to the documented HTTP contract."""


class NotFoundError(Exception):
    pass


class ConflictError(Exception):
    """409: stale revision, lifecycle/range conflict, or unresolved anchor conflict."""

    def __init__(self, code: str, message: str, **details):
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details
