"""Top-level ASGI entrypoint shim so `uvicorn main:app` and `uvicorn app.main:app` both work."""

from app.main import app  # noqa: F401
