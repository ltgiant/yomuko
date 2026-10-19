#if DEBUG
import AppKit
import Carbon.HIToolbox
import CoreText
import ScreenCaptureKit
import UniformTypeIdentifiers
import Vision
import WebKit

/// DEBUG 자기 점검: `YomuKo -YomuKoSelfTest snapshot|permission` (실행 인자로만 켠다. 저장된 설정은 읽지 않는다).
/// 화면 기록 권한·시스템 권한 창·일반 클립보드·ScreenCaptureKit 없이 확인하고 표준 출력에 한 줄
/// (`YOMUKO_SELFTEST {json}`)을 쓴 뒤 끝난다: 0 통과, 1 실패, 2 시간 초과(90초).
/// snapshot: 가짜 멈춘 화면에서 영역 고르기 → OCR → 단어 팝업 → esc 두 번(팝업, 창) → 페이지·웹 뷰 해제.
/// 팝업은 웹 쪽 PointerEvent로 띄운다: 합성 NSEvent 마우스 이동은 실제 커서가 창 안에 있을 때만 웹 화면에 닿아서
/// 자동으로는 믿을 수 없다. 진짜 마우스 hover는 손으로 확인한다 (docs/tech_doc.md §6).
/// permission: 권한이 없을 때 단축키가 안내 창으로 가고 권한 창·화면 찍기를 부르지 않는지, 단축키 규칙
enum SelfTest {
    enum Mode: String {
        case snapshot
        case permission
    }

    static func requestedMode() -> Mode? {
        LaunchArgument.value("YomuKoSelfTest").flatMap(Mode.init(rawValue:))
    }

    static func run(_ mode: Mode, app: AppDelegate) {
        let report = Report(mode: mode)
        DispatchQueue.main.asyncAfter(deadline: .now() + 90) { report.emit(timedOut: true) }
        Task {
            switch mode {
            case .snapshot: await SnapshotCheck(app: app, report: report).run()
            case .permission: await PermissionCheck(app: app, report: report).run()
            }
            report.emit(timedOut: false)
        }
    }

    // MARK: 공용

    /// 표본 이미지 (CoreText, Hiragino Sans, 2배율): 520×140pt = 1040×280px
    static let sampleLines = ["日本語の勉強は楽しいです。", "東京駅で会いましょう。"]

