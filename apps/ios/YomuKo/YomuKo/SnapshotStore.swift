import Combine
import SwiftUI
import UIKit

/// 앱에 들어온 스크린샷 하나 (단축어·사진 선택). 화면 하나에 하나씩만 연다.
struct Snapshot: Identifiable {
    let id = UUID()
    /// 방향을 바로잡은 이미지
    let image: UIImage
    /// 웹 화면에 넘길 PNG (yomuko://app/__snapshot/<id>.png)
    let png: Data
}

/// 스냅샷 모드 상태. 단축어(App Intent)와 화면이 함께 쓴다.
@MainActor
final class SnapshotStore: ObservableObject {
    static let shared = SnapshotStore()

    @Published var current: Snapshot?
    @Published var errorMessage: String?

    /// 이미지 데이터를 열어 스냅샷 화면을 띄운다. 이미지가 아니면 안내만 한다.
    func open(imageData: Data) {
        guard let decoded = UIImage(data: imageData), let upright = decoded.upright(),
              let png = upright.pngData()
        else {
            errorMessage = "이미지를 열지 못했습니다"
            return
        }
        errorMessage = nil
        current = Snapshot(image: upright, png: png)
    }

    func close() {
        current = nil
    }
}

extension UIImage {
    /// EXIF 방향을 픽셀에 반영한다 (OCR 좌표와 화면 좌표를 맞추기 위해)
    func upright() -> UIImage? {
        if imageOrientation == .up, cgImage != nil { return self }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let pixelSize = CGSize(width: size.width * scale, height: size.height * scale)
        let rendered = UIGraphicsImageRenderer(size: pixelSize, format: format).image { _ in
            draw(in: CGRect(origin: .zero, size: pixelSize))
        }
        return rendered.cgImage == nil ? nil : rendered
    }
}
