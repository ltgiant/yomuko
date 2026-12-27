# yomuko-worker

분석 워커: Sudachi 토큰화, 사전·한자음 조인, Claude 문맥 풀이. 외부에 노출하지 않고 BFF만 호출한다. 전체 개발 방법은 [루트 README](../../README.ko.md) 참고.

```bash
uv run pytest --cov
uv run yomuko-worker   # DATABASE_URL, SERVICE_TOKEN 필요
```