    static func renderSample() -> CGImage? {
        let scale: CGFloat = 2
        let size = CGSize(width: 520, height: 140)
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(
                  data: nil, width: Int(size.width * scale), height: Int(size.height * scale), bitsPerComponent: 8,
                  bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
              )
        else { return nil }
        context.scaleBy(x: scale, y: scale)
        context.setFillColor(CGColor(gray: 1, alpha: 1))
        context.fill(CGRect(origin: .zero, size: size))
        let font = CTFontCreateWithName("HiraginoSans-W3" as CFString, 28, nil)
        for (index, text) in sampleLines.enumerated() {
            let attributes: [NSAttributedString.Key: Any] = [
                NSAttributedString.Key(kCTFontAttributeName as String): font,
                NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0, alpha: 1),
            ]
            let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: attributes))
            context.textPosition = CGPoint(x: 24, y: 88 - CGFloat(index) * 52)
            CTLineDraw(line, context)
        }
        return context.makeImage()
    }

    /// 공백과 。、를 뺀 글 (OCR 줄 비교용)
    static func normalized(_ text: String) -> String {
        text.filter { !$0.isWhitespace && $0 != "。" && $0 != "、" }
    }

    static func waitUntil(seconds: Double, _ condition: () async -> Bool) async -> Bool {
        let deadline = Date().addingTimeInterval(seconds)
        while Date() < deadline {
            if await condition() { return true }
            try? await Task.sleep(for: .milliseconds(50))
        }
        return await condition()
    }

    /// 판에서 꺼낸 표본이 같은지 + 파일 주소가 TIFF(파일 아이콘)보다 먼저인지 (따로 만든 판만 쓴다)
    static func pasteboardRoundTrip(png: Data) async -> Bool {
        let first = NSPasteboard(name: NSPasteboard.Name("dev.yomuko.selftest.\(UUID().uuidString)"))
        defer { first.releaseGlobally() }
        first.clearContents()
        first.setData(png, forType: .png)
        guard (try? await ImageInput.imageData(from: first))?.data == png else { return false }

        let url = FileManager.default.temporaryDirectory.appendingPathComponent("yomuko-selftest-\(UUID().uuidString).png")
        guard (try? png.write(to: url)) != nil else { return false }
        defer { try? FileManager.default.removeItem(at: url) }
        let second = NSPasteboard(name: NSPasteboard.Name("dev.yomuko.selftest.\(UUID().uuidString)"))
        defer { second.releaseGlobally() }
        second.clearContents()
        let item = NSPasteboardItem()
        item.setString(url.absoluteString, forType: .fileURL)
        if let icon = NSWorkspace.shared.icon(for: .png).tiffRepresentation { item.setData(icon, forType: .tiff) }
        second.writeObjects([item])
        return (try? await ImageInput.imageData(from: second))?.data == png
    }

    /// 홈 창 내용을 PNG로 (문구·배치를 눈으로 확인한다)
    static func renderHome() -> String? {
        guard let window = NSApp.windows.first(where: { $0.title == "YomuKo" && $0.isVisible }),
              let view = window.contentView, let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds)
        else { return nil }
        view.cacheDisplay(in: view.bounds, to: bitmap)
        return bitmap.representation(using: .png, properties: [:])?.base64EncodedString()
    }

    /// Vision으로 읽은 글 (팝업 카드는 닫힌 Shadow DOM이라 화면 사진에서 읽는다)
    static func recognizedText(in image: CGImage, language: String) -> String {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = [language]
        request.usesLanguageCorrection = false
        try? VNImageRequestHandler(cgImage: image).perform([request])
        return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
    }

    /// 결과 한 줄을 쓰고 끝낸다 (한 번만)
    final class Report {
        let mode: Mode
        private let started = Date()
        private var fields: [String: Any] = [:]
        private var failures: [String] = []
        private var emitted = false

        init(mode: Mode) {
            self.mode = mode
        }

        func set(_ key: String, _ value: Any) {
            fields[key] = value
        }

        func expect(_ condition: Bool, _ name: String) {
            if !condition { failures.append(name) }
        }

        func emit(timedOut: Bool) {
            guard !emitted else { return }
            emitted = true
            var json = fields
            json["mode"] = mode.rawValue
            json["durationMs"] = Int(Date().timeIntervalSince(started) * 1000)
            json["bundleId"] = Bundle.main.bundleIdentifier ?? ""
            json["sandboxed"] = ProcessInfo.processInfo.environment["APP_SANDBOX_CONTAINER_ID"] != nil
            json["screenCapturePreflight"] = CGPreflightScreenCaptureAccess() // 읽기만 한다
            let reasons = (timedOut ? ["timeout"] : []) + failures
            json["ok"] = reasons.isEmpty
            if !reasons.isEmpty { json["failure"] = reasons.joined(separator: ", ") }
            let data = (try? JSONSerialization.data(withJSONObject: json, options: [.sortedKeys])) ?? Data("{}".utf8)
            print("YOMUKO_SELFTEST " + String(decoding: data, as: UTF8.self))
            fflush(stdout)
            exit(timedOut ? 2 : reasons.isEmpty ? 0 : 1)
        }
    }
}

/// snapshot 모드
private struct SnapshotCheck {
    let app: AppDelegate
    let report: SelfTest.Report

