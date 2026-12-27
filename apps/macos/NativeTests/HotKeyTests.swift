import AppKit
import Carbon.HIToolbox

func runHotKeyTests() {
    let command = UInt32(cmdKey)
    let shift = UInt32(shiftKey)
    let option = UInt32(optionKey)
    let control = UInt32(controlKey)
    let four = UInt32(kVK_ANSI_4)

    // 이름
    Harness.equal(HotKey.standard.display, "⌥⇧⌘4", "기본 단축키 이름")
    Harness.equal(HotKey(keyCode: four, modifiers: shift).keyLabel, "4", "⇧4의 키 이름은 $가 아니라 4")
    Harness.equal(HotKey(keyCode: four, modifiers: option).keyLabel, "4", "⌥4의 키 이름은 4")
    Harness.equal(
        HotKey(keyCode: UInt32(kVK_ANSI_J), modifiers: control | option | shift | command).display, "⌃⌥⇧⌘J", "⌃⌥⇧⌘ 순서"
    )
    Harness.equal(HotKey(keyCode: UInt32(kVK_F19), modifiers: control | command).display, "⌃⌘F19", "기능 키 이름")
    Harness.equal(HotKey(keyCode: UInt32(kVK_Space), modifiers: control | option).display, "⌃⌥Space", "Space 이름")
    Harness.equal(HotKey.standard.menuKeyEquivalent, "4", "메뉴 글자")
    Harness.equal(HotKey.standard.menuModifiers, [.option, .shift, .command], "메뉴 수정 키")
    Harness.equal(
        HotKey(keyCode: UInt32(kVK_F19), modifiers: command).menuKeyEquivalent,
        String(Character(UnicodeScalar(UInt32(NSF19FunctionKey))!)), "기능 키 메뉴 글자"
    )
    Harness.equal(HotKey.keyCode(forMenuKey: "h"), UInt32(kVK_ANSI_H), "메뉴 글자로 키 자리 찾기")
    Harness.equal(HotKey(keyCode: four, modifiers: command | UInt32(alphaLock)).modifiers, command, "수정 키가 아닌 비트는 버린다")

    // 검사 규칙
    let reserved = HotKey.staticReserved
    let menu = [HotKey(keyCode: UInt32(kVK_ANSI_H), modifiers: option | command)]
    func problem(_ code: Int, _ modifiers: UInt32) -> HotKeyProblem? {
        HotKey.validate(HotKey(keyCode: UInt32(code), modifiers: modifiers), reserved: reserved, menuShortcuts: menu)
    }
    Harness.equal(problem(kVK_ANSI_4, option | shift), .needsCommandOrControl, "⌥⇧4: ⌘나 ⌃가 필요")
    Harness.equal(problem(kVK_ANSI_J, command), .needsSecondModifier, "⌘J: 수정 키 둘 이상")
    Harness.equal(problem(kVK_ANSI_J, control), .needsSecondModifier, "⌃J: 수정 키 둘 이상")
    Harness.equal(problem(kVK_ANSI_4, shift | command), .reservedBySystem, "⇧⌘4: macOS 스크린샷")
    Harness.equal(problem(kVK_ANSI_4, control | shift | command), .reservedBySystem, "⌃⇧⌘4: macOS 스크린샷")
    Harness.equal(problem(kVK_ANSI_5, shift | command), .reservedBySystem, "⇧⌘5: macOS 스크린샷")
    Harness.equal(problem(kVK_Space, option | command), .reservedBySystem, "⌥⌘Space: Finder 검색")
    Harness.equal(problem(kVK_ANSI_Q, control | command), .reservedBySystem, "⌃⌘Q: 화면 잠금")
    Harness.equal(problem(kVK_ANSI_H, option | command), .usedByYomuKoMenu, "⌥⌘H: YomuKo 메뉴")
    Harness.equal(problem(kVK_ANSI_4, option | shift | command), nil, "⌥⇧⌘4는 쓸 수 있다")
    Harness.equal(problem(kVK_ANSI_J, control | shift | command), nil, "⌃⇧⌘J는 쓸 수 있다")
    Harness.check(HotKeyProblem.registrationFailed(OSStatus(eventHotKeyExistsErr)).message.contains("다른 앱"), "등록 실패 문구")
    Harness.equal(HotKeyProblem.needsCommandOrControl.message, "⌘(Command)나 ⌃(Control) 키를 함께 눌러 주세요", "⌘·⌃ 문구")
    Harness.equal(HotKeyProblem.needsSecondModifier.message, "보조 키를 두 개 이상 함께 눌러 주세요", "보조 키 문구 (macOS 용어)")

    // 글로 쓴 이름 (⌥·⌃ 기호를 모르는 사람용)
    Harness.equal(HotKey.standard.spelledOut, "Option+Shift+Command+4", "기본 단축키를 글로")
    Harness.equal(
        HotKey(keyCode: UInt32(kVK_ANSI_J), modifiers: control | shift | command).spelledOut, "Control+Shift+Command+J", "⌃⇧⌘J를 글로"
    )
    Harness.equal(HotKey(keyCode: UInt32(kVK_Return), modifiers: control | option).spelledOut, "Control+Option+Return", "↩는 Return")

    // 저장 형식
    let encoded = try? JSONEncoder().encode(HotKey.standard)
    Harness.equal(encoded.flatMap { try? JSONDecoder().decode(HotKey.self, from: $0) }, HotKey.standard, "Codable 왕복")

    // Carbon ↔ NSEvent 수정 키
    Harness.equal(HotKey.carbonModifiers(from: [.command, .shift]), command | shift, "NSEvent → Carbon")
    Harness.equal(HotKey.carbonModifiers(from: [.command, .capsLock, .function]), command, "Caps Lock·fn은 뺀다")
    var roundTrips = true
    for bits in 0..<16 {
        var carbon: UInt32 = 0
        if bits & 1 != 0 { carbon |= control }
        if bits & 2 != 0 { carbon |= option }
        if bits & 4 != 0 { carbon |= shift }
        if bits & 8 != 0 { carbon |= command }
        if HotKey.carbonModifiers(from: HotKey.eventModifiers(fromCarbon: carbon)) != carbon { roundTrips = false }
    }
    Harness.check(roundTrips, "수정 키 16가지 왕복")
}
