import AppKit
import Combine
import SafariServices
import ServiceManagement
import SwiftUI

/// 홈 창이 무엇을 앞에 보일지
enum HomeEmphasis {
    case none
    /// 단축키를 눌렀는데 권한이 없다 (안내 띠)
    case permission
    /// 권한은 켜져 있는데 찍지 못했다 (화면에서 읽기 칸에 까닭과 「YomuKo 다시 열기」)
    case captureFailed
}

enum SafariExtensionState {
    /// 아직 읽는 중 (창을 열자마자)
    case checking
    case on
    case off
    case unknown
}

/// 홈 창 상태: Safari 확장, 화면 기록 권한, 단축키 녹음, 로그인 항목, 오류
final class HomeModel: ObservableObject {
    @Published var emphasis: HomeEmphasis = .none
    @Published private(set) var extensionState: SafariExtensionState = .checking
    @Published private(set) var hotKey: HotKey
    @Published private(set) var recording = false
    @Published var hotKeyMessage: String?
    @Published private(set) var loginStatus: SMAppService.Status = .notRegistered
    @Published var loginMessage: String?
    @Published var showingPermissionSheet = false
    /// 「YomuKo 다시 열기」가 새 앱을 열지 못했을 때
    @Published var relaunchMessage: String?

    let access: ScreenAccess
    /// 홈 창 (단축키 녹음은 이 창의 키 입력만 가로챈다)
    weak var window: NSWindow?
    let store: SnapshotStore
    /// 지금 화면에서 읽기
    var onCapture: (() -> Void)?
    /// 단축키가 바뀌었을 때 (메뉴에 보인다)
    var onHotKeyChange: ((HotKey?) -> Void)?

    private let hotKeys: HotKeyCenter
    private var monitor: Any?
    private var previous: HotKey?

    init(access: ScreenAccess, store: SnapshotStore, hotKeys: HotKeyCenter, hotKey: HotKey) {
        self.access = access
        self.store = store
        self.hotKeys = hotKeys
        self.hotKey = hotKey
    }

    private var extensionIdentifier: String? {
        Bundle.main.bundleIdentifier.map { $0 + ".Extension" }
    }

    /// 홈 창이 보일 때마다 다시 읽는다
    func refresh() {
        access.refresh()
        loginStatus = LoginItem.status
        guard let extensionIdentifier else { return }
        Task {
            let state = try? await SFSafariExtensionManager.stateOfSafariExtension(withIdentifier: extensionIdentifier)
            extensionState = state.map { $0.isEnabled ? .on : .off } ?? .unknown
        }
    }

    func capture() {
        onCapture?()
    }