    func run() async {
        guard let sample = SelfTest.renderSample(), let png = SnapshotStore.encode(sample),
              let controller = app.snapshotWindows, let screen = NSScreen.main
        else { return report.expect(false, "setup") }
        let roundTrip = await SelfTest.pasteboardRoundTrip(png: png)
        report.set("pasteboardRoundTrip", roundTrip)
        report.expect(roundTrip, "pasteboardRoundTrip")

        guard let selection = await select(sample: sample, screen: screen) else { return report.expect(false, "selection") }
        let crop = [selection.pixelRect.minX, selection.pixelRect.minY, selection.pixelRect.width, selection.pixelRect.height]
        report.set("cropPixels", crop.map { Int($0) })
        report.set("pointsPerPixel", selection.pointsPerPixel)
        report.expect(crop == [8, 8, 1024, 264], "cropPixels")
        report.expect(selection.pointsPerPixel == 0.5, "pointsPerPixel")

        // 창을 닫으면 페이지·웹 뷰(웹 프로세스 안의 이미지 사본)·주소 처리기(PNG)가 모두 놓여야 한다
        weak var weakPage: SnapshotPage?
        weak var weakWebView: WKWebView?
        weak var weakHandler: (any WKURLSchemeHandler)?
        var delivered: (ok: Bool, lines: [OcrLine])?
        controller.onPageCreated = { page in
            weakPage = page
            weakWebView = page.webView
            weakHandler = page.webView.configuration.urlSchemeHandler(forURLScheme: BundleSchemeHandler.scheme)
            page.onDelivered = { ok, lines in delivered = (ok, lines) }
        }
        guard await exercise(selection, controller: controller, delivered: { delivered }) else { return }
        _ = await SelfTest.waitUntil(seconds: 2) { weakPage == nil && weakWebView == nil && weakHandler == nil }
        report.set("pageReleased", weakPage == nil)
        report.set("webViewReleased", weakWebView == nil)
        report.set("schemeHandlerReleased", weakHandler == nil)
        report.expect(weakPage == nil, "pageReleased")
        report.expect(weakWebView == nil, "webViewReleased")
        report.expect(weakHandler == nil, "schemeHandlerReleased")
    }

    /// 고른 영역을 열고 OCR·팝업·esc를 확인한다. 웹 뷰를 붙잡는 지역 변수는 이 함수 안에만 둔다
    /// (돌아온 뒤 run()이 웹 뷰가 놓였는지 본다)
    private func exercise(
        _ selection: RegionSelection, controller: SnapshotWindowController,
        delivered: () -> (ok: Bool, lines: [OcrLine])?
    ) async -> Bool {
        do {
            try await SnapshotStore.shared.open(selection)
        } catch {
            report.expect(false, "open")
            return false
        }
        guard let window = controller.window, let webView = controller.page?.webView else {
            report.expect(false, "window")
            return false
        }
        // 가려진 창에서는 WebKit이 애니메이션 프레임을 멈춘다 (터미널에서 실행하면 앱이 활성화되지 않는다)
        window.level = .floating
        try? await Task.sleep(for: .milliseconds(300))
        let content = window.contentRect(forFrameRect: window.frame)
        report.set("windowContentRect", [content.minX, content.minY, content.width, content.height].map { Int($0) })
        report.set("windowIsKey", window.isKeyWindow)
        // 키 창이 되지 못했으면 (터미널에서 실행하면 활성화가 거절된다) 「창을 한 번 누르면…」 안내가 보여야 한다
        let hintShown = controller.showsClickHint
        report.set("clickHintShown", hintShown)
        report.expect(hintShown == !window.isKeyWindow, "clickHintShown")
        // 안내는 웹 화면 밖(네이티브)이라 창 내용을 따로 그려 둔다 (웹 화면 부분은 비어 보일 수 있다)
        if let view = window.contentView, let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
            view.cacheDisplay(in: view.bounds, to: bitmap)
            if let png = bitmap.representation(using: .png, properties: [:]) {
                report.set("windowContentPNGBase64", png.base64EncodedString())
            }
        }
        report.set("windowState", [
            "appActive": NSApp.isActive,
            "visible": window.isVisible,
            "occlusionVisible": window.occlusionState.contains(.visible),
            "onActiveSpace": window.isOnActiveSpace,
        ])

        _ = await SelfTest.waitUntil(seconds: 45) { delivered() != nil }
        let statusHidden = await SelfTest.waitUntil(seconds: 15) {
            await js(webView, "const s = document.getElementById('status'); return s ? s.hidden : false;") as? Bool == true
        }
        let lines = delivered()?.lines.map(\.text) ?? []
        report.set("ocrLines", lines)
        report.set("pageShown", delivered()?.ok == true && statusHidden)
        report.expect(delivered()?.ok == true && statusHidden, "pageShown")
        let found = Set(lines.map(SelfTest.normalized))
        report.expect(SelfTest.sampleLines.allSatisfy { found.contains(SelfTest.normalized($0)) }, "ocrLines")

        let popupShown = await hover(webView: webView)
        report.set("popupShown", popupShown)
        report.expect(popupShown, "popupShown")
        await readPopup(webView: webView)

