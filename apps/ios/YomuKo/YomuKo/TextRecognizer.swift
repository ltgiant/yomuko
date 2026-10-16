import CoreGraphics
import Vision

/// OCR 한 줄. 좌표는 이미지 픽셀, 왼쪽 위 기준 (웹 화면의 OcrLine과 같은 모양)
struct OcrLine: Codable, Equatable {
    let text: String
    let x: Double
    let y: Double
    let width: Double
    let height: Double
}

/// 기기 안 Vision으로 일본어 글자를 찾는다. 이미지는 기기 밖으로 나가지 않는다.
enum TextRecognizer {
    static func recognizeJapanese(in image: CGImage) async throws -> [OcrLine] {
        let width = Double(image.width)
        let height = Double(image.height)
        return try await withCheckedThrowingContinuation { continuation in
            let request = VNRecognizeTextRequest { request, error in
                if let error {
                    continuation.resume(throwing: error)
                    return
                }
                let observations = request.results as? [VNRecognizedTextObservation] ?? []
                let lines = observations.compactMap { observation -> OcrLine? in
                    guard let candidate = observation.topCandidates(1).first else { return nil }
                    let text = candidate.string.trimmingCharacters(in: .whitespaces)
                    guard !text.isEmpty else { return nil }
                    // Vision 좌표는 0...1, 왼쪽 아래 기준
                    let box = observation.boundingBox
                    return OcrLine(
                        text: text,
                        x: box.minX * width,
                        y: (1 - box.maxY) * height,
                        width: box.width * width,
                        height: box.height * height
                    )
                }
                continuation.resume(returning: lines)
            }
            request.recognitionLevel = .accurate
            request.recognitionLanguages = ["ja-JP"]
            request.usesLanguageCorrection = true
            do {
                try VNImageRequestHandler(cgImage: image).perform([request])
            } catch {
                continuation.resume(throwing: error)
            }
        }
    }
}