    func openSafariSettings() {
        guard let extensionIdentifier else { return }
        // 템플릿과 달리 앱을 끝내지 않는다 (메뉴 막대에서 단축키를 기다린다)
        Task { try? await SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionIdentifier) }
    }

    // MARK: 화면 기록 권한

    /// 설명 창의 「계속」: 시스템 권한 창을 띄운다. macOS는 처음 한 번만 묻고 답을 기다리지 않으므로,
    /// 처음이면 macOS 창에 맡기고(시스템 설정을 함께 열면 그 창을 가린다) 앞서 물은 적이 있을 때만 시스템 설정을 연다
    func confirmPermissionRequest() {
        showingPermissionSheet = false
        let askedBefore = access.hasAsked
        if !access.requestAccess(), askedBefore { openPrivacySettings() }
    }

    func openPrivacySettings() {
        let pane = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
        let security = URL(string: "x-apple.systempreferences:com.apple.preference.security")
        if let pane, NSWorkspace.shared.open(pane) { return }
        if let security { NSWorkspace.shared.open(security) }
    }

    /// 권한을 켠 뒤: 새 YomuKo를 열고 이 앱은 끝낸다 (새 앱은 단일 실행 검사를 건너뛴다).
    /// 새 앱을 열지 못하면 끝내지 않고 까닭을 보인다 (단축키와 메뉴 막대 아이콘이 함께 사라지지 않게)
    func relaunch() {
        let configuration = NSWorkspace.OpenConfiguration()
        configuration.createsNewApplicationInstance = true
        configuration.arguments = ["-YomuKoRelaunch", "YES"]
        relaunchMessage = nil
        Task {
            do {
                _ = try await NSWorkspace.shared.openApplication(at: Bundle.main.bundleURL, configuration: configuration)
                NSApp.terminate(nil)
            } catch {
                relaunchMessage = "YomuKo를 다시 열지 못했습니다. 메뉴 막대의 YomuKo에서 「YomuKo 종료」를 고른 뒤 직접 다시 여세요."
            }
        }
    }

    // MARK: 단축키

    /// 「변경…」: 지금 단축키를 풀고(누르면 실행 대신 녹음되게) 다음 키를 기다린다
    func beginRecording() {
        guard !recording else { return }
        previous = hotKeys.current
        hotKeys.unregister()
        hotKeyMessage = nil
        recording = true
        // 홈 창의 키만 가로챈다 (스냅샷 창의 ⌘W·esc 등은 그대로 간다). 창이 키를 잃으면 녹음을 그만둔다
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self, event.window === self.window else { return event }
            self.record(event)
            return nil
        }
    }

    /// 창을 닫는 등으로 녹음을 그만둘 때 (앞의 단축키를 되살린다)
    func cancelRecording() {
        guard recording else { return }
        let fallback = previous
        stopRecording()
        restore(fallback)
    }

    /// 「기본값으로」
    func resetHotKey() {
        apply(.standard, fallback: hotKeys.current)
    }

    private func record(_ event: NSEvent) {
        let modifiers = event.modifierFlags.intersection([.command, .option, .control, .shift])
        if event.keyCode == 53, modifiers.isEmpty {
            cancelRecording()
            return
        }
        guard let key = HotKey(event: event) else { return } // 표에 없는 키는 무시하고 계속 기다린다
        let fallback = previous
        stopRecording()
        if let problem = HotKey.validate(key, reserved: HotKey.systemReserved(), menuShortcuts: MainMenu.shortcuts) {
            hotKeyMessage = problem.message
            restore(fallback)
            return
        }
        apply(key, fallback: fallback)
    }

    /// 등록하고 저장한다. 실패하면 까닭을 보이고 앞의 단축키를 되살린다
    private func apply(_ key: HotKey, fallback: HotKey?) {
        do {
            try hotKeys.register(key)
            HotKeyCenter.save(key)
            hotKey = key
            hotKeyMessage = nil
            onHotKeyChange?(key)
        } catch {
            hotKeyMessage = error.message
            restore(fallback)
        }
    }

    private func stopRecording() {
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
        previous = nil
        recording = false
    }

    private func restore(_ key: HotKey?) {
        if let key { try? hotKeys.register(key) }
        onHotKeyChange?(hotKeys.current)
    }

    /// 실행할 때 저장된 단축키를 등록하지 못했으면 홈 창에 까닭을 보인다
    func reportRegistrationFailure(_ problem: HotKeyProblem) {
        hotKeyMessage = problem.message
    }

    // MARK: 로그인 항목

    var loginEnabled: Bool { loginStatus == .enabled || loginStatus == .requiresApproval }

    func setLoginEnabled(_ enabled: Bool) {
        do {
            try LoginItem.setEnabled(enabled)
            loginMessage = nil
        } catch {
            loginMessage = enabled ? "로그인 항목에 넣지 못했습니다" : "로그인 항목에서 빼지 못했습니다"
        }
        loginStatus = LoginItem.status
    }
}

/// 홈 창 (iOS 홈 화면과 같은 말투). Main.html 템플릿을 바꾼다
struct HomeView: View {
    @ObservedObject var model: HomeModel
    @ObservedObject var access: ScreenAccess
    @ObservedObject var store: SnapshotStore

    var body: some View {
        Form {
            introSection
            // 권한이 켜져 있으면 띠를 보이지 않는다 (찍기 실패는 화면에서 읽기 칸에 따로 보인다)
            if model.emphasis == .permission, access.state != .granted {
                Section {
                    Label {
                        Text("지금은 권한이 없어 화면을 찍을 수 없습니다. 권한 없이 쓰려면 ⌃⇧⌘4로 찍은 뒤 이 창에서 ⌘V를 누르세요.")
                    } icon: {
                        Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                    }
                }
            }
            // Safari 확장이 아직 꺼져 있으면 (처음 설치) 맨 위에 둔다. 안내 띠를 보일 때는 화면에서 읽기가 먼저다
            if safariFirst { safariSection }
            screenSection
            imageSection
            shortcutsSection
            if !safariFirst { safariSection }
            appSection
        }
        .formStyle(.grouped)
        .frame(minWidth: 480, minHeight: 420)
        .sheet(isPresented: $model.showingPermissionSheet) {
            PermissionSheet(
                onContinue: { model.confirmPermissionRequest() },
                onCancel: { model.showingPermissionSheet = false }
            )
        }
    }

