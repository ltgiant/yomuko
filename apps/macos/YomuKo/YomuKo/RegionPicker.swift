import AppKit
import Carbon.HIToolbox
import QuartzCore

/// 고른 영역: 화면 위 자리와 그 부분만 잘라 낸 이미지
struct RegionSelection {
    /// 화면 좌표 (포인트)
    let rectOnScreen: CGRect
    let image: CGImage
    /// 찍은 이미지의 픽셀 상자 (왼쪽 위 기준)
    let pixelRect: CGRect
    /// 픽셀 하나의 포인트 크기 (Retina 0.5, 1배 화면 1)
    let pointsPerPixel: Double
}

/// ⇧⌘4처럼 멈춘 화면 위에서 영역을 끌어 고른다. 화면마다 패널 하나를 띄우고,
/// 끌기는 시작한 화면 안에서만 움직인다. Return·Space는 마우스가 있는 화면 전체를 고른다.
/// esc·오른쪽 클릭·작은 클릭·단축키 다시 누르기·화면 구성 변경은 취소. 다른 앱으로 넘어가거나(⌘Tab·알림 누르기)
/// Space를 옮기면 esc가 더는 패널에 오지 않으므로 그때도 취소한다 (멈춘 화면이 남지 않게)
final class RegionPicker {
    /// 처음 보이는 안내 (VoiceOver도 같은 글을 읽는다)
    static let instructions = "읽을 곳을 끌어서 고르세요. 화면 전체는 Return, 취소는 esc"

    private(set) var panels: [SelectionPanel] = []
    private var continuation: CheckedContinuation<RegionSelection?, Never>?
    private var observers: [(NotificationCenter, NSObjectProtocol)] = []

    var isActive: Bool { continuation != nil }

    /// 고를 때까지 기다린다. 취소하면 nil. 끝나면 패널과 멈춘 화면을 바로 놓는다
    func pick(from screens: [FrozenScreen]) async -> RegionSelection? {
        guard continuation == nil, !screens.isEmpty else { return nil }
        return await withCheckedContinuation { continuation in
            self.continuation = continuation
            present(screens)
        }
    }

    func cancel() {
        finish(nil)
    }

    private func present(_ screens: [FrozenScreen]) {
        panels = screens.map { screen in
            let panel = SelectionPanel(screen: screen)
            panel.selectionView.onFinish = { [weak self, weak panel] rect in
                guard let self, let panel else { return }
                self.finish(rect.flatMap { self.selection(rect: $0, in: panel) })
            }
            panel.selectionView.onSelectScreen = { [weak self] in self?.selectScreenUnderMouse() }
            return panel
        }
        observeInterruptions()
        // 마우스가 있는 화면의 패널이 키 입력(esc)을 받는다. 앱은 활성화하지 않는다
        let mouse = NSEvent.mouseLocation
        let keyPanel = panels.first { NSMouseInRect(mouse, $0.frame, false) } ?? panels[0]
        for panel in panels where panel !== keyPanel { panel.orderFrontRegardless() }
        keyPanel.makeKeyAndOrderFront(nil)
        keyPanel.makeFirstResponder(keyPanel.selectionView)
        // 처음 쓰는 사람과 VoiceOver를 위해 무엇을 하면 되는지 보이고 읽어 준다
        keyPanel.selectionView.showHint(Self.instructions, near: keyPanel.convertPoint(fromScreen: mouse))
        NSAccessibility.post(
            element: keyPanel.selectionView, notification: .announcementRequested,
            userInfo: [
                .announcement: Self.instructions,
                .priority: NSAccessibilityPriorityLevel.high.rawValue,
            ]
        )
        // 다른 앱이 앞에 있으면 set()만으로는 커서가 바뀌지 않을 수 있어 쌓아 둔다 (finish에서 뺀다)
        NSCursor.crosshair.push()
    }

