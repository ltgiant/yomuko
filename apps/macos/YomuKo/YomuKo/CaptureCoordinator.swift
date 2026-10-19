import Foundation
import ScreenCaptureKit

/// 화면에서 읽기를 누른 곳
enum CaptureSource {
    case hotKey
    /// 메뉴 막대·파일 메뉴 (메뉴가 닫힐 때까지 잠깐 기다린다)
    case menu
    case home
}

/// 화면에서 읽기: 권한 확인(묻지 않음) → 모든 화면 멈추기 → 영역 고르기 → 스냅샷 창
final class CaptureCoordinator {
    /// 권한은 켜져 있는데 찍지 못했을 때 (권한을 막 켰는데 앱을 다시 열지 않았거나, 화면 구성이 바뀌던 중)
    static let captureFailedMessage = "화면을 찍지 못했습니다. 권한을 막 켰다면 YomuKo를 다시 열어야 합니다."

    private let freezer: ScreenFreezing
    private let access: ScreenAccess
    private let picker: RegionPicker
    private let showPermissionHelp: () -> Void
    private let showCaptureFailure: () -> Void
    private let open: (RegionSelection) async -> Void
    private var lastStart: ContinuousClock.Instant?
    private var freezing = false

    /// 메뉴 단축키와 Carbon 단축키가 함께 들어오는 경우를 한 번으로 친다
    private static let duplicateWindow: Duration = .milliseconds(300)
    private static let menuCloseDelay: Duration = .milliseconds(200)

    init(
        freezer: ScreenFreezing,
        access: ScreenAccess,
        picker: RegionPicker,
        showPermissionHelp: @escaping () -> Void,
        showCaptureFailure: @escaping () -> Void,
        open: @escaping (RegionSelection) async -> Void
    ) {
        self.freezer = freezer
        self.access = access
        self.picker = picker
        self.showPermissionHelp = showPermissionHelp
        self.showCaptureFailure = showCaptureFailure
        self.open = open
    }

    var isPicking: Bool { picker.isActive }
    /// 새로 찍기 시작할 때 (같은 누름이 두 번 온 것·고르기 취소는 빼고)
    var onBegin: (() -> Void)?

    func start(source: CaptureSource) {
        let now = ContinuousClock.now
        if let lastStart, now - lastStart < Self.duplicateWindow { return }
        lastStart = now
        // 고르는 중에 다시 누르면 취소
        if picker.isActive {
            picker.cancel()
            return
        }
        guard !freezing else { return }
        onBegin?()
        // 묻지 않고 확인만 한다. 꺼져 있으면 안내 창 (권한 창·ScreenCaptureKit·클립보드는 건드리지 않는다)
        guard access.refresh() == .granted else {
            showPermissionHelp()
            return
        }
        freezing = true
        Task {
            await run(source)
        }
    }

    private func run(_ source: CaptureSource) async {
        if source == .menu { try? await Task.sleep(for: Self.menuCloseDelay) }
        guard let selection = await freezeAndPick() else { return }
        await open(selection)
    }

    /// 멈춘 화면은 이 함수 안에서만 들고 있다 (고르기가 끝나면 바로 놓는다)
    private func freezeAndPick() async -> RegionSelection? {
        let screens: [FrozenScreen]
        do {
            screens = try await freezer.freeze()
            freezing = false
        } catch {
            freezing = false
            if Self.isUserDeclined(error) {
                access.captureWasDeclined()
                showPermissionHelp()
            } else {
                // 권한을 막 켰지만 앱을 다시 열지 않았을 때도 여기로 온다 (확인은 켜짐으로 나온다)
                showCaptureFailure()
            }
            return nil
        }
        // 맞는 화면이 하나도 없으면 (찍는 사이에 모니터를 꽂거나 뺐을 때) 조용히 끝내지 않고 알린다
        guard !screens.isEmpty else {
            showCaptureFailure()
            return nil
        }
        return await picker.pick(from: screens)
    }

    /// 권한을 껐거나 macOS가 계속 허용할지 다시 물어 거절됐을 때 (SCStreamErrorUserDeclined, -3801)
    nonisolated static func isUserDeclined(_ error: Error) -> Bool {
        let error = error as NSError
        return error.domain == SCStreamErrorDomain && error.code == SCStreamError.Code.userDeclined.rawValue
    }
}
