import AppKit
import CoreServices
import ServiceManagement

/// 로그인할 때 YomuKo 열기 (SMAppService.mainApp). 기본은 꺼짐이고 사용자가 켤 때만 등록한다
enum LoginItem {
    static var status: SMAppService.Status { SMAppService.mainApp.status }

    static var isEnabled: Bool { status == .enabled }

    static func setEnabled(_ enabled: Bool) throws {
        if enabled {
            try SMAppService.mainApp.register()
        } else {
            try SMAppService.mainApp.unregister()
        }
    }

    /// 시스템 설정 → 일반 → 로그인 항목
    static func openSystemSettings() {
        SMAppService.openSystemSettingsLoginItems()
    }

    /// 로그인 항목으로 열렸는지 (applicationDidFinishLaunching 안에서만 알 수 있다)
    static func launchedAtLogin() -> Bool {
        guard let event = NSAppleEventManager.shared().currentAppleEvent,
              event.eventID == AEEventID(kAEOpenApplication)
        else { return false }
        return event.paramDescriptor(forKeyword: AEKeyword(keyAEPropData))?.enumCodeValue == OSType(keyAELaunchedAsLogInItem)
    }

    /// 자기 점검·홈 창에 보이는 상태 이름
    static var statusName: String {
        switch status {
        case .enabled: "enabled"
        case .requiresApproval: "requiresApproval"
        case .notRegistered: "notRegistered"
        case .notFound: "notFound"
        @unknown default: "unknown"
        }
    }
}
