"""분석 테스트 공용 도우미."""


def utf16_slice(text: str, start: int, end: int) -> str:
    """UTF-16 코드 유닛 오프셋으로 자른다. JS의 `text.slice(start, end)`와 같다.

    서로게이트 쌍의 가운데에서 자르면 디코딩이 실패하거나 깨진 글자가 나오므로,
    오프셋이 어긋나면 테스트가 바로 잡아낸다.
    """
    units = text.encode("utf-16-le", "surrogatepass")
    return units[start * 2 : end * 2].decode("utf-16-le", "surrogatepass")