    /// 고르는 동안 esc가 패널에 오지 않게 되는 일: 다른 앱 활성화, Space 이동, 키 패널을 잃음, 화면 구성 변경
    private func observeInterruptions() {
        let center = NotificationCenter.default
        let workspace = NSWorkspace.shared.notificationCenter
        let pid = ProcessInfo.processInfo.processIdentifier
        observers = [
            (center, center.addObserver(
                forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.cancel() }
            }),
            (workspace, workspace.addObserver(
                forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
            ) { [weak self] notification in
                let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
                guard app?.processIdentifier != pid else { return }
                MainActor.assumeIsolated { self?.cancel() }
            }),
            (workspace, workspace.addObserver(
                forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.cancel() }
            }),
            (center, center.addObserver(
                forName: NSWindow.didResignKeyNotification, object: nil, queue: .main
            ) { [weak self] notification in
                guard notification.object is SelectionPanel else { return }
                // 다른 화면의 패널을 누르면 그 패널이 키가 된다. 다음 차례에 우리 패널이 하나도 키가 아니면 취소
                DispatchQueue.main.async {
                    MainActor.assumeIsolated { self?.cancelIfNoKeyPanel() }
                }
            }),
        ]
    }

    private func cancelIfNoKeyPanel() {
        guard isActive, !panels.contains(where: \.isKeyWindow) else { return }
        cancel()
    }

    /// Return·Space: 마우스가 있는 화면 전체 (키보드만으로 고르는 길)
    private func selectScreenUnderMouse() {
        let mouse = NSEvent.mouseLocation
        guard let panel = panels.first(where: { NSMouseInRect(mouse, $0.frame, false) }) ?? panels.first(where: \.isKeyWindow)
        else { return }
        finish(selection(rect: panel.selectionView.bounds, in: panel))
    }

    private func selection(rect: CGRect, in panel: SelectionPanel) -> RegionSelection? {
        let view = panel.selectionView
        let image = view.image
        let imageSize = CGSize(width: image.width, height: image.height)
        guard let pixels = SelectionGeometry.pixelRect(for: rect.integral, viewSize: view.bounds.size, imageSize: imageSize),
              let cropped = image.cropping(to: pixels)
        else { return nil }
        return RegionSelection(
            rectOnScreen: panel.convertToScreen(view.convert(rect.integral, to: nil)),
            image: cropped,
            pixelRect: pixels,
            pointsPerPixel: Double(view.bounds.width) / Double(image.width)
        )
    }

    private func finish(_ selection: RegionSelection?) {
        guard let continuation else { return }
        self.continuation = nil
        for (center, observer) in observers { center.removeObserver(observer) }
        observers = []
        let closing = panels
        panels = []
        for panel in closing {
            panel.selectionView.onFinish = nil
            panel.selectionView.onSelectScreen = nil
            panel.orderOut(nil)
        }
        // 마우스를 뗀 이벤트를 처리하는 중일 수 있으니 패널(과 멈춘 화면)은 다음 차례에 놓는다
        DispatchQueue.main.async { withExtendedLifetime(closing) {} }
        NSCursor.pop()
        continuation.resume(returning: selection)
    }
}

/// 화면 하나를 덮는 테두리 없는 패널. 앱을 활성화하지 않고도 키 입력을 받는다
final class SelectionPanel: NSPanel {
    let selectionView: SelectionView

    init(screen: FrozenScreen) {
        selectionView = SelectionView(image: screen.image)
        super.init(
            contentRect: screen.frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false
        )
        level = .screenSaver
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        hidesOnDeactivate = false
        isReleasedWhenClosed = false
        animationBehavior = .none
        hasShadow = false
        isOpaque = true
        backgroundColor = .black
        acceptsMouseMovedEvents = true
        isMovable = false
        selectionView.frame = CGRect(origin: .zero, size: screen.frame.size)
        contentView = selectionView
        setFrame(screen.frame, display: false)
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    // ⌘ 조합은 버린다: 앱 메뉴로 가면 ⌘Q가 YomuKo를 끝내거나 ⌘W가 테두리 없는 패널에서 경고음을 낸다.
    // 단축키 다시 누르기(취소)는 Carbon 단축키라 여기를 거치지 않는다
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        event.modifierFlags.contains(.command) ? true : super.performKeyEquivalent(with: event)
    }
}

