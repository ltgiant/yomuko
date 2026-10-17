import SafariServices

/// Safari 확장의 네이티브 쪽 (browser.runtime.sendNativeMessage). 지금은 이미지 속 글자 읽기만 한다.
final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {

    func beginRequest(with context: NSExtensionContext) {
        let request = context.inputItems.first as? NSExtensionItem
        let message = request?.userInfo?[SFExtensionMessageKey] as? [String: Any] ?? [:]
        nonisolated(unsafe) let context = context
        Task {
            let reply = await ImageOCR.respond(to: message)
            let response = NSExtensionItem()
            response.userInfo = [SFExtensionMessageKey: reply]
            context.completeRequest(returningItems: [response], completionHandler: nil)
        }
    }
}
