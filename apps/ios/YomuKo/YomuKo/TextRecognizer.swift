import CoreGraphics
import Vision

/// OCR 한 줄. 좌표는 이미지 픽셀, 왼쪽 위 기준 (웹 화면의 OcrLine과 같은 모양)
nonisolated struct OcrLine: Equatable, Sendable {
    let text: String
    let x: Double
    let y: Double
    let width: Double
    let height: Double

    /// Vision의 정규화 좌표(0...1, 왼쪽 아래 기준)를 이미지 픽셀 좌표로 바꾼다
    static func fromVision(text: String, box: CGRect, imageWidth: Double, imageHeight: Double) -> OcrLine {
        OcrLine(
            text: text,
            x: box.minX * imageWidth,
            y: (1 - box.maxY) * imageHeight,
            width: box.width * imageWidth,
            height: box.height * imageHeight
        )
    }

    var payload: [String: Any] { ["text": text, "x": x, "y": y, "width": width, "height": height] }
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
            let text = candidate.string.trimmingCharacters(in: .whitespaces)
            guard !text.isEmpty else { return nil }
            return OcrLine.fromVision(
                text: text, box: observation.boundingBox, imageWidth: width, imageHeight: height
            )
        }
    }
}