/// 멈춘 화면을 그리고, 고르는 영역 밖은 35% 검게 덮고, 흰 테두리와 크기(포인트)를 보여 준다
final class SelectionView: NSView {
    let image: CGImage
    /// 끝났을 때: 고른 영역(뷰 좌표) 또는 취소(nil)
    var onFinish: ((CGRect?) -> Void)?
    /// Return·Space: 화면 전체를 고른다
    var onSelectScreen: (() -> Void)?

    private var start: CGPoint?
    private var selection: CGRect?
    private let dim = CAShapeLayer()
    private let outline = CAShapeLayer()
    private let label = CATextLayer()
    private let hint = CALayer()
    private let hintText = CATextLayer()

    init(image: CGImage) {
        self.image = image
        super.init(frame: .zero)
        // 레이어를 직접 둔다 (멈춘 화면을 레이어 내용으로 그대로 늘여 그린다)
        let root = CALayer()
        root.contents = image
        root.contentsGravity = .resize
        layer = root
        wantsLayer = true
        label.contentsScale = 2
        dim.fillRule = .evenOdd
        dim.fillColor = NSColor.black.withAlphaComponent(0.35).cgColor
        outline.fillColor = nil
        outline.strokeColor = NSColor.white.cgColor
        outline.lineWidth = 1
        label.fontSize = 11
        label.font = NSFont.monospacedDigitSystemFont(ofSize: 11, weight: .medium)
        label.foregroundColor = NSColor.white.cgColor
        label.backgroundColor = NSColor.black.withAlphaComponent(0.6).cgColor
        label.cornerRadius = 4
        label.alignmentMode = .center
        label.isHidden = true
        hint.backgroundColor = NSColor.black.withAlphaComponent(0.7).cgColor
        hint.cornerRadius = 6
        hint.isHidden = true
        hintText.contentsScale = 2
        hint.addSublayer(hintText)
        for sublayer in [dim, outline, label, hint] { root.addSublayer(sublayer) }
        setAccessibilityElement(true)
        setAccessibilityRole(.group)
        setAccessibilityLabel(RegionPicker.instructions)
    }

    /// 마우스 옆에 안내를 잠깐 보인다 (3초 뒤 사라지고, 끌기 시작하면 바로 숨긴다)
    func showHint(_ text: String, near point: CGPoint) {
        let attributed = NSAttributedString(string: text, attributes: [
            .font: NSFont.systemFont(ofSize: 13, weight: .medium), .foregroundColor: NSColor.white,
        ])
        let textSize = attributed.size()
        let size = CGSize(width: ceil(textSize.width) + 20, height: ceil(textSize.height) + 10)
        let origin = CGPoint(
            x: SelectionGeometry.clamp(point.x + 16, min: bounds.minX + 8, max: bounds.maxX - size.width - 8),
            y: SelectionGeometry.clamp(point.y - 16 - size.height, min: bounds.minY + 8, max: bounds.maxY - size.height - 8)
        )
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        hintText.string = attributed
        hintText.contentsScale = window?.backingScaleFactor ?? 2
        hintText.frame = CGRect(x: 10, y: 5, width: ceil(textSize.width), height: ceil(textSize.height))
        hint.frame = CGRect(origin: origin, size: size)
        hint.isHidden = false
        hint.opacity = 1
        CATransaction.commit()
        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = 1
        fade.toValue = 0
        fade.beginTime = CACurrentMediaTime() + 3
        fade.duration = 0.4
        fade.fillMode = .forwards
        fade.isRemovedOnCompletion = false
        hint.add(fade, forKey: "fade")
    }

