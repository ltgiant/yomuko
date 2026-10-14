import os
from collections.abc import Iterator

import psycopg
import pytest


@pytest.fixture
def db_url() -> str:
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        if os.environ.get("CI"):
            pytest.fail("CI에서는 TEST_DATABASE_URL이 필요합니다")
        pytest.skip("TEST_DATABASE_URL이 없어 DB 통합 테스트를 건너뜀")
    return url


@pytest.fixture
def conn(db_url: str) -> Iterator[psycopg.Connection]:
    with psycopg.connect(db_url) as connection:
        yield connection
        connection.rollback()  # 테스트 데이터는 남기지 않는다
