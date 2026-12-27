import Foundation
import UniformTypeIdentifiers
import WebKit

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
        // 확장 번들의 리소스 폴더: iOS는 .appex 바로 안, macOS는 Contents/Resources
        self.root = Bundle.main.builtInPlugInsURL
            .flatMap { Bundle(url: $0.appendingPathComponent("YomuKo Extension.appex", isDirectory: true)) }?
            .resourceURL?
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
