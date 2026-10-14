from yomuko_worker.envelope import fail, ok


def test_ok_wraps_data_with_empty_meta() -> None:
    assert ok({"id": 1}).model_dump() == {
        "success": True,
        "data": {"id": 1},
        "error": None,
        "meta": {},
    }


def test_ok_keeps_meta_without_sharing_between_calls() -> None:
    a = ok(1, meta={"nextCursor": "abc"})
    b = ok(2)
    assert a.meta == {"nextCursor": "abc"}
    assert b.meta == {}


def test_fail_wraps_error_with_null_data() -> None:
    assert fail("invalid_input", "본문이 너무 깁니다").model_dump() == {
        "success": False,
        "data": None,
        "error": {"code": "invalid_input", "message": "본문이 너무 깁니다"},
        "meta": {},
    }
