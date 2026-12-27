import Combine
import CoreGraphics
import Foundation

/// 화면 기록 권한 상태
nonisolated enum ScreenAccessState: String, Equatable, Sendable {
    /// 켜져 있다
    case granted
    /// 아직 묻지 않았다 (홈 창의 「권한 허용…」으로만 묻는다)
    case notAsked
    /// 이번 실행에서 막 물었다. macOS 창에서 허용해도 YomuKo를 다시 열어야 켜진다
    case requested
    /// 앞서 물었는데 꺼져 있거나, 찍다가 거절됐다
    case denied
}

/// 화면 기록 권한. 평소에는 조용히 확인만 하고(CGPreflightScreenCaptureAccess),
/// 시스템 권한 창은 사용자가 홈 창에서 「계속」을 눌렀을 때만 띄운다 (requestAccess)
@MainActor
final class ScreenAccess: ObservableObject {
    /// 한 번이라도 물었는지 (UserDefaults)
    static let requestedKey = "screenCaptureRequested"

    @Published private(set) var state: ScreenAccessState = .notAsked

    private let preflight: () -> Bool
    private let request: () -> Bool
    private let defaults: UserDefaults
    /// 이번 실행에서 물었는지 (macOS의 답을 앱이 알 수 없어서, 다시 열 때까지 .requested로 둔다)
    private var requestedThisLaunch = false
    /// 이번 실행에서 찍다가 거절됐는지. 권한을 끈 직후나 macOS가 다시 물었을 때 거절하면 확인(preflight)은
    /// 이 실행이 끝날 때까지 켜짐으로 남는다. 다시 열 때까지 .denied로 둬야 안내가 보인다
    private var declinedThisLaunch = false

    /// preflight·request는 테스트와 자기 점검에서 바꿔 끼운다
    init(
        preflight: @escaping () -> Bool = { CGPreflightScreenCaptureAccess() },
        request: @escaping () -> Bool = { CGRequestScreenCaptureAccess() },
        defaults: UserDefaults = .standard
    ) {
        self.preflight = preflight
        self.request = request
        self.defaults = defaults
    }

    /// 묻지 않고 지금 상태를 읽는다 (실행할 때·앱이 앞으로 올 때·찍기 전마다)
    @discardableResult
    func refresh() -> ScreenAccessState {
        let next: ScreenAccessState = if preflight() {
            declinedThisLaunch ? .denied : .granted
        } else if requestedThisLaunch {
            .requested
        } else {
            hasAsked ? .denied : .notAsked
        }
        if next != state { state = next }
        return next
    }

    /// 앞서(이 실행이나 지난 실행에서) 물은 적이 있는지. 있으면 macOS가 권한 창을 다시 띄우지 않는다
    var hasAsked: Bool { defaults.bool(forKey: Self.requestedKey) }

    /// 시스템 권한 창을 띄운다 (macOS는 처음 한 번만 띄우고, 띄워도 답을 기다리지 않고 false를 돌려준다).
    /// 켜진 상태면 true
    @discardableResult
    func requestAccess() -> Bool {
        defaults.set(true, forKey: Self.requestedKey)
        requestedThisLaunch = true
        let granted = request()
        state = granted ? .granted : .requested
        return granted
    }

    /// 찍다가 거절됐을 때 (권한을 껐거나 macOS가 계속 허용할지 다시 물었을 때)
    func captureWasDeclined() {
        defaults.set(true, forKey: Self.requestedKey)
        requestedThisLaunch = false
        declinedThisLaunch = true
        state = .denied
    }
}
