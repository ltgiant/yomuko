import AppKit
import Combine
import WebKit

/// 스냅샷 창 (앱 전체에 하나). 새 스냅샷마다 웹 페이지(SnapshotPage)를 새로 만들고, 닫으면 페이지와 이미지를 버린다
final class SnapshotWindowController: NSObject, NSWindowDelegate {
    /// esc: 팝업이 열려 있으면 팝업만 닫는다 (웹 팝업의 Escape 처리는 apps/extension/src/popup/controller.ts).
    /// yomuko-popup 호스트와 hidden 속성은 apps/extension/src/popup/popup.ts가 만든다
    private static let escapeScript = """
        const host = document.querySelector('yomuko-popup');
        if (!host || host.hidden) return false;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return true;
        """

    private let store: SnapshotStore
    private var subscription: AnyCancellable?
    private(set) var window: SnapshotWindow?
    private(set) var page: SnapshotPage?
    private var closing = false
    /// 새 페이지를 만든 직후 (DEBUG 자기 점검이 onDelivered를 붙인다)
    var onPageCreated: ((SnapshotPage) -> Void)?

    init(store: SnapshotStore) {
        self.store = store
        super.init()
        subscription = store.$current
            .removeDuplicates { $0?.id == $1?.id }
            .sink { [weak self] snapshot in
                self?.update(snapshot)
            }
    }

    private func update(_ snapshot: Snapshot?) {
        if let snapshot {
            show(snapshot)
        } else if let window, window.isVisible, !closing {
            window.close()
        }
    }

    private func show(_ snapshot: Snapshot) {
        tearDownPage()
        let window = self.window ?? makeWindow()
        self.window = window
        let page = SnapshotPage(snapshot: snapshot, makeWebView: { SnapshotWebView(frame: .zero, configuration: $0) })
        page.webView.underPageBackgroundColor = .black
        let content = SnapshotContentView(webView: page.webView)
        window.contentView = content
        self.page = page
        onPageCreated?(page)
        page.start()
        window.setFrame(window.frameRect(forContentRect: contentRect(for: snapshot)), display: true)
        AppPresence.update(showing: window)
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
        // 웹 화면은 키 창에서만 마우스 이동을 받는다. macOS가 활성화를 거절해 키 창이 되지 못했으면
        // 창을 한 번 누르라고 알린다 (키 창이 되면 windowDidBecomeKey가 지운다)
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.keyCheckDelay) { [weak self, weak content] in
            guard let self, let content, let window = self.window, window.contentView === content else { return }
            content.showsClickHint = window.isVisible && !window.isKeyWindow
        }
    }

    /// 창을 띄운 뒤 키 창이 됐는지 볼 때까지 (활성화는 다음 차례에 끝난다)
    static let keyCheckDelay: TimeInterval = 0.2

    /// 「창을 한 번 누르면…」 안내가 보이는지 (DEBUG 자기 점검이 읽는다)
    var showsClickHint: Bool { (window?.contentView as? SnapshotContentView)?.showsClickHint == true }

    private func makeWindow() -> SnapshotWindow {
        let window = SnapshotWindow(
            contentRect: CGRect(origin: .zero, size: SelectionGeometry.minimumContentSize),
            styleMask: Self.style, backing: .buffered, defer: false
        )
        // 홈 창(「YomuKo」)과 윈도우 메뉴·Mission Control에서 구별한다 (snapshot.html의 제목과 같다)
        window.title = "YomuKo 스냅샷"
        window.contentMinSize = SelectionGeometry.minimumContentSize
        window.backgroundColor = .black
        window.isRestorable = false
        window.tabbingMode = .disallowed
        window.isReleasedWhenClosed = false
        window.collectionBehavior = [.fullScreenAuxiliary, .moveToActiveSpace]
        window.delegate = self
        window.onEscape = { [weak self] in self?.handleEscape() }
        return window
    }

    private static let style: NSWindow.StyleMask = [.titled, .closable, .miniaturizable, .resizable]

    /// 찍은 영역이면 그 자리에, 이미지면 마우스가 있는 화면 가운데에
    private func contentRect(for snapshot: Snapshot) -> CGRect {
        if let anchor = snapshot.anchor {
            let probe = SelectionGeometry.screenProbe(for: anchor)
            let screen = NSScreen.screens.first { NSMouseInRect(probe, $0.frame, false) } ?? NSScreen.main
            let titlebar = NSWindow.frameRect(forContentRect: CGRect(x: 0, y: 0, width: 100, height: 100), styleMask: Self.style)
                .height - 100
            return SelectionGeometry.captureContentRect(
                selection: anchor, visibleFrame: screen?.visibleFrame ?? anchor, titlebarHeight: titlebar
            )
        }
        let mouse = NSEvent.mouseLocation
        let screen = NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main
        return SelectionGeometry.importContentRect(
            pixelSize: CGSize(width: snapshot.image.width, height: snapshot.image.height),
            pointsPerPixel: snapshot.pointsPerPixel,
            backingScale: screen?.backingScaleFactor ?? 2,
            visibleFrame: screen?.visibleFrame ?? CGRect(x: 0, y: 0, width: 1280, height: 800)
        )
    }

    /// 첫 esc는 팝업을 닫고, 팝업이 없으면 창을 닫는다
    private func handleEscape() {
        guard let page else {
            window?.performClose(nil)
            return
        }
        page.webView.callAsyncJavaScript(Self.escapeScript, arguments: [:], in: nil, in: .page) { [weak self] result in
            if (try? result.get()) as? Bool == true { return }
            self?.window?.performClose(nil)
        }
    }

    func windowDidBecomeKey(_ notification: Notification) {
        (window?.contentView as? SnapshotContentView)?.showsClickHint = false
    }

    // ⌘W·닫기 단추·esc: 페이지(웹 프로세스 안의 이미지 사본 포함)와 스냅샷을 버린다
    func windowWillClose(_ notification: Notification) {
        tearDownPage()
        closing = true
        store.close()
        closing = false
        AppPresence.updateAfterClose()
    }

    private func tearDownPage() {
        guard let page else { return }
        page.tearDown()
        // 응답 사슬이 웹 뷰를 붙잡지 않게 한다 (웹 뷰가 놓여야 웹 프로세스 안의 이미지 사본도 사라진다)
        window?.makeFirstResponder(nil)
        let blank = NSView()
        blank.wantsLayer = true
        blank.layer?.backgroundColor = NSColor.black.cgColor
        window?.contentView = blank
        self.page = nil
    }
}

