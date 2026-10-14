export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-3xl font-semibold">YomuKo</h1>
      <p className="text-zinc-600 dark:text-zinc-400">
        NHK やさしいことばニュース 기사 위에서 후리가나, 한국어 단어 풀이, 번역을 보여주는 브라우저 확장입니다.
      </p>
      <p className="text-sm text-zinc-500">단어장과 복습 화면은 준비 중입니다.</p>
      <a className="text-sm underline" href="/credits">
        데이터 출처
      </a>
    </main>
  );
}
