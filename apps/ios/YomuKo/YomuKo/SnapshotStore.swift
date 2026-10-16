import Combine
import ImageIO
import SwiftUI
import UniformTypeIdentifiers

/// 앱에 들어온 스크린샷 하나 (단축어·사진 선택). 화면 하나에 하나씩만 연다.
struct Snapshot: Identifiable {
    let id = UUID()
    /// 방향을 바로잡고 크기를 줄인 이미지
    let image: CGImage
    /// 웹 화면에 넘길 PNG (yomuko://app/__snapshot/<id>.png)
    let png: Data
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
    func open(imageData: Data) async throws {
        guard let prepared = await Self.prepare(imageData) else {
            errorMessage = String(localized: SnapshotError.unreadableImage.localizedStringResource)
            throw SnapshotError.unreadableImage
        }
        errorMessage = nil
        current = Snapshot(image: prepared.image, png: prepared.png)
    }

    func close() {
        current = nil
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
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            return nil
        }
        let png = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(
            png as CFMutableData, UTType.png.identifier as CFString, 1, nil
        ) else { return nil }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return (image, png as Data)
    }
}
