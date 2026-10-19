import SwiftUI
import WebKit

/// 스냅샷 화면: 확장 번들의 snapshot.html을 열고 스크린샷과 OCR 결과를 넘긴다.
/// 페이지·OCR·주소 제한은 Mac과 함께 쓰는 SnapshotPage가 맡고, 여기서는 SwiftUI에 붙이고 모양만 정한다.
struct SnapshotWebView: UIViewRepresentable {
    let snapshot: Snapshot

    func makeCoordinator() -> SnapshotPage { SnapshotPage(snapshot: snapshot) }

    func makeUIView(context: Context) -> WKWebView {
        let page = context.coordinator
        page.webView.isOpaque = false
        page.webView.backgroundColor = .black
        page.start()
        return page.webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    static func dismantleUIView(_ webView: WKWebView, coordinator: SnapshotPage) {
        coordinator.tearDown()
    }
}
