# 까치 (Kkachi)

**English** | [한국어](README.ko.md)

Kkachi is a Japanese reading assistant for Korean speakers. Point at a word on any Japanese web page and it shows the reading, the Korean sound of the kanji, and the meaning in Korean. Lookups run entirely on your device.

![Pointing at 言語 on Japanese Wikipedia opens a card with its reading, Korean hanja reading and Korean meaning](docs/store/chrome/1-wikipedia-popup.png)

## Why

Most pop-up Japanese dictionaries explain words in English. Korean readers have a shortcut those tools miss: many Japanese words share their kanji with a Korean word. Seeing that 言語 (*gengo*) is 언어 (*eoneo*) is often enough to understand it. Kkachi puts that connection first.

The name means "magpie". In both the Korean and Japanese versions of the Tanabata story, magpies form a bridge.

> The project was called YomuKo until October 2026. Internal identifiers such as `@yomuko/*` and `dev.yomuko.*` keep the old name.

## Features

- **Word lookup on any page.** Hover on desktop, tap on iPhone. Conjugated forms resolve to the dictionary form, so 食べたかった finds 食べる.
- **Korean readings for whole words.** Kkachi applies the Korean initial sound law, so 料理 shows 요리 rather than 료리.
- **Furigana control.** On pages that include furigana, show it always, only on hover, or never.
- **Text in images (Safari).** Words inside images are recognized on the device with Apple's Vision framework.
- **Snapshot mode (iOS and macOS).** Look up words in a screenshot from any app. On the Mac, a global shortcut selects a region of the screen.
- **Private by design.** The dictionary ships inside the extension. Page text and lookups are not sent anywhere, and there is no account.

![Furigana shown only for the word under the pointer, on a Natsume Sōseki novel](docs/store/chrome/2-aozora-hover-furigana.png)

## How it works

```mermaid
flowchart LR
  subgraph build["Build time"]
    J[JMdict] --> P[(Postgres)]
    U[Unihan] --> P
    C[Claude Batch API<br/>Korean definitions] --> P
    P --> D[Sharded dictionary pack]
  end
  subgraph device["On the device"]
    T[Text under the pointer] --> M[Paragraph text map]
    M --> L[Segmentation and<br/>deinflection]
    D --> L
    L --> K[Highlight and word card]
  end
```

Some of the decisions behind it:

- **The page's own text is never rewritten.** Words are located from caret positions and painted with the CSS Custom Highlight API, with an overlay fallback, so `<ruby>` markup and page scripts keep working.
- **The dictionary is sharded.** Its 219,000 entries take about 36 MB uncompressed. The extension loads only the shards a lookup needs instead of holding everything in memory.
- **Segmentation is dictionary-based.** The server tokenizer's dictionary is 202 MB, too large for a phone. The extension instead picks the lowest-cost split using the bundled dictionary and its own deinflection rules.
- **Python and TypeScript share one contract.** Pydantic models generate the JSON Schema and TypeScript types, and CI fails if they drift apart.

The reasoning, including decisions that were later reversed, is recorded in [docs/architecture.md](docs/architecture.md).

## Repository layout

| Path | Contents |
|---|---|
| `apps/extension` | Browser extension for Chrome and Safari (TypeScript, WXT, Manifest V3) |
| `apps/ios`, `apps/macos` | Native apps that contain the Safari extension and snapshot mode (Swift) |
| `apps/apple` | Swift code shared by the iOS and macOS apps |
| `apps/web` | Web app and API proxy (Next.js) |
| `services/worker` | Dictionary pipeline and text analysis service (Python, FastAPI, SudachiPy) |
| `packages/contracts` | Types shared by the extension, web app and worker |
| `infra/migrations` | Postgres schema (dbmate) |

## Getting started

You need Node 24, pnpm 10, [uv](https://docs.astral.sh/uv/) and Postgres 14 or later. The Safari, iOS and macOS builds also need Xcode.

The dictionary is not committed, so build it once before building the extension:

```bash
pnpm install
cp .env.example .env         # set DATABASE_URL to your local Postgres
pnpm db:up                   # create the database and run migrations

pnpm dict:download           # JMdict
pnpm dict:load-jmdict
pnpm dict:download-unihan    # Korean readings of kanji
pnpm dict:load-unihan
pnpm dict:pack               # write the pack into the extension

pnpm --filter @yomuko/extension build
```

In Chrome, open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and select `apps/extension/.output/chrome-mv3`.

Definitions are in English after these steps. Korean definitions are generated separately with the Claude API, which is a paid step. See [docs/tech_doc.md](docs/tech_doc.md) (section 4.5, in Korean).

To install the Mac app with the Safari extension:

```bash
pnpm --filter @yomuko/extension build:safari-app
```

## Development

| Command | What it does |
|---|---|
| `pnpm --filter @yomuko/extension dev` | Run the extension in Chrome with live reload |
| `pnpm lint` and `pnpm typecheck` | Check the TypeScript packages |
| `pnpm test:coverage` | Run the TypeScript tests |
| `pnpm worker:test` and `pnpm worker:lint` | Test and lint the Python worker |
| `sh apps/macos/test-native.sh` | Run the native Mac tests (needs Xcode) |

CI runs the TypeScript and Python checks with an 80% coverage gate, tests the migrations on Postgres 14 and 16, and verifies that the default extension build contains no server code or extra permissions. The [Korean README](README.ko.md) lists every command.

## Status and roadmap

Word lookup, furigana control and snapshot mode work today, and the extension is built from source. The web app and analysis service exist but are not connected to the current extension.

Planned next:

- Explain conjugations in Korean, for example that やめました is the polite past of やめる
- Look up names, numbers and Japanese era years
- Save words and review them with spaced repetition
- Offer contextual meanings and translation, sending only the sentence the user asks about

## Documentation

These documents are written in Korean.

- [Product requirements](docs/PRD.md)
- [Architecture and decision records](docs/architecture.md)
- [System design](docs/system_design.md)
- [Technical notes](docs/tech_doc.md)
- [Task list](docs/task_list.md)

## Data and licenses

- **JMdict**: Electronic Dictionary Research and Development Group, CC BY-SA 4.0
- **Korean definitions (JMdict-ko)**: derived from JMdict, generated with Claude and partly reviewed by hand, CC BY-SA 4.0
- **Korean readings**: Unicode Unihan Database, Unicode License v3

[NOTICE.md](NOTICE.md) has the full notices. The source code does not have an open-source license yet.
