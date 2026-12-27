import AppKit
import SwiftUI

/// 홈 창 (YomuKo 창 열기·Dock 아이콘·도움말 메뉴). ⌘V는 응답 사슬을 따라 AppDelegate.paste(_:)가 받는다
final class HomeWindowController: NSWindowController, NSWindowDelegate {
    private let model: HomeModel

    init(model: HomeModel) {
        self.model = model
        let window = NSWindow(
            contentRect: CGRect(x: 0, y: 0, width: 560, height: 660),
            styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false
        )
        window.title = "YomuKo"
        window.isRestorable = false
        window.tabbingMode = .disallowed
        window.isReleasedWhenClosed = false
        window.contentMinSize = CGSize(width: 480, height: 420)
        let hosting = HomeHostingView(rootView: HomeView(model: model, access: model.access, store: model.store))
        hosting.sizingOptions = [.minSize]
        window.contentView = hosting
        window.center()
        super.init(window: window)
        window.delegate = self
        model.window = window
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    var isVisible: Bool { window?.isVisible == true }

    /// 앞으로 가져온다 (Dock 아이콘을 보이고 앱을 활성화한다)
    func present() {
        guard let window else { return }
        model.refresh()
        AppPresence.update(showing: window)
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
    }

    func windowDidBecomeKey(_ notification: Notification) {
        model.refresh()
    }

    // ⌘Tab·⌘H·다른 창을 누르면 단축키 녹음을 그만두고 앞의 단축키를 되살린다
    // (녹음 중에는 전역 단축키가 풀려 있고 키 입력을 가로챈다)
    func windowDidResignKey(_ notification: Notification) {
        model.cancelRecording()
    }

    func windowWillClose(_ notification: Notification) {
        model.cancelRecording()
        model.emphasis = .none
        model.relaunchMessage = nil
        AppPresence.updateAfterClose()
    }
}

/// 이미지를 끌어다 놓을 수 있는 홈 창 내용 (붙여넣기와 같은 판 읽기 규칙)
final class HomeHostingView: NSHostingView<HomeView> {
    required init(rootView: HomeView) {
        super.init(rootView: rootView)
        registerForDraggedTypes(ImageInput.draggedTypes)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        ImageInput.mightContainImage(sender.draggingPasteboard) ? .copy : []
    }

    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        ImageInput.mightContainImage(sender.draggingPasteboard) ? .copy : []
    }

    override func prepareForDragOperation(_ sender: NSDraggingInfo) -> Bool { true }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        ImageInput.openDropped(sender.draggingPasteboard)
    }
}
