import AppKit

/// Dock 아이콘은 창(제목 막대가 있는 창)이 떠 있을 때만 보인다. 창이 없으면 메뉴 막대에만 남는다
enum AppPresence {
    /// 창을 띄우기 직전에 부른다 (띄울 창은 아직 보이지 않으므로 넘겨준다). 그다음 NSApp.activate()
    static func update(showing window: NSWindow? = nil) {
        // 창을 모두 닫으며 가렸다면 (updateAfterClose) 활성화가 거절돼도 창이 보이게 먼저 꺼낸다
        if window != nil, NSApp.isHidden { NSApp.unhideWithoutActivation() }
        let visible = window != nil || NSApp.windows.contains { candidate in
            // Dock으로 내린 창도 센다 (Dock 아이콘이 사라지면 다시 꺼낼 수 없다)
            (candidate.isVisible || candidate.isMiniaturized)
                && candidate.styleMask.contains(.titled) && !(candidate is NSPanel)
        }
        let policy: NSApplication.ActivationPolicy = visible ? .regular : .accessory
        if NSApp.activationPolicy() != policy { NSApp.setActivationPolicy(policy) }
    }

    /// 창을 닫을 때: 닫히는 창이 아직 보이므로 다음 차례에 다시 본다.
    /// 마지막 창을 닫았는데 YomuKo가 앞에 남아 있으면 가린다: 앞에 쓰던 앱(Safari·PDF 보기)이 다시 활성화되어
    /// 클릭하지 않아도 바로 스크롤하고 입력할 수 있다 (⇧⌘4처럼 찍고, 읽고, esc로 돌아간다)
    static func updateAfterClose() {
        DispatchQueue.main.async {
            update()
            let anyWindow = NSApp.windows.contains { candidate in
                (candidate.isVisible || candidate.isMiniaturized) && candidate.styleMask.contains(.titled)
            }
            if NSApp.isActive, !anyWindow { NSApp.hide(nil) }
        }
    }
}
