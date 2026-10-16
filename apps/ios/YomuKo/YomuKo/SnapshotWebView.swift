import SwiftUI
import UniformTypeIdentifiers
import WebKit

/// 스냅샷 화면: 확장 번들의 snapshot.html을 열고 스크린샷과 OCR 결과를 넘긴다.
/// 사전·분석·탭 팝업은 Safari 확장과 같은 웹 코드를 쓴다. 페이지는 yomuko: 주소 밖으로 나갈 수 없다.
struct SnapshotWebView: UIViewRepresentable {
    let snapshot: Snapshot

    func makeCoordinator() -> Coordinator { Coordinator(snapshot: snapshot) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        // 캐시·저장소를 디스크에 남기지 않는다 (스냅샷은 메모리에서만 다룬다)
        configuration.websiteDataStore = .nonPersistent()
        configuration.setURLSchemeHandler(context.coordinator.files, forURLScheme: BundleSchemeHandler.scheme)
        configuration.userContentController.add(context.coordinator, name: "yomuko")
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.navigationDelegate = context.coordinator
        context.coordinator.webView = webView
        webView.load(URLRequest(url: BundleSchemeHandler.url("snapshot.html")))
        context.coordinator.startRecognition()
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        coordinator.cancel()
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "yomuko")
    }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        let snapshot: Snapshot
        let files: BundleSchemeHandler
        weak var webView: WKWebView?
        private var pageReady = false
        private var result: Result<[OcrLine], Error>?
        private var recognition: Task<Void, Never>?

        init(snapshot: Snapshot) {
            self.snapshot = snapshot
            self.files = BundleSchemeHandler(snapshot: snapshot)
        }

        func startRecognition() {
            let image = snapshot.image
            recognition = Task {
                do {
                    result = .success(try await TextRecognizer.recognizeJapanese(in: image))
                } catch is CancellationError {
                    return
                } catch {
                    result = .failure(error)
                }
                send()
            }
        }

        func cancel() {
            recognition?.cancel()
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
            pageReady = false
            webView.load(URLRequest(url: BundleSchemeHandler.url("snapshot.html")))
        }

        private func send() {
            guard pageReady, let result, let webView else { return }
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
                ) { _ in }
            case .failure:
                webView.callAsyncJavaScript(
                    "window.yomukoSnapshot.fail(message)",
                    arguments: ["message": "글자를 인식하지 못했습니다"], in: nil, in: .page
                ) { _ in }
            }
        }
    }
}

/// yomuko://app/<경로> → Safari 확장 번들 안의 웹 파일, yomuko://app/__snapshot/<id>.png → 지금 스크린샷.
/// 번들 밖 경로와 웹 파일이 아닌 확장자는 내주지 않는다.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "yomuko"
    private static let host = "app"
    private static let allowedExtensions: Set<String> = ["html", "js", "css", "json", "png", "svg", "woff2"]
    // 페이지는 번들 파일과 스크린샷만 쓴다 (네트워크 없음)
    private static let contentSecurityPolicy =
        "default-src yomuko:; img-src yomuko: data:; style-src yomuko: 'unsafe-inline'; base-uri 'none'; form-action 'none'"

    static func url(_ path: String) -> URL {
        URL(string: "\(scheme)://\(host)/\(path)")!
    }

    private let snapshot: Snapshot
    private let root: URL?

    init(snapshot: Snapshot) {
        self.snapshot = snapshot
        self.root = Bundle.main.builtInPlugInsURL?
            .appendingPathComponent("YomuKo Extension.appex", isDirectory: true)
            .standardizedFileURL
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == Self.host else {
            return fail(task, status: 400)
        }
        let path = String(url.path.drop(while: { $0 == "/" }))
        if path == "__snapshot/\(snapshot.id.uuidString).png" {
            return respond(task, url: url, data: snapshot.png, mime: "image/png")
        }
        guard let root else { return fail(task, status: 404) }
        let file = root.appendingPathComponent(path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"),
              Self.allowedExtensions.contains(file.pathExtension.lowercased()),
              let data = try? Data(contentsOf: file)
        else {
            return fail(task, status: 404)
        }
        let mime = file.pathExtension == "js"
            ? "text/javascript"
            : UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        respond(task, url: url, data: data, mime: mime)
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private func respond(_ task: WKURLSchemeTask, url: URL, data: Data, mime: String) {
        var headers = ["Content-Type": mime, "Content-Length": String(data.count)]
        if mime == "text/html" { headers["Content-Security-Policy"] = Self.contentSecurityPolicy }
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    private func fail(_ task: WKURLSchemeTask, status: Int) {
        let response = HTTPURLResponse(
            url: task.request.url ?? Self.url(""), statusCode: status, httpVersion: "HTTP/1.1", headerFields: nil
        )!
        task.didReceive(response)
        task.didFinish()
    }
}