/// esc를 웹 화면보다 먼저 받는 창 (웹 팝업의 Escape는 이벤트를 막지 않아 그대로 두면 창까지 함께 닫힌다)
final class SnapshotWindow: NSWindow {
    var onEscape: (() -> Void)?

    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown, event.keyCode == 53,
           event.modifierFlags.intersection([.command, .option, .control, .shift]).isEmpty {
            // 길게 눌러 반복된 esc는 버린다 (한 번 누른 esc가 팝업과 창을 함께 닫지 않게)
            if !event.isARepeat { onEscape?() }
            return
        }
        super.sendEvent(event)
    }
}

/// 스냅샷 창의 웹 뷰 (macOS): ⌘V와 끌어다 놓기로 다른 이미지를 연다
final class SnapshotWebView: WKWebView {
    override init(frame: CGRect, configuration: WKWebViewConfiguration) {
        super.init(frame: frame, configuration: configuration)
        registerForDraggedTypes(ImageInput.draggedTypes)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    // 편집할 곳이 없는 페이지라 WKWebView는 붙여넣기를 끈다. 여기서 받아 이미지로 연다
    @objc func paste(_ sender: Any?) {
        ImageInput.pasteFromGeneralPasteboard()
    }

    // 메뉴 확인 단계에서는 클립보드를 건드리지 않는다
    override func validateUserInterfaceItem(_ item: NSValidatedUserInterfaceItem) -> Bool {
        item.action == #selector(paste(_:)) ? true : super.validateUserInterfaceItem(item)
    }

    // 끌어다 놓은 파일로 페이지를 옮기지 않고 (주소 정책이 막는다) 스냅샷으로 연다
    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        ImageInput.mightContainImage(sender.draggingPasteboard) ? .copy : []
    }

    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        ImageInput.mightContainImage(sender.draggingPasteboard) ? .copy : []
    }

    override func draggingExited(_ sender: NSDraggingInfo?) {}

    override func prepareForDragOperation(_ sender: NSDraggingInfo) -> Bool { true }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        ImageInput.openDropped(sender.draggingPasteboard)
    }

    override func concludeDragOperation(_ sender: NSDraggingInfo?) {}
}

/// 스냅샷 창 내용: 웹 화면 + 키 창이 아닐 때 보이는 「창을 한 번 누르면…」 안내
final class SnapshotContentView: NSView {
    static let clickHintText = "창을 한 번 누르면 단어 뜻이 보입니다"

    let webView: WKWebView
    private let hint = ClickHintView(text: SnapshotContentView.clickHintText)

    init(webView: WKWebView) {
        self.webView = webView
        super.init(frame: .zero)
        wantsLayer = true
        layer?.backgroundColor = NSColor.black.cgColor
        webView.frame = bounds
        webView.autoresizingMask = [.width, .height]
        addSubview(webView)
        hint.translatesAutoresizingMaskIntoConstraints = false
        hint.isHidden = true
        addSubview(hint)
        NSLayoutConstraint.activate([
            hint.centerXAnchor.constraint(equalTo: centerXAnchor),
            hint.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -16),
            hint.leadingAnchor.constraint(greaterThanOrEqualTo: leadingAnchor, constant: 16),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    var showsClickHint: Bool {
        get { !hint.isHidden }
        set { hint.isHidden = !newValue }
    }
}

/// 둥근 안내 글 (클릭은 아래 웹 화면으로 그대로 간다). 밝은·어두운 모드와 상관없이 어두운 바탕에 흰 글
/// (영역 고르기 안내와 같은 모양)
private final class ClickHintView: NSView {
    init(text: String) {
        super.init(frame: .zero)
        wantsLayer = true
        layer?.backgroundColor = NSColor.black.withAlphaComponent(0.75).cgColor
        layer?.cornerRadius = 8
        let label = NSTextField(labelWithString: text)
        label.font = .systemFont(ofSize: 13, weight: .medium)
        label.textColor = .white
        label.alignment = .center
        label.translatesAutoresizingMaskIntoConstraints = false
        addSubview(label)
        NSLayoutConstraint.activate([
            label.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            label.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            label.topAnchor.constraint(equalTo: topAnchor, constant: 6),
            label.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -6),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }
}
