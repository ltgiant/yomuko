import AppIntents
import UniformTypeIdentifiers

/// 단축어 동작 「YomuKo에서 보기」. 단축어의 「스크린샷 찍기」 다음에 두고 백탭·동작 버튼에
/// 연결하면 지금 화면의 일본어를 바로 읽을 수 있다 (앱은 다른 앱 화면을 직접 찍을 수 없다).
struct OpenSnapshotIntent: AppIntent {
    static let title: LocalizedStringResource = "YomuKo에서 보기"
    static let description = IntentDescription("스크린샷이나 사진 속 일본어를 YomuKo에서 눌러 읽습니다.")
    static let openAppWhenRun = true

    // 단축어에서 앞 동작(「스크린샷 찍기」)의 결과를 자동으로 받는다
    @Parameter(
        title: "이미지",
        supportedContentTypes: [.image],
        inputConnectionBehavior: .connectToPreviousIntentResult
    )
    var image: IntentFile

    @MainActor
    func perform() async throws -> some IntentResult {
        try await SnapshotStore.shared.open(imageData: image.data)
        return .result()
    }
}
