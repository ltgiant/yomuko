import AppKit

/// 앱 메뉴 막대 (스토리보드 없이 코드로 만든다). 단축키 녹음기가 피할 키 조합도 여기 한곳에서 정한다
enum MainMenu {
    private struct Item {
        let title: String
        let action: Selector
        let key: String
        let modifiers: NSEvent.ModifierFlags

        init(_ title: String, _ action: Selector, _ key: String = "", _ modifiers: NSEvent.ModifierFlags = .command) {
            self.title = title
            self.action = action
            self.key = key
            self.modifiers = modifiers
        }
    }

    private static let appItems = [
        Item("YomuKo 가리기", #selector(NSApplication.hide(_:)), "h"),
        Item("기타 가리기", #selector(NSApplication.hideOtherApplications(_:)), "h", [.option, .command]),
        Item("모두 보기", #selector(NSApplication.unhideAllApplications(_:))),
    ]
    private static let quitItem = Item("YomuKo 종료", #selector(NSApplication.terminate(_:)), "q")
    private static let openItem = Item("이미지 열기…", #selector(AppDelegate.openDocument(_:)), "o")
    private static let closeItem = Item("닫기", #selector(NSWindow.performClose(_:)), "w")
    private static let editItems = [
        Item("복사하기", #selector(NSText.copy(_:)), "c"),
        Item("붙여넣기", #selector(NSText.paste(_:)), "v"),
        Item("전체 선택", #selector(NSText.selectAll(_:)), "a"),
    ]
    private static let windowItems = [
        Item("최소화", #selector(NSWindow.performMiniaturize(_:)), "m"),
        Item("확대/축소", #selector(NSWindow.performZoom(_:))),
    ]

    /// 메뉴가 쓰는 키 조합 (화면에서 읽기 항목은 전역 단축키 자체라 뺀다)
    static var shortcuts: [HotKey] {
        (appItems + [quitItem, openItem, closeItem] + editItems + windowItems).compactMap { item in
            guard !item.key.isEmpty, let code = HotKey.keyCode(forMenuKey: item.key) else { return nil }
            return HotKey(keyCode: code, modifiers: HotKey.carbonModifiers(from: item.modifiers))
        }
    }

    private static weak var captureItem: NSMenuItem?

    /// 메뉴 막대 전체를 만든다. 화면에서 읽기 항목에는 지금 단축키를 보인다
    static func make(hotKey: HotKey) -> NSMenu {
        let main = NSMenu()

        let app = submenu(in: main, title: "YomuKo")
        app.addItem(withTitle: "YomuKo에 관하여", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        let services = NSMenu(title: "서비스")
        app.addItem(withTitle: "서비스", action: nil, keyEquivalent: "").submenu = services
        NSApp.servicesMenu = services
        app.addItem(.separator())
        appItems.forEach { add($0, to: app) }
        app.addItem(.separator())
        add(quitItem, to: app)

        let file = submenu(in: main, title: "파일")
        let capture = file.addItem(withTitle: "화면에서 읽기", action: #selector(AppDelegate.captureScreen(_:)), keyEquivalent: "")
        captureItem = capture
        add(openItem, to: file)
        file.addItem(.separator())
        add(closeItem, to: file)

        let edit = submenu(in: main, title: "편집")
        editItems.forEach { add($0, to: edit) }

        let window = submenu(in: main, title: "윈도우")
        windowItems.forEach { add($0, to: window) }
        window.addItem(.separator())
        window.addItem(withTitle: "모두 앞으로 가져오기", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
        NSApp.windowsMenu = window

        let help = submenu(in: main, title: "도움말")
        help.addItem(withTitle: "YomuKo 사용법", action: #selector(AppDelegate.showUsage(_:)), keyEquivalent: "")
        NSApp.helpMenu = help

        updateCaptureItem(hotKey: hotKey)
        return main
    }

    /// 단축키를 바꾸면 파일 메뉴의 화면에서 읽기 항목에도 보인다
    static func updateCaptureItem(hotKey: HotKey?) {
        captureItem.map { show(hotKey, on: $0) }
    }

    /// 메뉴 항목에 단축키를 보인다 (없으면 지운다). 상태 메뉴도 함께 쓴다
    static func show(_ hotKey: HotKey?, on item: NSMenuItem) {
        item.keyEquivalent = hotKey?.menuKeyEquivalent ?? ""
        item.keyEquivalentModifierMask = hotKey?.menuModifiers ?? []
    }

    private static func submenu(in main: NSMenu, title: String) -> NSMenu {
        let menu = NSMenu(title: title)
        main.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = menu
        return menu
    }

    private static func add(_ item: Item, to menu: NSMenu) {
        let entry = menu.addItem(withTitle: item.title, action: item.action, keyEquivalent: item.key)
        entry.keyEquivalentModifierMask = item.modifiers
    }
}