        await checkEscape(window: window, webView: webView)
        return true
    }

    /// 가짜 멈춘 화면(표본)에서 (4,136) → (516,4)로 끈다
    private func select(sample: CGImage, screen: NSScreen) async -> RegionSelection? {
        let visible = screen.visibleFrame
        let frame = CGRect(x: visible.minX + 40, y: visible.maxY - 180, width: 520, height: 140)
        let picker = RegionPicker()
        let picking = Task { await picker.pick(from: [FrozenScreen(frame: frame, visibleFrame: visible, image: sample)]) }
        guard await SelfTest.waitUntil(seconds: 2, { !picker.panels.isEmpty }), let panel = picker.panels.first else {
            picker.cancel()
            return nil
        }
        let view = panel.selectionView
        let steps: [(NSEvent.EventType, CGPoint)] = [
            (.leftMouseDown, CGPoint(x: 4, y: 136)), (.leftMouseDragged, CGPoint(x: 300, y: 60)),
            (.leftMouseDragged, CGPoint(x: 516, y: 4)), (.leftMouseUp, CGPoint(x: 516, y: 4)),
        ]
        for (type, point) in steps {
            guard let event = NSEvent.mouseEvent(
                with: type, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                windowNumber: panel.windowNumber, context: nil, eventNumber: 0, clickCount: 1,
                pressure: type == .leftMouseUp ? 0 : 1
            ) else { continue }
            switch type {
            case .leftMouseDown: view.mouseDown(with: event)
            case .leftMouseDragged: view.mouseDragged(with: event)
            default: view.mouseUp(with: event)
            }
        }
        return await picking.value
    }

    /// 「勉」 위로 웹 쪽 PointerEvent를 보낸다 (hover.ts는 마우스 pointermove로 단어를 찾는다)
    private func hover(webView: WKWebView) async -> Bool {
        let find = """
            const piece = [...document.querySelectorAll('.piece')].find((p) => p.textContent === '勉');
            if (!piece) return null;
            const r = piece.getBoundingClientRect();
            return [r.left + r.width / 2, r.top + r.height / 2];
            """
        guard let point = await js(webView, find) as? [NSNumber], point.count == 2 else {
            report.set("hoverPath", "none")
            return false
        }
        let x = CGFloat(point[0].doubleValue)
        let y = CGFloat(point[1].doubleValue)
        report.set("hoverTarget", [Double(x), Double(y)])
        let popupOpen = "return !!document.querySelector('yomuko-popup:not([hidden])');"
        report.set("hoverPath", "PointerEvent")
        let dispatch = """
            const piece = [...document.querySelectorAll('.piece')].find((p) => p.textContent === '勉');
            piece?.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: x, clientY: y, bubbles: true }));
            return !!piece;
            """
        _ = await js(webView, dispatch, ["x": Double(x), "y": Double(y)])
        let shown = await SelfTest.waitUntil(seconds: 3) { await js(webView, popupOpen) as? Bool == true }
        if !shown { report.set("hoverDiagnostics", await js(webView, Self.diagnostics, ["x": Double(x), "y": Double(y)]) ?? "none") }
        return shown
    }

    /// 팝업이 뜨지 않았을 때 원인을 좁히는 정보 (페이지가 보이는지, 프레임이 도는지, 그 자리에 무엇이 있는지)
    private static let diagnostics = """
        const raf = await Promise.race([
          new Promise((resolve) => requestAnimationFrame(() => resolve(true))),
          new Promise((resolve) => setTimeout(() => resolve(false), 500)),
        ]);
        const element = document.elementFromPoint(x, y);
        const caret = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
        return {
          visibility: document.visibilityState,
          focus: document.hasFocus(),
          raf,
          element: element ? `${element.tagName}.${element.className}` : null,
          caret: caret ? caret.startContainer.textContent : null,
          popups: document.querySelectorAll('yomuko-popup').length,
        };
        """

    /// 웹 화면 사진을 찍어 팝업 카드의 글을 읽는다
    private func readPopup(webView: WKWebView) async {
        let image: NSImage? = await withCheckedContinuation { continuation in
            webView.takeSnapshot(with: nil) { image, _ in continuation.resume(returning: image) }
        }
        guard let cgImage = image?.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
            return report.expect(false, "webSnapshot")
        }
        if let png = SnapshotStore.encode(cgImage) { report.set("webSnapshotPNGBase64", png.base64EncodedString()) }
        let korean = SelfTest.recognizedText(in: cgImage, language: "ko-KR")
        let japanese = SelfTest.recognizedText(in: cgImage, language: "ja-JP")
        let meaning = korean.contains("공부")
        report.set("popupText", [
            "meaning": meaning,
            "hanjaEum": korean.contains("면강"),
            "reading": japanese.contains("べんきょう"),
        ])
        report.expect(meaning, "popupText.meaning")
    }

    /// 첫 esc는 팝업만, 둘째 esc는 창을 닫고 스냅샷을 버린다
    private func checkEscape(window: NSWindow, webView: WKWebView) async {
        let popupHidden = "const h = document.querySelector('yomuko-popup'); return !h || h.hidden;"
        sendEscape(to: window)
        let popupClosed = await SelfTest.waitUntil(seconds: 2) { await js(webView, popupHidden) as? Bool == true }
        let first = popupClosed && window.isVisible
        report.set("escClosesPopupFirst", first)
        report.expect(first, "escClosesPopupFirst")

        sendEscape(to: window)
        let closed = await SelfTest.waitUntil(seconds: 2) { !window.isVisible }
        report.set("escClosesWindow", closed)
        report.expect(closed, "escClosesWindow")
        let dropped = SnapshotStore.shared.current == nil
        report.set("droppedOnClose", dropped)
        report.expect(dropped, "droppedOnClose")
    }

    private func sendEscape(to window: NSWindow) {
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
            windowNumber: window.windowNumber, context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}",
            isARepeat: false, keyCode: 53
        ) else { return }
        window.sendEvent(event)
    }

    /// 페이지에서 body를 돌린다. 결과는 JSON 글로 받아 여기서 푼다 (기다리는 동안 Sendable 값만 넘긴다)
    private func js(_ webView: WKWebView, _ body: String, _ arguments: [String: Any] = [:]) async -> Any? {
        let wrapped = "return JSON.stringify(await (async () => {\n\(body)\n})()) ?? null;"
        let json: String? = await withCheckedContinuation { continuation in
            webView.callAsyncJavaScript(wrapped, arguments: arguments, in: nil, in: .page) { result in
                continuation.resume(returning: (try? result.get()) as? String)
            }
        }
        guard let data = json?.data(using: .utf8) else { return nil }
        return try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
    }
}

