import Combine
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// 앱에 들어온 스크린샷 하나 (단축어·사진 선택·Mac 화면 캡처). 화면 하나에 하나씩만 연다.
struct Snapshot: Identifiable {
    let id = UUID()
    /// 방향을 바로잡고 크기를 줄인 이미지
    let image: CGImage
    /// 웹 화면에 넘길 PNG (yomuko://app/__snapshot/<id>.png)
    let png: Data
    /// Mac에서 화면을 찍어 고른 자리 (화면 좌표). 이미지로 들어왔으면 nil
    let anchor: CGRect?
    /// 이미지 픽셀 하나가 화면에서 차지하는 포인트 (Mac 창 크기용). 모르면 nil
    let pointsPerPixel: Double?

    init(image: CGImage, png: Data, anchor: CGRect? = nil, pointsPerPixel: Double? = nil) {
        self.image = image
        self.png = png
        self.anchor = anchor
        self.pointsPerPixel = pointsPerPixel
    }
}

enum SnapshotError: Error, CustomLocalizedStringResourceConvertible {
    case unreadableImage

    var localizedStringResource: LocalizedStringResource {
        switch self {
        case .unreadableImage: "이미지를 열지 못했습니다"
        }
    }
}

/// 스냅샷 모드 상태. 단축어(App Intent)와 화면이 함께 쓴다.
@MainActor
final class SnapshotStore: ObservableObject {
    static let shared = SnapshotStore()

    @Published var current: Snapshot?
    @Published var errorMessage: String?
    /// 앱이 활성 상태가 아닐 때 스냅샷을 가린다 (앱 전환 화면 캡처에 남지 않게)
    @Published var obscured = false

    /// 이미지 데이터를 열어 스냅샷 화면을 띄운다. 이미지가 아니면 오류를 던진다.
    func open(imageData: Data, pointsPerPixel: Double? = nil) async throws {
        guard let prepared = await Self.prepare(imageData) else {
            throw unreadable()
        }
        errorMessage = nil
        current = Snapshot(image: prepared.image, png: prepared.png, pointsPerPixel: pointsPerPixel)
    }

    /// 화면에서 고른 영역을 연다 (Mac). anchor는 창이 덮을 화면 자리(포인트)로, 이미지보다 크면 이미지를 왼쪽 위에
    /// 두고 나머지를 검게 채운다 (작은 선택을 키우지 않고 1:1로 보인다). 1배율 화면에서 찍었으면 OCR이 잘 되게
    /// 두 배로 키운다 (이미 큰 조각은 메모리를 아끼려고 그대로 둔다)
    func open(image: CGImage, anchor: CGRect?, pointsPerPixel: Double) async throws {
        let canvas = Self.canvasSize(image: image, anchor: anchor, pointsPerPixel: pointsPerPixel)
        let upscale = pointsPerPixel >= 1 && canvas.width * canvas.height * 4 <= Double(Self.maxUpscaledPixels) ? 2 : 1
        guard let prepared = await Self.prepare(image, upscale: upscale, canvas: canvas) else {
            throw unreadable()
        }
        errorMessage = nil
        // 키우거나 줄인 만큼 픽셀당 포인트도 바꾼다
        let scaled = pointsPerPixel * canvas.width / Double(max(prepared.image.width, 1))
        current = Snapshot(image: prepared.image, png: prepared.png, anchor: anchor, pointsPerPixel: scaled)
    }

    /// 두 배로 키운 결과가 이보다 크면 키우지 않는다 (1배 4K 화면 전체를 7680×4320으로 늘리지 않게)
    nonisolated static let maxUpscaledPixels = 4096 * 4096

    /// 다시 그릴 바탕 크기 (원본 픽셀): 이미지와 anchor를 픽셀로 바꾼 크기 중 큰 쪽.
    /// 선택 영역을 픽셀로 바꿀 때의 반올림 차이(1~2픽셀)로는 넓히지 않는다 (가장자리에 검은 줄이 생기지 않게)
    nonisolated static func canvasSize(image: CGImage, anchor: CGRect?, pointsPerPixel: Double) -> CGSize {
        func side(_ pixels: Int, _ points: CGFloat) -> Double {
            let wanted = (Double(points) / pointsPerPixel).rounded()
            return wanted > Double(pixels) + 2 ? wanted : Double(pixels)
        }
        guard let anchor, pointsPerPixel > 0 else { return CGSize(width: image.width, height: image.height) }
        return CGSize(width: side(image.width, anchor.width), height: side(image.height, anchor.height))
    }

    func close() {
        current = nil
    }

    private func unreadable() -> SnapshotError {
        errorMessage = String(localized: SnapshotError.unreadableImage.localizedStringResource)
        return .unreadableImage
    }

    /// 긴 쪽이 이보다 크면 줄인다 (48MP 사진·아주 긴 스크린샷이 메모리를 다 쓰지 않게)
    nonisolated static let maxPixelSize = 8192

    /// EXIF 방향을 픽셀에 반영하고 크기를 제한해 PNG로 만든다. 메인 스레드 밖에서 돈다.
    @concurrent
    nonisolated static func prepare(_ data: Data) async -> (image: CGImage, png: Data)? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
            kCGImageSourceShouldCacheImmediately: true,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              let png = encode(image)
        else { return nil }
        return (image, png)
    }

    /// 찍은 화면 조각을 새 sRGB 비트맵에 다시 그린다 (upscale배, 긴 쪽은 maxPixelSize까지).
    /// canvas(원본 픽셀)가 이미지보다 크면 이미지를 왼쪽 위에 두고 나머지는 검게 채운다.
    /// cropping(to:)한 이미지는 화면 전체 프레임을 붙잡고 있어서 그대로 두면 큰 화면 한 장을 통째로 들고 있게 된다
    @concurrent
    nonisolated static func prepare(
        _ image: CGImage, upscale: Int, canvas: CGSize? = nil
    ) async -> (image: CGImage, png: Data)? {
        let base = canvas ?? CGSize(width: image.width, height: image.height)
        var scale = Double(max(upscale, 1))
        let longest = max(base.width, base.height) * scale
        if longest > Double(maxPixelSize) { scale *= Double(maxPixelSize) / longest }
        let pixelWidth = max(Int((base.width * scale).rounded()), 1)
        let pixelHeight = max(Int((base.height * scale).rounded()), 1)
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(
                  data: nil, width: pixelWidth, height: pixelHeight, bitsPerComponent: 8, bytesPerRow: 0,
                  space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
              )
        else { return nil }
        context.interpolationQuality = .high
        context.setFillColor(CGColor(gray: 0, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: pixelWidth, height: pixelHeight))
        // 바탕이 이미지보다 크지 않으면 바탕 전체에 그린다 (반올림 오차로 한 줄이 비지 않게)
        let drawWidth = base.width > Double(image.width) ? Double(image.width) * scale : Double(pixelWidth)
        let drawHeight = base.height > Double(image.height) ? Double(image.height) * scale : Double(pixelHeight)
        context.draw(image, in: CGRect(x: 0, y: Double(pixelHeight) - drawHeight, width: drawWidth, height: drawHeight))
        guard let redrawn = context.makeImage(), let png = encode(redrawn) else { return nil }
        return (redrawn, png)
    }

    /// PNG로 만든다 (메모리 안에서만)
    nonisolated static func encode(_ image: CGImage) -> Data? {
        let png = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(
            png as CFMutableData, UTType.png.identifier as CFString, 1, nil
        ) else { return nil }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return png as Data
    }
}
