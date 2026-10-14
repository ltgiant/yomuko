import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: '출처 | YomuKo',
  description: 'YomuKo가 사용하는 사전·문자 데이터의 출처와 라이선스',
};

const sources = [
  {
    name: 'JMdict (일본어-영어 사전)',
    owner: 'Electronic Dictionary Research and Development Group (EDRDG)',
    href: 'https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project',
    license: 'CC BY-SA 4.0',
    licenseHref: 'https://creativecommons.org/licenses/by-sa/4.0/',
    note: 'This application uses the JMdict dictionary files. These files are the property of the Electronic Dictionary Research and Development Group, and are used in conformance with the Group’s licence.',
  },
  {
    name: 'JMdict-ko (한국어 뜻)',
    owner: 'YomuKo — JMdict를 바탕으로 Claude(Anthropic)로 생성하고 일부를 사람이 검수',
    href: 'https://www.edrdg.org/edrdg/licence.html',
    license: 'CC BY-SA 4.0',
    licenseHref: 'https://creativecommons.org/licenses/by-sa/4.0/',
    note: 'JMdict의 파생 데이터로, 같은 CC BY-SA 4.0으로 제공합니다.',
  },
  {
    name: 'SudachiDict (형태소 분석 사전)',
    owner: 'Works Applications Co., Ltd. — UniDic(© 2011-2013 The UniDic Consortium)과 NEologd(© 2015-2019 Toshinori Sato) 일부 포함',
    href: 'https://github.com/WorksApplications/SudachiDict',
    license: 'Apache License 2.0 (UniDic 부분은 BSD 3-Clause)',
    licenseHref: 'https://github.com/WorksApplications/SudachiDict/blob/develop/LEGAL',
    note: 'NEologd 데이터의 출처: 하테나 키워드, 일본우편 우편번호 데이터, 日本全国駅名一覧(スナフキん氏), 工藤拓 씨의 인명 데이터.',
  },
  {
    name: 'Unihan (한국 한자음)',
    owner: 'Unicode, Inc.',
    href: 'https://www.unicode.org/charts/unihan.html',
    license: 'Unicode License V3',
    licenseHref: 'https://www.unicode.org/license.txt',
    note: 'Copyright © 1991-2026 Unicode, Inc.',
  },
];

export default function CreditsPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-16">
      <h1 className="text-3xl font-semibold">출처</h1>
      <p className="text-zinc-600 dark:text-zinc-400">
        YomuKo는 아래 데이터를 사용합니다. 기사 본문은 원래 사이트(NHK)에 있으며 YomuKo가 다시 게시하지 않습니다.
      </p>
      <ul className="flex flex-col gap-5">
        {sources.map((source) => (
          <li key={source.name} className="flex flex-col gap-1">
            <a className="font-medium underline" href={source.href}>
              {source.name}
            </a>
            <span className="text-sm text-zinc-600 dark:text-zinc-400">{source.owner}</span>
            <a className="text-sm underline" href={source.licenseHref}>
              {source.license}
            </a>
            <span className="text-sm text-zinc-500">{source.note}</span>
          </li>
        ))}
      </ul>
    </main>
  );
}