    private var safariFirst: Bool {
        (model.extensionState == .off || model.extensionState == .unknown) && model.emphasis == .none
    }

    /// 모든 길(단축키·이미지·단축어)에 함께 걸리는 약속
    private var introSection: some View {
        Section {
            Text("화면이나 이미지 속 일본어 단어에 마우스를 올리면 뜻·읽기·한자음이 보입니다. 찍은 화면과 연 이미지는 저장되지 않고, 창을 닫으면 지워집니다. 이미지는 이 Mac 밖으로 나가지 않습니다.")
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var screenSection: some View {
        Section {
            LabeledContent("단축키") {
                HStack(spacing: 8) {
                    if model.recording {
                        Text("새 단축키를 누르세요… (esc: 취소)").foregroundStyle(.secondary)
                    } else {
                        VStack(alignment: .trailing, spacing: 0) {
                            Text(model.hotKey.display)
                            Text(model.hotKey.spelledOut).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    Button("변경…") { model.beginRecording() }
                        .disabled(model.recording)
                    Button("기본값으로") { model.resetHotKey() }
                        .disabled(model.recording || model.hotKey == .standard)
                }
            }
            if let message = model.hotKeyMessage {
                Text(message).foregroundStyle(.red)
            }
            Button("지금 화면에서 읽기") { model.capture() }
            if model.emphasis == .captureFailed {
                VStack(alignment: .leading, spacing: 8) {
                    Label {
                        Text(CaptureCoordinator.captureFailedMessage)
                    } icon: {
                        Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                    }
                    Button("YomuKo 다시 열기") { model.relaunch() }
                }
            }
            permissionRow
            if let message = model.relaunchMessage {
                Text(message).foregroundStyle(.red)
            }
        } header: {
            Text("화면에서 읽기")
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                Text("단축키를 누르면 화면이 잠시 멈춥니다. ⇧⌘4처럼 읽을 곳을 끌어서 고르면 그 자리에 YomuKo 창이 열립니다. Return을 누르면 화면 전체를 고르고, esc를 누르면 취소합니다. 창을 닫아도 단축키는 계속 작동합니다 (메뉴 막대에 YomuKo 아이콘).")
                if access.state == .granted {
                    Text("macOS가 가끔(한 달에 한 번쯤) 화면 기록을 계속 허용할지 다시 물을 수 있습니다.")
                }
                Text("다른 앱이 같은 단축키를 쓰면 YomuKo가 알 수 없습니다. 눌러도 반응이 없으면 다른 단축키로 바꾸세요.")
            }
            .footerStyle()
        }
    }

    /// macOS 15부터 시스템 설정의 이름이 바뀌었다 (14: 화면 기록)
    private var screenRecordingPane: String {
        let sequoia = OperatingSystemVersion(majorVersion: 15, minorVersion: 0, patchVersion: 0)
        return ProcessInfo.processInfo.isOperatingSystemAtLeast(sequoia) ? "화면 및 시스템 오디오 녹음" : "화면 기록"
    }

    @ViewBuilder
    private var permissionRow: some View {
        switch access.state {
        case .granted:
            Text("화면 기록 권한: 켜짐")
        case .notAsked:
            HStack {
                Text("화면에서 읽으려면 화면 기록 권한이 필요합니다.")
                Spacer()
                Button("권한 허용…") { model.showingPermissionSheet = true }
            }
        case .requested:
            VStack(alignment: .leading, spacing: 8) {
                Text("macOS가 묻는 창에서 화면 기록을 허용한 뒤 「YomuKo 다시 열기」를 누르세요. 묻는 창이 보이지 않으면 시스템 설정 → 개인정보 보호 및 보안 → \(screenRecordingPane)에서 YomuKo를 켜세요.")
                    .fixedSize(horizontal: false, vertical: true)
                HStack {
                    Button("시스템 설정 열기") { model.openPrivacySettings() }
                    Button("YomuKo 다시 열기") { model.relaunch() }
                }
            }
        case .denied:
            VStack(alignment: .leading, spacing: 8) {
                Text("화면 기록 권한이 꺼져 있습니다. 시스템 설정 → 개인정보 보호 및 보안 → \(screenRecordingPane)에서 YomuKo를 켠 뒤 「YomuKo 다시 열기」를 누르세요.")
                    .fixedSize(horizontal: false, vertical: true)
                HStack {
                    Button("시스템 설정 열기") { model.openPrivacySettings() }
                    Button("YomuKo 다시 열기") { model.relaunch() }
                }
            }
        }
    }

    private var imageSection: some View {
        Section("이미지에서 읽기 · 권한 필요 없음") {
            Button("이미지 열기…") { ImageInput.runOpenPanel() }
            Text("⌃⇧⌘4로 화면을 클립보드에 찍은 뒤 이 창에서 ⌘V를 누르거나, 이미지 파일을 이 창에 끌어다 놓아도 됩니다. ⌃⇧⌘4로 찍은 이미지는 클립보드에 남습니다.")
                .fixedSize(horizontal: false, vertical: true)
            if let message = store.errorMessage {
                Text(message).foregroundStyle(.red)
            }
        }
    }

    private var shortcutsSection: some View {
        Section {
            Step(1, "단축어 앱에서 새 단축어를 만듭니다.")
            Step(2, "「스크린샷 찍기」 동작을 넣고, 찍을 영역을 직접 고르도록 설정합니다(대화형).")
            Step(3, "그 아래에 YomuKo의 「YomuKo에서 보기」를 넣습니다.")
            Step(4, "단축어 정보에서 「키보드 단축키 추가」로 누를 키를 정합니다.")
        } header: {
            Text("단축어로 열기")
        } footer: {
            Text("처음 실행할 때 macOS가 단축어 앱의 화면 기록 권한을 물을 수 있습니다. YomuKo의 권한은 아닙니다.")
                .footerStyle()
        }
    }

    private var safariSection: some View {
        Section("Safari에서 쓰기") {
            switch model.extensionState {
            case .on: Text("Safari 확장이 켜져 있습니다.")
            case .off: Text("Safari 확장이 꺼져 있습니다. Safari 설정 → 확장 프로그램에서 YomuKo를 켜세요.")
            case .unknown, .checking: Text("Safari 설정 → 확장 프로그램에서 YomuKo를 켤 수 있습니다.")
            }
            Button("Safari 확장 설정 열기…") { model.openSafariSettings() }
            Text("일본어가 있는 웹페이지에서 단어에 마우스를 올리면 뜻·읽기·한자음이 보입니다.")
        }
    }

    private var appSection: some View {
        Section {
            Toggle(
                "로그인할 때 YomuKo 열기",
                isOn: Binding(get: { model.loginEnabled }, set: { model.setLoginEnabled($0) })
            )
            if model.loginStatus == .requiresApproval {
                HStack {
                    Text("시스템 설정 → 일반 → 로그인 항목에서 YomuKo를 허용해 주세요.")
                    Spacer()
                    Button("로그인 항목 설정 열기") { LoginItem.openSystemSettings() }
                }
            }
            if let message = model.loginMessage {
                Text(message).foregroundStyle(.red)
            }
        } header: {
            Text("앱")
        } footer: {
            Text("창을 닫아도 YomuKo는 메뉴 막대에 남아 단축키를 기다립니다. 완전히 끄려면 메뉴 막대의 YomuKo에서 「YomuKo 종료」를 고르세요. 메뉴 막대에 아이콘이 안 보이면(노치 뒤에 가려질 수 있습니다) Finder나 Launchpad에서 YomuKo를 다시 열면 이 창이 나옵니다.")
                .footerStyle()
        }
    }
}

/// 「권한 허용…」을 누르면 먼저 보이는 설명. 「계속」을 눌러야 macOS가 묻는다
private struct PermissionSheet: View {
    let onContinue: () -> Void
    let onCancel: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("화면 기록 권한").font(.headline)
            Text("화면에서 고른 부분을 읽으려면 macOS의 화면 기록 권한이 필요합니다. YomuKo는 단축키를 누른 순간의 화면을 한 번 찍어 고른 부분만 이 Mac 안에서 읽고, 저장하거나 보내지 않습니다. 「계속」을 누르면 macOS가 권한을 묻습니다. 켠 뒤에는 YomuKo를 다시 열어야 합니다.")
                .fixedSize(horizontal: false, vertical: true)
            HStack {
                Spacer()
                Button("취소", action: onCancel).keyboardShortcut(.cancelAction)
                Button("계속", action: onContinue).keyboardShortcut(.defaultAction)
            }
        }
        .padding(20)
        .frame(width: 420)
    }
}

private struct Step: View {
    let number: Int
    let text: String

    init(_ number: Int, _ text: String) {
        self.number = number
        self.text = text
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("\(number)").font(.footnote.bold()).foregroundStyle(.secondary)
            Text(text)
        }
    }
}

private extension View {
    func footerStyle() -> some View {
        font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
    }
}