/// permission 모드
private struct PermissionCheck {
    let app: AppDelegate
    let report: SelfTest.Report

    func run() async {
        let suite = "dev.yomuko.selftest.permission"
        let defaults = UserDefaults(suiteName: suite) ?? .standard
        defer { defaults.removePersistentDomain(forName: suite) }
        var requestCalls = 0
        let access = ScreenAccess(preflight: { false }, request: { requestCalls += 1; return false }, defaults: defaults)
        let freezer = RecordingFreezer()
        let coordinator = CaptureCoordinator(
            freezer: freezer, access: access, picker: RegionPicker(),
            showPermissionHelp: { [app] in app.showHome(emphasis: .permission) },
            showCaptureFailure: { [app] in app.showHome(emphasis: .captureFailed) },
            open: { _ in }
        )
        coordinator.start(source: .hotKey)
        try? await Task.sleep(for: .milliseconds(500))
        let routed = app.home.emphasis == .permission && app.isHomeVisible
        report.set("routedToPermissionHelp", routed)
        report.set("requestCalls", requestCalls)
        report.set("freezeCalls", freezer.calls)
        report.expect(routed, "routedToPermissionHelp")
        report.expect(requestCalls == 0, "requestCalls")
        report.expect(freezer.calls == 0, "freezeCalls")
        report.set("homePermissionPNGBase64", SelfTest.renderHome() ?? "")

        // 권한은 켜져 있는데 찍지 못했을 때: 거절(-3801)만 권한 안내, 나머지(맞는 화면 없음 포함)는 찍기 실패 안내
        let declined = NSError(domain: SCStreamErrorDomain, code: SCStreamError.Code.userDeclined.rawValue)
        let other = NSError(domain: SCStreamErrorDomain, code: SCStreamError.Code.failedToStart.rawValue)
        var routing: [String: String] = [:]
        for (name, error) in [("noDisplays", nil), ("otherError", other), ("userDeclined", declined)] as [(String, NSError?)] {
            let (emphasis, state) = await failureRoute(StubFreezer(error: error), defaults: defaults)
            routing[name] = "\(emphasis)/\(state.rawValue)"
        }
        report.set("captureFailureRouting", routing)
        app.showHome(emphasis: .captureFailed)
        try? await Task.sleep(for: .milliseconds(300))
        report.set("homeCaptureFailedPNGBase64", SelfTest.renderHome() ?? "")
        report.expect(routing["noDisplays"] == "captureFailed/granted", "routing noDisplays")
        report.expect(routing["otherError"] == "captureFailed/granted", "routing otherError")
        report.expect(routing["userDeclined"] == "permission/denied", "routing userDeclined")

        let probe = HotKey(keyCode: UInt32(kVK_F19), modifiers: UInt32(controlKey | optionKey | shiftKey | cmdKey))
        let registration: String
        do {
            try app.hotKeys.register(probe)
            app.hotKeys.unregister()
            registration = "ok"
        } catch {
            registration = error.message
        }
        report.set("hotKeyRegister", registration)
        report.expect(registration == "ok", "hotKeyRegister")

        report.set("hotKeyDefault", HotKey.standard.display)
        report.expect(HotKey.standard.display == "⌥⇧⌘4", "hotKeyDefault")
        let cases: [(String, HotKey, HotKeyProblem)] = [
            ("⌘J", HotKey(keyCode: UInt32(kVK_ANSI_J), modifiers: UInt32(cmdKey)), .needsSecondModifier),
            ("⌥⇧4", HotKey(keyCode: UInt32(kVK_ANSI_4), modifiers: UInt32(optionKey | shiftKey)), .needsCommandOrControl),
            ("⇧⌘4", HotKey(keyCode: UInt32(kVK_ANSI_4), modifiers: UInt32(shiftKey | cmdKey)), .reservedBySystem),
            ("⌥⌘H", HotKey(keyCode: UInt32(kVK_ANSI_H), modifiers: UInt32(optionKey | cmdKey)), .usedByYomuKoMenu),
        ]
        var validation: [String: String] = [:]
        for (name, key, expected) in cases {
            let problem = HotKey.validate(key, reserved: HotKey.systemReserved(), menuShortcuts: MainMenu.shortcuts)
            validation[name] = problem.map { "\($0)" } ?? "ok"
            report.expect(problem == expected, "validation \(name)")
        }
        report.set("validation", validation)
        report.set("loginItemStatus", LoginItem.statusName)
    }
}

