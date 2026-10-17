import CoreGraphics
import Foundation
import ImageIO
import os

/// 동시에 돌리는 글자 인식 수를 제한한다 (Vision은 무겁고 확장 프로세스의 메모리 한도가 작다)
actor RecognitionGate {
    private let limit: Int
    private var running = 0
    private var waiters: [CheckedContinuation<Void, Never>] = []

    init(limit: Int) {
        self.limit = limit
    }

    func acquire() async {
        if running < limit {
            running += 1
            return
        }
        // 끝난 인식의 자리를 물려받는다
        await withCheckedContinuation { waiters.append($0) }
    }

    func release() {
        if waiters.isEmpty {
            running -= 1
        } else {
            waiters.removeFirst().resume()
        }
    }
}

/// Safari 확장의 이미지 속 글자 읽기 요청 (웹페이지 이미지 → 기기 안 Vision OCR).
/// 이미지는 기기 밖으로 나가지 않는다. iOS·macOS 확장이 함께 쓴다.
nonisolated enum ImageOCR {
    private static let log = Logger(subsystem: "dev.yomuko.YomuKo", category: "ImageOCR")

    /// 긴 쪽이 이보다 크면 줄인다 (확장 메모리 한도 안에서 OCR이 돌게)
    static let maxPixelSize = 3000
    /// 받는 이미지 크기 상한 (base64 글자 수, 웹 쪽 8MB 상한과 맞춘다)
    static let maxBase64Length = 12 * 1024 * 1024
    /// 원본 픽셀 수 상한. 작게 압축된 거대한 PNG는 줄이기 전에 통째로 풀려(픽셀당 4바이트) 확장이 메모리
    /// 초과로 죽는다. iOS 확장의 메모리 한도가 더 작다
    #if os(iOS)
    static let maxSourcePixels = 16_000_000
    private static let gate = RecognitionGate(limit: 1)
    #else
    static let maxSourcePixels = 40_000_000
    private static let gate = RecognitionGate(limit: 2)
    #endif

    /// base64 이미지를 EXIF 방향을 반영해 크기를 제한한 CGImage로 푼다
    static func decode(base64: String) -> CGImage? {
        guard base64.utf8.count <= maxBase64Length,
              let data = Data(base64Encoded: base64),
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int,
              width > 0, height > 0, width * height <= maxSourcePixels
        else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
            kCGImageSourceShouldCacheImmediately: true,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }

    /// 확장 메시지 {type: "ocr", image: base64}에 답한다.
    /// 성공: {ok: true, width, height, lines}. 풀 수 없는 이미지(손상·너무 큼)는 {ok: false, error: "unreadable"}로
    /// 답해 웹 쪽이 다시 묻지 않게 한다.
    static func respond(to message: [String: Any]) async -> [String: Any] {
        guard message["type"] as? String == "ocr", let base64 = message["image"] as? String else {
            return ["ok": false, "error": "bad_request"]
        }
        await gate.acquire()
        let reply = await recognize(base64: base64)
        await gate.release()
        return reply
    }

    private static func recognize(base64: String) async -> [String: Any] {
        guard let image = decode(base64: base64) else {
            log.notice("cannot decode image (\(base64.utf8.count) base64 bytes)")
            return ["ok": false, "error": "unreadable"]
        }
        do {
            let lines = try await TextRecognizer.recognizeJapanese(in: image)
            log.notice("read \(image.width)x\(image.height): \(lines.count) lines")
            return [
                "ok": true,
                "width": image.width,
                "height": image.height,
                "lines": lines.map(\.payload),
            ]
        } catch {
            log.error("vision failed: \(error.localizedDescription, privacy: .public)")
            return ["ok": false, "error": "vision"]
        }
    }
}
