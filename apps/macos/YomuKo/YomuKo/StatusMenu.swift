import AppKit

/// 메뉴 막대 아이콘과 메뉴. 앱이 떠 있는 동안 늘 보인다 (창을 닫아도 단축키를 기다린다)
final class StatusMenu: NSObject, NSMenuDelegate {
    private let item: NSStatusItem
    private let captureItem: NSMenuItem
    private let loginItem: NSMenuItem

    init(target: AppDelegate, hotKey: HotKey?) {
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        captureItem = NSMenuItem(title: "화면에서 읽기", action: #selector(AppDelegate.captureFromStatusMenu(_:)), keyEquivalent: "")
        loginItem = NSMenuItem(title: "로그인할 때 열기", action: #selector(AppDelegate.toggleLoginItem(_:)), keyEquivalent: "")
        super.init()

        if let button = item.button {
            let image = NSImage(systemSymbolName: "text.viewfinder", accessibilityDescription: "YomuKo")
            image?.isTemplate = true
            button.image = image
            button.setAccessibilityLabel("YomuKo")
        }

        let menu = NSMenu()
        menu.delegate = self
        let entries: [NSMenuItem] = [
            captureItem,
            NSMenuItem(title: "이미지 열기…", action: #selector(AppDelegate.openDocument(_:)), keyEquivalent: ""),
            .separator(),
            NSMenuItem(title: "YomuKo 창 열기", action: #selector(AppDelegate.showHomeWindow(_:)), keyEquivalent: ""),
            loginItem,
            .separator(),
            NSMenuItem(title: "YomuKo 종료", action: #selector(NSApplication.terminate(_:)), keyEquivalent: ""),
        ]
        for entry in entries {
            if entry.action != #selector(NSApplication.terminate(_:)) { entry.target = target }
            menu.addItem(entry)
        }
        item.menu = menu
        updateCaptureItem(hotKey: hotKey)
    }

    /// 단축키를 바꾸면 메뉴와 아이콘 설명에도 보인다
    func updateCaptureItem(hotKey: HotKey?) {
        MainMenu.show(hotKey, on: captureItem)
        item.button?.toolTip = "YomuKo · 화면에서 읽기" + (hotKey.map { " (\($0.display))" } ?? "")
    }

    func menuWillOpen(_ menu: NSMenu) {
        loginItem.state = LoginItem.isEnabled ? .on : .off
    }
}
