import CoreGraphics
import CoreText
import Foundation

/// DEBUG 자기 점검과 같은 표본 (Hiragino Sans, 2배율 520×140pt)
private let sampleLines = ["日本語の勉強は楽しいです。", "東京駅で会いましょう。"]

func runOCRTests() async {
    guard let sample = renderSample() else { return Harness.check(false, "표본 그리기") }
    Harness.equal([sample.width, sample.height], [1040, 280], "표본 크기")
    let selection = CGRect(x: 4, y: 4, width: 512, height: 132)
    guard let pixels = SelectionGeometry.pixelRect(
        for: selection, viewSize: CGSize(width: 520, height: 140), imageSize: CGSize(width: 1040, height: 280)
    ), let cropped = sample.cropping(to: pixels) else { return Harness.check(false, "표본 자르기") }
    Harness.equal(pixels, CGRect(x: 8, y: 8, width: 1024, height: 264), "자기 점검과 같은 픽셀 상자")
    guard let prepared = await SnapshotStore.prepare(cropped, upscale: 1) else { return Harness.check(false, "준비") }

    let lines = (try? await TextRecognizer.recognizeJapanese(in: prepared.image)) ?? []
    let found = Set(lines.map { normalized($0.text) })
    for line in sampleLines {
        Harness.check(found.contains(normalized(line)), "OCR: \(line) (읽은 줄: \(lines.map(\.text)))")
    }
    let chars = lines.flatMap(\.chars)
    for target in ["勉", "強"] {
        let box = chars.first { $0.text == target }?.box
        Harness.check(box.map { $0.width > 0 && $0.height > 0 } ?? false, "글자 상자: \(target)")
    }
}

private func normalized(_ text: String) -> String {
    text.filter { !$0.isWhitespace && $0 != "。" && $0 != "、" }
}

private func renderSample() -> CGImage? {
    let scale: CGFloat = 2
    let size = CGSize(width: 520, height: 140)
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
          let context = CGContext(
              data: nil, width: Int(size.width * scale), height: Int(size.height * scale), bitsPerComponent: 8,
              bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
          )
    else { return nil }
    context.scaleBy(x: scale, y: scale)
    context.setFillColor(CGColor(gray: 1, alpha: 1))
    context.fill(CGRect(origin: .zero, size: size))
    let font = CTFontCreateWithName("HiraginoSans-W3" as CFString, 28, nil)
    for (index, text) in sampleLines.enumerated() {
        let attributes: [NSAttributedString.Key: Any] = [
            NSAttributedString.Key(kCTFontAttributeName as String): font,
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0, alpha: 1),
        ]
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: attributes))
        context.textPosition = CGPoint(x: 24, y: 88 - CGFloat(index) * 52)
        CTLineDraw(line, context)
    }
    return context.makeImage()
}
