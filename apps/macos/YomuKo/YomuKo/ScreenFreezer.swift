import AppKit
import ScreenCaptureKit

/// 멈춘 화면 하나: 단축키를 누른 순간의 모니터 한 대 (YomuKo 창은 빼고 찍는다)
struct FrozenScreen {
    /// NSScreen.frame (Cocoa 화면 좌표)
    let frame: CGRect
    let visibleFrame: CGRect
    let image: CGImage
}

extension NSScreen {
    /// CoreGraphics 디스플레이 번호 (ScreenCaptureKit의 SCDisplay와 맞춘다)
    var displayID: CGDirectDisplayID? {
        (deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
    }
}

/// 모든 화면을 한 번씩 찍는다 (자기 점검·테스트에서는 가짜로 바꾼다)
protocol ScreenFreezing {
    func freeze() async throws -> [FrozenScreen]
}

/// ScreenCaptureKit으로 화면마다 한 장씩 찍는다 (macOS 14 API만 쓴다). 화면 기록 권한이 있어야 한다
final class ScreenCaptureKitFreezer: ScreenFreezing {
    func freeze() async throws -> [FrozenScreen] {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        // 우리 창(홈·스냅샷 창·메뉴 막대 아이콘)은 찍지 않는다
        let pid = ProcessInfo.processInfo.processIdentifier
        let ours = content.windows.filter { $0.owningApplication?.processID == pid }
        var frozen: [FrozenScreen] = []
        // 화면마다 차례로 찍는다 (주 액터에서 하나씩 기다린다)
        for screen in NSScreen.screens {
            guard let id = screen.displayID, let display = content.displays.first(where: { $0.displayID == id })
            else { continue }
            let filter = SCContentFilter(display: display, excludingWindows: ours)
            let configuration = SCStreamConfiguration()
            let scale = CGFloat(filter.pointPixelScale)
            configuration.width = Int((filter.contentRect.width * scale).rounded())
            configuration.height = Int((filter.contentRect.height * scale).rounded())
            configuration.captureResolution = .best
            configuration.showsCursor = false
            configuration.scalesToFit = false
            let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
            frozen.append(FrozenScreen(frame: screen.frame, visibleFrame: screen.visibleFrame, image: image))
        }
        return frozen
    }
}
