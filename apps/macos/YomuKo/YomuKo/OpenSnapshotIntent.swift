import AppIntents

/// 단축어 동작 「YomuKo에서 보기」 (Mac). 단축어의 「스크린샷 찍기」 다음에 두고 키보드 단축키를 붙이면
/// iPhone과 같은 길로 지금 화면의 일본어를 읽는다 (YomuKo의 화면 기록 권한이 필요 없다).
/// iOS 파일(apps/ios/YomuKo/YomuKo/OpenSnapshotIntent.swift)과 따로 둔다: supportedContentTypes는 macOS 15부터라
/// Mac 최소 버전 14에서는 supportedTypeIdentifiers를 쓰고, 공유 파일에 #if를 두면 iOS의 App Intents 메타데이터
/// 추출이 실패한다. Mac 최소 버전이 15가 되면 합친다
struct OpenSnapshotIntent: AppIntent {
    static let title: LocalizedStringResource = "YomuKo에서 보기"
    static let description = IntentDescription("스크린샷이나 사진 속 일본어 단어에 마우스를 올려 YomuKo에서 읽습니다.")
    static let openAppWhenRun = true

    // 단축어에서 앞 동작(「스크린샷 찍기」)의 결과를 자동으로 받는다
    @Parameter(
        title: "이미지",
        supportedTypeIdentifiers: ["public.image"],
        inputConnectionBehavior: .connectToPreviousIntentResult
    )
    var image: IntentFile

    @MainActor
    func perform() async throws -> some IntentResult {
        try await ImageInput.open(data: image.data)
        return .result()
    }
}
