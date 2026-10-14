import logging
import sys

import uvicorn
from pydantic import ValidationError

from yomuko_worker.app import create_app
from yomuko_worker.config import Settings

logger = logging.getLogger("yomuko_worker")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    try:
        settings = Settings()
    except ValidationError as exc:
        for error in exc.errors(include_input=False):
            field = ".".join(str(part) for part in error["loc"])
            logger.error("설정 오류: %s: %s", field, error["msg"])
        sys.exit(1)
    uvicorn.run(create_app(settings), host=settings.host, port=settings.port)
