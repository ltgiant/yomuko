import Foundation
import WebKit

/// 스냅샷 웹 화면 하나 (iOS·macOS 함께): 확장 번들의 snapshot.html을 열고 스크린샷과 OCR 결과를 넘긴다.
/// 사전·분석·팝업은 Safari 확장과 같은 웹 코드를 쓴다. 페이지는 yomuko: 주소 밖으로 나갈 수 없다.
/// 스냅샷마다 새로 만들고, 닫을 때 tearDown()으로 OCR·메시지·로딩을 멈춘다 (웹 뷰의 모양은 감싸는 쪽이 정한다)
@MainActor
final class SnapshotPage: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    private static let messageName = "yomuko"

    let snapshot: Snapshot
    let webView: WKWebView
    /// 웹 화면에 결과를 넘긴 뒤 (성공 여부, OCR 줄). DEBUG 자기 점검만 쓴다
    var onDelivered: ((_ ok: Bool, _ lines: [OcrLine]) -> Void)?

    private let files: BundleSchemeHandler
    private let messages = WeakScriptMessageHandler()
    private var pageReady = false
    private var result: Result<[OcrLine], Error>?
    private var recognition: Task<Void, Never>?
    private var tornDown = false

    /// makeWebView: 웹 뷰를 바꿔 끼울 때 (Mac은 붙여넣기·끌어다 놓기를 받는 하위 클래스). nil이면 WKWebView
    init(snapshot: Snapshot, makeWebView: ((WKWebViewConfiguration) -> WKWebView)? = nil) {
        self.snapshot = snapshot
        files = BundleSchemeHandler(snapshot: snapshot)
        let configuration = WKWebViewConfiguration()
        // 캐시·저장소를 디스크에 남기지 않는다 (스냅샷은 메모리에서만 다룬다)
        configuration.websiteDataStore = .nonPersistent()
        configuration.setURLSchemeHandler(files, forURLScheme: BundleSchemeHandler.scheme)
        // 웹 뷰를 만들기 전에 붙인다. WKUserContentController가 처리기를 강하게 붙잡으므로 약한 대리를 둔다
        configuration.userContentController.add(messages, name: Self.messageName)
        webView = makeWebView?(configuration) ?? WKWebView(frame: .zero, configuration: configuration)
        super.init()
        messages.target = self
        webView.navigationDelegate = self
    }

    /// snapshot.html을 열고 글자 인식을 시작한다
    func start() {
        guard !tornDown else { return }
        webView.load(URLRequest(url: BundleSchemeHandler.url("snapshot.html")))
        let image = snapshot.image
        recognition = Task { [weak self] in
            let outcome: Result<[OcrLine], Error>
            do {
                outcome = .success(try await TextRecognizer.recognizeJapanese(in: image))
            } catch is CancellationError {
                return
            } catch {
                outcome = .failure(error)
            }
            guard let self, !self.tornDown else { return }
            self.result = outcome
            self.send()
        }
    }

    /// 화면을 닫을 때: 인식을 멈추고 메시지 처리기를 떼고 로딩을 멈춘다. 늦게 온 OCR 결과는 보내지 않는다
    func tearDown() {
        tornDown = true
        recognition?.cancel()
        recognition = nil
        webView.configuration.userContentController.removeScriptMessageHandler(forName: Self.messageName)
        webView.stopLoading()
        webView.navigationDelegate = nil
    }

    // 페이지가 준비됐다고 알릴 때 (주 프레임만 믿는다)
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any], body["type"] as? String == "ready"
        else { return }
        pageReady = true
        send()
    }

    // yomuko: 주소 밖으로는 이동하지 않는다 (페이지 안 링크 등)
    func webView(
        _ webView: WKWebView,
        decidePolicyFor action: WKNavigationAction
    ) async -> WKNavigationActionPolicy {
        action.request.url?.scheme == BundleSchemeHandler.scheme ? .allow : .cancel
    }

    // 메모리 부족 등으로 웹 프로세스가 죽으면 다시 열고 결과를 다시 보낸다
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard !tornDown else { return }
        pageReady = false
        webView.load(URLRequest(url: BundleSchemeHandler.url("snapshot.html")))
    }

    private func send() {
        guard !tornDown, pageReady, let result else { return }
        switch result {
        case .success(let lines):
            let payload: [String: Any] = [
                "imageUrl": BundleSchemeHandler.url("__snapshot/\(snapshot.id.uuidString).png").absoluteString,
                "width": snapshot.image.width,
                "height": snapshot.image.height,
                "lines": lines.map(\.payload),
            ]
            webView.callAsyncJavaScript(
                "return await window.yomukoSnapshot.show(payload)",
                arguments: ["payload": payload], in: nil, in: .page
            ) { [weak self] outcome in
                let shown = (try? outcome.get()) as? Bool == true
                self?.onDelivered?(shown, lines)
            }
        case .failure:
            webView.callAsyncJavaScript(
                "window.yomukoSnapshot.fail(message)",
                arguments: ["message": "글자를 인식하지 못했습니다"], in: nil, in: .page
            ) { [weak self] _ in
                self?.onDelivered?(false, [])
            }
        }
    }
}

/// WKUserContentController는 메시지 처리기를 강하게 붙잡는다. 페이지는 약하게 가리켜 순환 참조를 끊는다
private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}