extension PermissionCheck {
    /// 권한이 켜진 것으로 하고 freezer가 실패하게 한 뒤 홈 창이 무엇을 보이는지
    private func failureRoute(_ freezer: StubFreezer, defaults: UserDefaults) async -> (HomeEmphasis, ScreenAccessState) {
        app.home.emphasis = .none
        let access = ScreenAccess(preflight: { true }, request: { false }, defaults: defaults)
        let coordinator = CaptureCoordinator(
            freezer: freezer, access: access, picker: RegionPicker(),
            showPermissionHelp: { [app] in app.showHome(emphasis: .permission) },
            showCaptureFailure: { [app] in app.showHome(emphasis: .captureFailed) },
            open: { _ in }
        )
        coordinator.start(source: .hotKey)
        _ = await SelfTest.waitUntil(seconds: 2) { app.home.emphasis != .none }
        return (app.home.emphasis, access.state)
    }
}

/// 화면을 찍지 않고 정한 오류를 던지거나 빈 목록을 돌려준다 (맞는 화면이 없을 때)
private struct StubFreezer: ScreenFreezing {
    let error: NSError?

    func freeze() async throws -> [FrozenScreen] {
        if let error { throw error }
        return []
    }
}

/// 화면을 찍지 않고 부른 횟수만 센다
private final class RecordingFreezer: ScreenFreezing {
    private(set) var calls = 0

    func freeze() async throws -> [FrozenScreen] {
        calls += 1
        return []
    }
}
#endif
