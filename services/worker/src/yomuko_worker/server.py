import logging

import uvicorn

from yomuko_worker.app import create_app
from yomuko_worker.config import Settings, load_or_exit


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    settings = load_or_exit(Settings)
    uvicorn.run(create_app(settings), host=settings.host, port=settings.port)
