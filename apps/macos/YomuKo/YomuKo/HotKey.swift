import AppKit
import Carbon.HIToolbox

/// 전역 단축키 하나: 키 자리(kVK, 자판 배열과 무관)와 Carbon 수정 키.
/// 앱에만 있는 타입을 쓰지 않는다 (apps/macos/test-native.sh가 따로 컴파일한다)
nonisolated struct HotKey: Codable, Hashable, Sendable {
    let keyCode: UInt32
    /// Carbon 수정 키 (cmdKey·shiftKey·optionKey·controlKey)
    let modifiers: UInt32

    init(keyCode: UInt32, modifiers: UInt32) {
        self.keyCode = keyCode
        self.modifiers = modifiers & Self.modifierMask
    }

    /// 기본 단축키 ⌥⇧⌘4: macOS의 ⇧⌘4에 ⌥만 더했다
    static let standard = HotKey(keyCode: UInt32(kVK_ANSI_4), modifiers: UInt32(optionKey | shiftKey | cmdKey))

    static let modifierMask = UInt32(controlKey | optionKey | shiftKey | cmdKey)

    /// 눌린 키로 만든다. 표에 없는 키(esc·tab·숫자 패드 등)는 nil
    init?(event: NSEvent) {
        let code = UInt32(event.keyCode)
        guard Self.keys[code] != nil else { return nil }
        self.init(keyCode: code, modifiers: Self.carbonModifiers(from: event.modifierFlags))
    }

    /// 메뉴처럼 ⌃⌥⇧⌘ 순서로 쓴 이름 (예: ⌥⇧⌘4)
    var display: String { Self.symbols(for: modifiers) + keyLabel }

    /// 기호를 모르는 사람을 위해 글로 쓴 이름 (예: Option+Shift+Command+4)
    var spelledOut: String {
        let names: [(Int, String)] = [(controlKey, "Control"), (optionKey, "Option"), (shiftKey, "Shift"), (cmdKey, "Command")]
        let parts = names.filter { modifiers & UInt32($0.0) != 0 }.map { $0.1 }
        return (parts + [keyLabel == "↩" ? "Return" : keyLabel]).joined(separator: "+")
    }

    /// 키 이름. 표에서 찾는다 (⇧를 반영하는 charactersIgnoringModifiers를 쓰면 ⇧4가 「$」가 된다)
    var keyLabel: String { Self.keys[keyCode]?.label ?? "?" }

    /// NSMenuItem.keyEquivalent에 넣을 글자
    var menuKeyEquivalent: String { Self.keys[keyCode]?.menu ?? "" }

    var menuModifiers: NSEvent.ModifierFlags { Self.eventModifiers(fromCarbon: modifiers) }

    // MARK: 수정 키 변환

    static func carbonModifiers(from flags: NSEvent.ModifierFlags) -> UInt32 {
        var result: UInt32 = 0
        if flags.contains(.control) { result |= UInt32(controlKey) }
        if flags.contains(.option) { result |= UInt32(optionKey) }
        if flags.contains(.shift) { result |= UInt32(shiftKey) }
        if flags.contains(.command) { result |= UInt32(cmdKey) }
        return result
    }

    static func eventModifiers(fromCarbon modifiers: UInt32) -> NSEvent.ModifierFlags {
        var flags: NSEvent.ModifierFlags = []
        if modifiers & UInt32(controlKey) != 0 { flags.insert(.control) }
        if modifiers & UInt32(optionKey) != 0 { flags.insert(.option) }
        if modifiers & UInt32(shiftKey) != 0 { flags.insert(.shift) }
        if modifiers & UInt32(cmdKey) != 0 { flags.insert(.command) }
        return flags
    }

    private static func symbols(for modifiers: UInt32) -> String {
        var text = ""
        if modifiers & UInt32(controlKey) != 0 { text += "⌃" }
        if modifiers & UInt32(optionKey) != 0 { text += "⌥" }
        if modifiers & UInt32(shiftKey) != 0 { text += "⇧" }
        if modifiers & UInt32(cmdKey) != 0 { text += "⌘" }
        return text
    }

    // MARK: 키 표

    /// 메뉴 글자로 키 자리를 찾는다 (MainMenu의 단축키 목록용)
    static func keyCode(forMenuKey key: String) -> UInt32? {
        keys.first { $0.value.menu == key.lowercased() }?.key
    }

    private static let keys: [UInt32: (label: String, menu: String)] = {
        var table: [Int: (label: String, menu: String)] = [:]
        let letters: [(Int, String)] = [
            (kVK_ANSI_A, "A"), (kVK_ANSI_B, "B"), (kVK_ANSI_C, "C"), (kVK_ANSI_D, "D"), (kVK_ANSI_E, "E"),
            (kVK_ANSI_F, "F"), (kVK_ANSI_G, "G"), (kVK_ANSI_H, "H"), (kVK_ANSI_I, "I"), (kVK_ANSI_J, "J"),
            (kVK_ANSI_K, "K"), (kVK_ANSI_L, "L"), (kVK_ANSI_M, "M"), (kVK_ANSI_N, "N"), (kVK_ANSI_O, "O"),
            (kVK_ANSI_P, "P"), (kVK_ANSI_Q, "Q"), (kVK_ANSI_R, "R"), (kVK_ANSI_S, "S"), (kVK_ANSI_T, "T"),
            (kVK_ANSI_U, "U"), (kVK_ANSI_V, "V"), (kVK_ANSI_W, "W"), (kVK_ANSI_X, "X"), (kVK_ANSI_Y, "Y"),
            (kVK_ANSI_Z, "Z"),
        ]
        for (code, letter) in letters { table[code] = (letter, letter.lowercased()) }
        let plain: [(Int, String)] = [
            (kVK_ANSI_0, "0"), (kVK_ANSI_1, "1"), (kVK_ANSI_2, "2"), (kVK_ANSI_3, "3"), (kVK_ANSI_4, "4"),
            (kVK_ANSI_5, "5"), (kVK_ANSI_6, "6"), (kVK_ANSI_7, "7"), (kVK_ANSI_8, "8"), (kVK_ANSI_9, "9"),
            (kVK_ANSI_Minus, "-"), (kVK_ANSI_Equal, "="), (kVK_ANSI_LeftBracket, "["),
            (kVK_ANSI_RightBracket, "]"), (kVK_ANSI_Backslash, "\\"), (kVK_ANSI_Semicolon, ";"),
            (kVK_ANSI_Quote, "'"), (kVK_ANSI_Comma, ","), (kVK_ANSI_Period, "."), (kVK_ANSI_Slash, "/"),
            (kVK_ANSI_Grave, "`"),
        ]
        for (code, key) in plain { table[code] = (key, key) }
        let functionKeys = [
            kVK_F1, kVK_F2, kVK_F3, kVK_F4, kVK_F5, kVK_F6, kVK_F7, kVK_F8, kVK_F9, kVK_F10,
            kVK_F11, kVK_F12, kVK_F13, kVK_F14, kVK_F15, kVK_F16, kVK_F17, kVK_F18, kVK_F19, kVK_F20,
        ]
        for (index, code) in functionKeys.enumerated() {
            table[code] = ("F\(index + 1)", unicode(NSF1FunctionKey + index))
        }
        table[kVK_Space] = ("Space", " ")
        table[kVK_Return] = ("↩", "\r")
        table[kVK_LeftArrow] = ("←", unicode(NSLeftArrowFunctionKey))
        table[kVK_RightArrow] = ("→", unicode(NSRightArrowFunctionKey))
        table[kVK_UpArrow] = ("↑", unicode(NSUpArrowFunctionKey))
        table[kVK_DownArrow] = ("↓", unicode(NSDownArrowFunctionKey))
        return Dictionary(uniqueKeysWithValues: table.map { (UInt32($0.key), $0.value) })
    }()

    private static func unicode(_ value: Int) -> String {
        UnicodeScalar(UInt32(value)).map { String(Character($0)) } ?? ""
    }

    // MARK: 검사

    /// 고른 단축키를 쓸 수 있는지. 다른 앱의 Carbon 단축키는 알 수 없다 (둘 다 등록에 성공한다)
    static func validate(_ key: HotKey, reserved: [HotKey], menuShortcuts: [HotKey]) -> HotKeyProblem? {
        guard key.modifiers & UInt32(cmdKey | controlKey) != 0 else { return .needsCommandOrControl }
        // 수정 키 하나뿐인 전역 단축키(⌘J 등)는 모든 앱에서 그 키를 빼앗는다
        guard key.modifiers.nonzeroBitCount >= 2 else { return .needsSecondModifier }
        if reserved.contains(key) { return .reservedBySystem }
        if menuShortcuts.contains(key) { return .usedByYomuKoMenu }
        return nil
    }

    /// macOS가 쓰는 조합: 아래 고정 목록 + 켜져 있는 시스템 단축키(CopySymbolicHotKeys, 읽을 수 있을 때만)
    static func systemReserved() -> [HotKey] {
        staticReserved + symbolicHotKeys()
    }

    /// 스크린샷(⇧⌘3~6, ⌃⇧⌘3~6), Spotlight·입력 소스(Space 조합), 화면 잠금(⌃⌘Q)
    static let staticReserved: [HotKey] = {
        let shiftCommand = UInt32(shiftKey | cmdKey)
        let screenshotKeys = [kVK_ANSI_3, kVK_ANSI_4, kVK_ANSI_5, kVK_ANSI_6].map { UInt32($0) }
        var list = screenshotKeys.flatMap { code in
            [
                HotKey(keyCode: code, modifiers: shiftCommand),
                HotKey(keyCode: code, modifiers: shiftCommand | UInt32(controlKey)),
            ]
        }
        let space = UInt32(kVK_Space)
        list += [
            HotKey(keyCode: space, modifiers: UInt32(cmdKey)),
            HotKey(keyCode: space, modifiers: UInt32(controlKey)),
            HotKey(keyCode: space, modifiers: UInt32(optionKey | cmdKey)),
            HotKey(keyCode: space, modifiers: UInt32(controlKey | cmdKey)),
            HotKey(keyCode: UInt32(kVK_ANSI_Q), modifiers: UInt32(controlKey | cmdKey)),
        ]
        return list
    }()

    /// 켜져 있는 시스템 단축키 (수정 키가 정확히 같은 것만 겹친다고 본다). 읽지 못하면 빈 목록
    static func symbolicHotKeys() -> [HotKey] {
        var unmanaged: Unmanaged<CFArray>?
        guard CopySymbolicHotKeys(&unmanaged) == noErr,
              let entries = unmanaged?.takeRetainedValue() as? [[String: Any]]
        else { return [] }
        return entries.compactMap { entry in
            guard (entry["kHISymbolicHotKeyEnabled"] as? Bool) == true,
                  let code = (entry["kHISymbolicHotKeyCode"] as? NSNumber)?.uint32Value, code < 0xFFFF,
                  let modifiers = (entry["kHISymbolicHotKeyModifiers"] as? NSNumber)?.uint32Value
            else { return nil }
            return HotKey(keyCode: code, modifiers: modifiers)
        }
    }
}

/// 단축키를 쓸 수 없는 까닭 (홈 창에 그대로 보인다)
nonisolated enum HotKeyProblem: Error, Equatable, Sendable {
    case needsCommandOrControl
    case needsSecondModifier
    case reservedBySystem
    case usedByYomuKoMenu
    case registrationFailed(OSStatus)

    var message: String {
        switch self {
        case .needsCommandOrControl:
            "⌘(Command)나 ⌃(Control) 키를 함께 눌러 주세요"
        case .needsSecondModifier:
            "보조 키를 두 개 이상 함께 눌러 주세요"
        case .reservedBySystem:
            "macOS가 쓰는 단축키라 쓸 수 없습니다"
        case .usedByYomuKoMenu:
            "YomuKo 메뉴 단축키와 겹칩니다"
        case .registrationFailed(let status) where status == OSStatus(eventHotKeyExistsErr):
            "이 단축키를 등록하지 못했습니다. 다른 앱이 쓰고 있을 수 있습니다."
        case .registrationFailed(let status):
            "이 단축키를 등록하지 못했습니다 (오류 \(status))"
        }
    }
}
