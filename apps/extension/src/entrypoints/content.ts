// 매체 어댑터와 오버레이는 Phase 3에서 구현한다 (docs/task_list.md 3.1~3.6).
export default defineContentScript({
  matches: ['https://news.web.nhk/news/easy/*'],
  main() {},
});
