import Carbon.HIToolbox
import Foundation

/// 전역 단축키 등록 (Carbon RegisterEventHotKey). 권한이 필요 없고 샌드박스에서도 된다.
/// 보안 입력(암호 입력란)이 켜져 있으면 macOS가 단축키를 보내지 않는다
final class HotKeyCenter {
    static let shared = HotKeyCenter()

    /// 저장 위치 (UserDefaults, JSON)
    static let defaultsKey = "hotKey"
    private static let signature: OSType = "YMKO".utf8.reduce(0) { $0 << 8 | OSType($1) }

    /// 단축키를 눌렀을 때
    var onPress: (() -> Void)?
    private(set) var current: HotKey?
    private var hotKeyRef: EventHotKeyRef?
    private var handlerRef: EventHandlerRef?

    /// 단축키를 바꾼다 (앞의 것은 푼다). 실패하면 아무것도 등록되지 않은 채로 남는다
    func register(_ key: HotKey) throws(HotKeyProblem) {
        unregister()
        try installHandlerIfNeeded()
        var ref: EventHotKeyRef?
        let id = EventHotKeyID(signature: Self.signature, id: 1)
        let status = RegisterEventHotKey(key.keyCode, key.modifiers, id, GetApplicationEventTarget(), 0, &ref)
        guard status == noErr, let ref else { throw .registrationFailed(status) }
        hotKeyRef = ref
        current = key
    }

    func unregister() {
        if let hotKeyRef { UnregisterEventHotKey(hotKeyRef) }
        hotKeyRef = nil
        current = nil
    }

    fileprivate func fire(_ id: EventHotKeyID) {
        guard id.signature == Self.signature, hotKeyRef != nil else { return }
        onPress?()
    }

    private func installHandlerIfNeeded() throws(HotKeyProblem) {
        guard handlerRef == nil else { return }
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        let status = InstallEventHandler(GetApplicationEventTarget(), hotKeyPressed, 1, &spec, nil, &handlerRef)
        guard status == noErr else { throw .registrationFailed(status) }
    }

    // MARK: 저장

    /// 저장된 단축키 (없거나 읽지 못하면 기본값)
    static func saved(in defaults: UserDefaults = .standard) -> HotKey {
        guard let data = defaults.data(forKey: defaultsKey),
              let key = try? JSONDecoder().decode(HotKey.self, from: data)
        else { return .standard }
        return key
    }

    static func save(_ key: HotKey, in defaults: UserDefaults = .standard) {
        if key == .standard {
            defaults.removeObject(forKey: defaultsKey)
        } else if let data = try? JSONEncoder().encode(key) {
            defaults.set(data, forKey: defaultsKey)
        }
    }
}

/// Carbon이 주 스레드에서 부르는 C 함수 (아무것도 붙잡지 않는다)
nonisolated private func hotKeyPressed(_ call: EventHandlerCallRef?, _ event: EventRef?, _ userData: UnsafeMutableRawPointer?) -> OSStatus {
    var id = EventHotKeyID()
    let status = GetEventParameter(
        event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
        MemoryLayout<EventHotKeyID>.size, nil, &id
    )
    guard status == noErr else { return status }
    MainActor.assumeIsolated { HotKeyCenter.shared.fire(id) }
    return noErr
}