    private func hideHint() {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        hint.removeAllAnimations()
        hint.isHidden = true
        CATransaction.commit()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override var acceptsFirstResponder: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func viewDidChangeBackingProperties() {
        super.viewDidChangeBackingProperties()
        label.contentsScale = window?.backingScaleFactor ?? 2
    }

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        redraw()
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        for area in trackingAreas { removeTrackingArea(area) }
        addTrackingArea(NSTrackingArea(
            rect: .zero, options: [.cursorUpdate, .mouseMoved, .activeAlways, .inVisibleRect], owner: self
        ))
    }

    override func cursorUpdate(with event: NSEvent) { NSCursor.crosshair.set() }
    override func mouseMoved(with event: NSEvent) { NSCursor.crosshair.set() }

    override func mouseDown(with event: NSEvent) {
        hideHint()
        start = clamped(convert(event.locationInWindow, from: nil))
        selection = nil
        redraw()
    }

    override func mouseDragged(with event: NSEvent) {
        guard let start else { return }
        let point = clamped(convert(event.locationInWindow, from: nil))
        selection = CGRect(
            x: min(start.x, point.x), y: min(start.y, point.y), width: abs(point.x - start.x), height: abs(point.y - start.y)
        )
        redraw()
    }

    override func mouseUp(with event: NSEvent) {
        guard start != nil else { return }
        mouseDragged(with: event)
        start = nil
        guard let selection, !SelectionGeometry.isTooSmall(selection) else {
            onFinish?(nil)
            return
        }
        onFinish?(selection)
    }

    override func rightMouseDown(with event: NSEvent) { onFinish?(nil) }

    override func keyDown(with event: NSEvent) {
        switch Int(event.keyCode) {
        case kVK_Escape:
            onFinish?(nil)
        case kVK_Return, kVK_ANSI_KeypadEnter, kVK_Space:
            // 끄는 중이거나 길게 눌러 반복된 키는 버린다
            if start == nil, !event.isARepeat { onSelectScreen?() }
        default:
            super.keyDown(with: event)
        }
    }

    override func cancelOperation(_ sender: Any?) { onFinish?(nil) }

    /// 끌기는 시작한 화면 밖으로 나가지 않는다
    private func clamped(_ point: CGPoint) -> CGPoint {
        CGPoint(x: min(max(point.x, bounds.minX), bounds.maxX), y: min(max(point.y, bounds.minY), bounds.maxY))
    }

    private func redraw() {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        dim.frame = bounds
        outline.frame = bounds
        let path = CGMutablePath()
        path.addRect(bounds)
        if let selection {
            path.addRect(selection)
            outline.path = CGPath(rect: selection.insetBy(dx: 0.5, dy: 0.5), transform: nil)
            label.string = "\(Int(selection.width.rounded())) × \(Int(selection.height.rounded()))"
            let size = CGSize(width: 84, height: 18)
            let below = selection.minY - size.height - 6
            label.frame = CGRect(
                x: min(max(selection.maxX - size.width, bounds.minX + 4), bounds.maxX - size.width - 4),
                y: below >= bounds.minY + 4 ? below : selection.minY + 6,
                width: size.width, height: size.height
            )
            label.isHidden = false
        } else {
            outline.path = nil
            label.isHidden = true
        }
        dim.path = path
        CATransaction.commit()
    }
}

extension SnapshotStore {
    /// 고른 영역을 그 자리에 연다. 창보다 작은 선택은 검게 넓혀 키우지 않고 1:1로 보인다
    /// (AppDelegate와 DEBUG 자기 점검이 함께 쓴다)
    func open(_ selection: RegionSelection) async throws {
        try await open(
            image: selection.image,
            anchor: SelectionGeometry.paddedAnchor(selection: selection.rectOnScreen),
            pointsPerPixel: selection.pointsPerPixel
        )
    }
}
