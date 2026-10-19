import Foundation

func runScreenAccessTests() {
    // 이름을 고정해 실행할 때마다 설정 파일이 늘지 않게 한다 (끝나면 비운다)
    let suite = "dev.yomuko.nativetests"
    guard let defaults = UserDefaults(suiteName: suite) else {
        return Harness.check(false, "임시 UserDefaults")
    }
    defer { defaults.removePersistentDomain(forName: suite) }
    var granted = false
    var requests = 0
    let access = ScreenAccess(preflight: { granted }, request: { requests += 1; return granted }, defaults: defaults)

    Harness.equal(access.refresh(), .notAsked, "처음에는 묻지 않은 상태")
    Harness.check(!access.hasAsked, "처음에는 물은 적이 없다")
    Harness.equal(requests, 0, "refresh는 묻지 않는다")
    Harness.check(!access.requestAccess(), "macOS는 답을 기다리지 않고 false")
    Harness.equal(access.state, .requested, "막 물었으면 requested (아직 거절이 아니다)")
    Harness.check(access.hasAsked, "물은 것을 기억한다")
    Harness.equal(requests, 1, "requestAccess만 묻는다")
    Harness.equal(access.refresh(), .requested, "이번 실행에서는 계속 requested (앱이 앞으로 와도)")
    let nextLaunch = ScreenAccess(preflight: { granted }, request: { requests += 1; return granted }, defaults: defaults)
    Harness.equal(nextLaunch.refresh(), .denied, "다음 실행에서 꺼져 있으면 denied")
    granted = true
    Harness.equal(access.refresh(), .granted, "켜면 granted")
    access.captureWasDeclined()
    Harness.equal(access.state, .denied, "찍다가 거절되면 denied")
    granted = false
    Harness.equal(access.refresh(), .denied, "거절된 뒤에는 requested로 돌아가지 않는다")
    granted = true
    for _ in 0..<3 { access.refresh() }
    Harness.equal(requests, 1, "refresh를 여러 번 해도 묻지 않는다")
    Harness.equal(access.state, .denied, "거절된 실행에서는 확인이 켜짐이어도 denied (홈 창이 다시 확인해도 안내가 남는다)")

    // 켜진 상태에서 바로 거절된 경우 (macOS가 계속 허용할지 다시 물었을 때): 홈 창의 refresh가 덮어쓰지 않는다
    let declined = ScreenAccess(preflight: { true }, request: { requests += 1; return true }, defaults: defaults)
    Harness.equal(declined.refresh(), .granted, "거절 전에는 granted")
    declined.captureWasDeclined()
    Harness.equal(declined.refresh(), .denied, "거절 뒤 refresh도 denied")

    let fresh = ScreenAccess(preflight: { true }, request: { requests += 1; return true }, defaults: defaults)
    Harness.equal(fresh.refresh(), .granted, "이미 켜져 있으면 granted")
    Harness.equal(requests, 1, "켜져 있어도 묻지 않는다")
}
