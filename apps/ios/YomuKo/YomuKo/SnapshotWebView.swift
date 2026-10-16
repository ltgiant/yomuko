import SwiftUI
import UniformTypeIdentifiers
import WebKit

/// 스냅샷 화면: 확장 번들의 snapshot.html을 열고 스크린샷과 OCR 결과를 넘긴다.
/// 사전·분석·탭 팝업은 Safari 확장과 같은 웹 코드를 쓴다.
struct SnapshotWebView: UIViewRepresentable {
    let snapshot: Snapshot

    func makeCoordinator() -> Coordinator { Coordinator(snapshot: snapshot) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(context.coordinator.files, forURLScheme: BundleSchemeHandler.scheme)
        configuration.userContentController.add(context.coordinator, name: "yomuko")
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.isOpaque = false
        webView.backgroundColor = .black
        context.coordinator.webView = webView
        webView.load(URLRequest(url: BundleSchemeHandler.url("snapshot.html")))
        context.coordinator.startRecognition()
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "yomuko")
    }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler {
        let snapshot: Snapshot
        let files: BundleSchemeHandler
        weak var webView: WKWebView?
        private var pageReady = false
        private var lines: [OcrLine]?

        init(snapshot: Snapshot) {
            self.snapshot = snapshot
            self.files = BundleSchemeHandler(snapshot: snapshot)
        }

        func startRecognition() {
            guard let image = snapshot.image.cgImage else {
                lines = []
                return
            }
            Task {
                let found = (try? await TextRecognizer.recognizeJapanese(in: image)) ?? []
                lines = found
                sendIfReady()
            }
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any], body["type"] as? String == "ready" else { return }
            pageReady = true
            sendIfReady()
        }

        private func sendIfReady() {
            guard pageReady, let lines, let webView, let image = snapshot.image.cgImage else { return }
            let payload: [String: Any] = [
                "imageUrl": BundleSchemeHandler.url("__snapshot/\(snapshot.id.uuidString).png").absoluteString,
                "width": image.width,
                "height": image.height,
                "lines": lines.map { ["text": $0.text, "x": $0.x, "y": $0.y, "width": $0.width, "height": $0.height] },
            ]
            webView.callAsyncJavaScript(
                "return await window.yomukoSnapshot.show(payload)",
                arguments: ["payload": payload],
                in: nil,
                in: .page
            ) { _ in }
        }
    }
}

/// yomuko://app/<경로> → Safari 확장 번들 안의 파일, yomuko://app/__snapshot/... → 지금 스크린샷.
/// 번들 밖 경로는 내주지 않는다.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "yomuko"
    private static let host = "app"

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
        if path.hasPrefix("__snapshot/") {
            return respond(task, url: url, data: snapshot.png, mime: "image/png")
        }
        guard let root else { return fail(task, status: 404) }
        let file = root.appendingPathComponent(path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            return fail(task, status: 404)
        }
        let mime = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        respond(task, url: url, data: data, mime: file.pathExtension == "js" ? "text/javascript" : mime)
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private func respond(_ task: WKURLSchemeTask, url: URL, data: Data, mime: String) {
        let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": mime, "Content-Length": String(data.count)]
        )!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    private func fail(_ task: WKURLSchemeTask, status: Int) {
        let response = HTTPURLResponse(
            url: task.request.url ?? Self.url(""),
            statusCode: status,
            httpVersion: "HTTP/1.1",
            headerFields: nil
        )!
        task.didReceive(response)
        task.didFinish()
    }
}
