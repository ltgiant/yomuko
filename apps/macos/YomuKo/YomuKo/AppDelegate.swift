//
//  AppDelegate.swift
//  YomuKo
//
//  Created by jihoon_macbook_air_13_m2 on 2026. 10. 16..
//

import AppKit

/// 스토리보드 없이 시작한다 (@main을 AppDelegate에 붙이면 delegate가 정해지지 않는다)
@main
enum YomuKoMain {
    static let delegate = AppDelegate()

    static func main() {
        let app = NSApplication.shared
        app.delegate = delegate
        app.run()
    }
}

/// 메뉴 막대에 남는 앱: 전역 단축키·메뉴 막대 아이콘·홈 창·스냅샷 창
final class AppDelegate: NSObject, NSApplicationDelegate {
    let access = ScreenAccess()
    let hotKeys = HotKeyCenter.shared
    private(set) lazy var home = HomeModel(
        access: access, store: .shared, hotKeys: hotKeys, hotKey: HotKeyCenter.saved()
    )
    private(set) var snapshotWindows: SnapshotWindowController?
    private(set) lazy var capture = CaptureCoordinator(
        freezer: ScreenCaptureKitFreezer(),
        access: access,
        picker: RegionPicker(),
        showPermissionHelp: { [weak self] in self?.showHome(emphasis: .permission) },
        showCaptureFailure: { [weak self] in self?.showHome(emphasis: .captureFailed) },
        open: { [weak self] selection in
            do {
                try await SnapshotStore.shared.open(selection)
            } catch {
                self?.showHome() // 오류 문구는 SnapshotStore가 넣었다
            }
        }
    )
    private var homeWindow: HomeWindowController?
    private var statusMenu: StatusMenu?

    func applicationWillFinishLaunching(_ notification: Notification) {
        // 메뉴 막대 앱으로 시작하고 창을 띄울 때만 Dock에 보인다 (AppPresence). 일반 앱으로 시작하면 활성화되지 않았을 때
        // 창이 지금 Space(전체 화면 앱 등)에 나오지 않는다
        NSApp.setActivationPolicy(.accessory)
        NSApp.mainMenu = MainMenu.make(hotKey: HotKeyCenter.saved())
        // 앱을 열자마자 들어온 단축어 이미지도 놓치지 않게 먼저 만든다
        snapshotWindows = SnapshotWindowController(store: .shared)
        ImageInput.presentError = { [weak self] in self?.showHome() }
        home.onCapture = { [weak self] in self?.startCapture(.home) }
        // 새로 찍기 시작하면 지난번 안내(권한·찍기 실패)를 지운다 (필요하면 다시 띄운다)
        capture.onBegin = { [weak self] in self?.home.emphasis = .none }
        home.onHotKeyChange = { [weak self] key in self?.hotKeyChanged(key) }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // 로그인 항목으로 열렸는지는 지금(열기 Apple 이벤트를 처리하는 동안)만 알 수 있다
        let loginLaunch = LoginItem.launchedAtLogin()
        #if DEBUG
        if let mode = SelfTest.requestedMode() {
            SelfTest.run(mode, app: self)
            return
        }
        #endif
        let relaunched = LaunchArgument.value("YomuKoRelaunch") == "YES"
        if !relaunched, handOffToRunningCopy() { return }
        Task {
            if relaunched { await waitForPreviousCopyToExit() }
            finishLaunching(loginLaunch: loginLaunch)
        }
    }

    private func finishLaunching(loginLaunch: Bool) {
        hotKeys.onPress = { [weak self] in self?.startCapture(.hotKey) }
        let saved = HotKeyCenter.saved()
        do {
            try hotKeys.register(saved)
        } catch {
            home.reportRegistrationFailure(error)
        }
        statusMenu = StatusMenu(target: self, hotKey: hotKeys.current)
        MainMenu.updateCaptureItem(hotKey: hotKeys.current)
        access.refresh()
        NotificationCenter.default.addObserver(
            forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { _ = self?.access.refresh() }
        }
        if hotKeys.current == nil {
            showHome()
        } else if loginLaunch {
            // 로그인할 때는 창 없이 메뉴 막대에만 둔다
            NSApp.setActivationPolicy(.accessory)
        } else {
            DispatchQueue.main.async { [weak self] in
                // 단축어가 앱을 열었으면 스냅샷 창만 보인다
                if SnapshotStore.shared.current == nil { self?.showHome() }
            }
        }
    }

    /// 이미 떠 있는 YomuKo가 있으면 그쪽 홈 창을 열고 이 앱은 끝낸다 (단축키가 두 번 잡히지 않게)
    private func handOffToRunningCopy() -> Bool {
        guard let other = otherRunningCopies().first else { return false }
        let url = other.bundleURL ?? Bundle.main.bundleURL
        NSWorkspace.shared.openApplication(at: url, configuration: NSWorkspace.OpenConfiguration()) { _, _ in
            DispatchQueue.main.async { NSApp.terminate(nil) }
        }
        return true
    }

    /// 「YomuKo 다시 열기」로 열렸으면 앞의 앱이 끝날 때까지 3초까지 기다린다
    private func waitForPreviousCopyToExit() async {
        for _ in 0..<30 where !otherRunningCopies().isEmpty {
            try? await Task.sleep(for: .milliseconds(100))
        }
    }

    private func otherRunningCopies() -> [NSRunningApplication] {
        guard let identifier = Bundle.main.bundleIdentifier else { return [] }
        let pid = ProcessInfo.processInfo.processIdentifier
        return NSRunningApplication.runningApplications(withBundleIdentifier: identifier)
            .filter { $0.processIdentifier != pid && !$0.isTerminated }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows { showHome() }
        return true
    }

    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool {
        true
    }

    // MARK: 창

    func showHome(emphasis: HomeEmphasis = .none) {
        let controller = homeWindow ?? HomeWindowController(model: home)
        homeWindow = controller
        if emphasis != .none || !controller.isVisible { home.emphasis = emphasis }
        controller.present()
    }

    var isHomeVisible: Bool { homeWindow?.isVisible == true }

    private func startCapture(_ source: CaptureSource) {
        capture.start(source: source)
    }

    private func hotKeyChanged(_ key: HotKey?) {
        MainMenu.updateCaptureItem(hotKey: key)
        statusMenu?.updateCaptureItem(hotKey: key)
    }

    // MARK: 메뉴 동작 (응답 사슬의 끝)

    @objc func captureScreen(_ sender: Any?) {
        startCapture(.menu)
    }

    @objc func captureFromStatusMenu(_ sender: Any?) {
        startCapture(.menu)
    }

    @objc func openDocument(_ sender: Any?) {
        ImageInput.runOpenPanel()
    }

    /// 홈 창·스냅샷 창에 초점 받은 입력란이 없으면 ⌘V가 여기까지 온다
    @objc func paste(_ sender: Any?) {
        ImageInput.pasteFromGeneralPasteboard()
    }

    @objc func showHomeWindow(_ sender: Any?) {
        showHome()
    }

    @objc func showUsage(_ sender: Any?) {
        showHome()
    }

    @objc func toggleLoginItem(_ sender: Any?) {
        home.setLoginEnabled(!LoginItem.isEnabled)
    }
}

/// 실행할 때 넘긴 인자 (`-이름 값`). UserDefaults의 인자 영역만 읽는다: 저장된 설정에 같은 이름이 남아 있어도
/// 매번 그렇게 실행되지 않게 한다
enum LaunchArgument {
    static func value(_ name: String) -> String? {
        UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)[name] as? String
    }
}
