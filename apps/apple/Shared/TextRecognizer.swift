import CoreGraphics
import Vision

/// 이미지 픽셀 좌표의 상자 (왼쪽 위 기준)
nonisolated struct PixelBox: Equatable, Sendable {
    let x: Double
    let y: Double
    let width: Double
    let height: Double

    static let empty = PixelBox(x: 0, y: 0, width: 0, height: 0)

    /// Vision의 정규화 좌표(0...1, 왼쪽 아래 기준)를 이미지 픽셀 좌표로 바꾼다
    init(vision box: CGRect, imageWidth: Double, imageHeight: Double) {
        self.init(
            x: box.minX * imageWidth,
            y: (1 - box.maxY) * imageHeight,
            width: box.width * imageWidth,
            height: box.height * imageHeight
        )
    }

    init(x: Double, y: Double, width: Double, height: Double) {
        self.x = x
        self.y = y
        self.width = width
        self.height = height
    }

    var payload: [String: Any] { ["x": x, "y": y, "width": width, "height": height] }
}

/// OCR 한 줄 (웹 화면의 OcrLine과 같은 모양). 글자별 상자로 숫자·영문이 섞인 줄도 자리를 맞춘다
nonisolated struct OcrLine: Equatable, Sendable {
    let text: String
    let box: PixelBox
    /// 글자와 그 상자. 상자를 못 얻은 글자(공백 등)는 빈 상자
    let chars: [(text: String, box: PixelBox)]

    static func == (a: OcrLine, b: OcrLine) -> Bool {
        a.text == b.text && a.box == b.box && a.chars.map(\.text) == b.chars.map(\.text)
            && a.chars.map(\.box) == b.chars.map(\.box)
    }

    var payload: [String: Any] {
        var line = box.payload
        line["text"] = text
        line["chars"] = chars.map { char -> [String: Any] in
            var entry = char.box.payload
            entry["t"] = char.text
            return entry
        }
        return line
    }
}

/// 기기 안 Vision으로 일본어 글자를 찾는다. 이미지는 기기 밖으로 나가지 않는다.
enum TextRecognizer {
    /// 메인 스레드 밖에서 돈다 (Vision의 perform은 동기라 화면을 멈추게 한다)
    @concurrent
    nonisolated static func recognizeJapanese(in image: CGImage) async throws -> [OcrLine] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["ja-JP"]
        request.usesLanguageCorrection = true
        try VNImageRequestHandler(cgImage: image).perform([request])
        try Task.checkCancellation()
        let width = Double(image.width)
        let height = Double(image.height)
        return (request.results ?? []).compactMap { observation in
            guard let candidate = observation.topCandidates(1).first else { return nil }
            let string = candidate.string
            var chars: [(text: String, box: PixelBox)] = []
            var index = string.startIndex
            while index < string.endIndex {
                let next = string.index(after: index)
                let box = (try? candidate.boundingBox(for: index..<next)?.boundingBox)
                    .map { PixelBox(vision: $0, imageWidth: width, imageHeight: height) }
                chars.append((String(string[index..<next]), box ?? .empty))
                index = next
            }
            // 줄 앞뒤 공백은 글자 목록에서도 뺀다 (웹 화면이 글자를 이어 붙인 글과 줄 글을 비교한다)
            while let first = chars.first, first.text.allSatisfy(\.isWhitespace) { chars.removeFirst() }
            while let last = chars.last, last.text.allSatisfy(\.isWhitespace) { chars.removeLast() }
            let text = chars.map(\.text).joined()
            guard !text.isEmpty else { return nil }
            return OcrLine(
                text: text,
                box: PixelBox(vision: observation.boundingBox, imageWidth: width, imageHeight: height),
                chars: chars
            )
        }
    }
}
