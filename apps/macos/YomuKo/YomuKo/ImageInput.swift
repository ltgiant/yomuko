import AppKit
import ImageIO
import UniformTypeIdentifiers

/// 판·파일에서 꺼낸 이미지 (아직 디코딩하지 않은 데이터)
nonisolated struct ImageInputData: Equatable, Sendable {
    let data: Data
    /// 이미지에 적힌 DPI로 구한 픽셀당 포인트 (72보다 클 때만, 예: 144 DPI → 0.5)
    let pointsPerPixel: Double?
}

/// 판에서 찾은 이미지 (아직 읽지 않았다). 판은 주 스레드에서만 읽고, 파일 읽기와 머리말 확인은 load가 밖에서 한다
nonisolated enum ImageInputSource: Equatable, Sendable {
    /// 이미지 파일 (샌드박스가 허락한 주소)
    case file(URL)
    /// 판에 실린 이미지 데이터
    case data(Data)
}

/// 이미지를 받지 못한 까닭
nonisolated enum ImageInputError: Error, Equatable, Sendable, CustomLocalizedStringResourceConvertible {
    case noImage
    case tooLarge
    case unreadable

    var message: String {
        switch self {
        case .noImage: "클립보드에 이미지가 없습니다"
        case .tooLarge: "이미지가 너무 큽니다"
        case .unreadable: "이미지를 열지 못했습니다"
        }
    }

    var localizedStringResource: LocalizedStringResource { LocalizedStringResource(stringLiteral: message) }
}

/// 권한 없이 이미지를 여는 길: 붙여넣기(⌘V)·끌어다 놓기·이미지 열기(⌘O)·단축어.
/// 판을 읽는 규칙은 붙여넣기와 끌어다 놓기가 함께 쓴다
enum ImageInput {
    /// 파일·데이터 크기 한도
    nonisolated static let maxBytes = 64 * 1024 * 1024
    /// 픽셀 수 한도 (디코딩하기 전에 머리말로 확인한다)
    nonisolated static let maxPixels = 100_000_000

    /// 받을 수 없는 이미지가 왔을 때 (홈 창을 앞으로 가져온다). 앱이 정한다
    static var presentError: (() -> Void)?

    /// 판에서 읽는 이미지 데이터 종류
    static let dataTypes: [NSPasteboard.PasteboardType] = [
        .png, .tiff, NSPasteboard.PasteboardType(UTType.jpeg.identifier), NSPasteboard.PasteboardType(UTType.heic.identifier),
    ]

    /// 홈 창·스냅샷 창이 끌어다 놓기로 받는 종류 (판 읽기 규칙과 같은 목록)
    static let draggedTypes: [NSPasteboard.PasteboardType] = [.fileURL] + dataTypes

    private static let imageFileOptions: [NSPasteboard.ReadingOptionKey: Any] = [
        .urlReadingFileURLsOnly: true,
        .urlReadingContentsConformToTypes: [UTType.image.identifier],
    ]
    private static let fileOptions: [NSPasteboard.ReadingOptionKey: Any] = [.urlReadingFileURLsOnly: true]

    // MARK: 판 읽기

    /// 판에서 이미지를 찾는다 (읽지는 않는다). 이미지 파일 주소를 먼저 본다.
    /// 파일 주소가 있는데 이미지 파일이 하나도 없으면 nil: Finder에서 복사하거나 끌어온 PDF·글 파일은
    /// 파일 아이콘을 TIFF로 함께 싣는데, 그 아이콘을 스냅샷으로 열지 않는다. 파일 주소가 없을 때만
    /// png·tiff·jpeg·heic 데이터를 본다
    static func source(from pasteboard: NSPasteboard) -> ImageInputSource? {
        if let url = (pasteboard.readObjects(forClasses: [NSURL.self], options: imageFileOptions) as? [URL])?.first {
            return .file(url)
        }
        if pasteboard.canReadObject(forClasses: [NSURL.self], options: fileOptions) { return nil }
        for type in dataTypes {
            if let data = pasteboard.data(forType: type) { return .data(data) }
        }
        return nil
    }

    /// 판에서 이미지를 꺼낸다 (찾기 + 읽기). 이미지가 없으면 nil
    static func imageData(from pasteboard: NSPasteboard) async throws(ImageInputError) -> ImageInputData? {
        guard let source = source(from: pasteboard) else { return nil }
        return try await load(source)
    }

    /// 끌어다 놓기 판에 이미지가 있을 것 같은지 (종류만 본다. 규칙은 source(from:)와 같다)
    static func mightContainImage(_ pasteboard: NSPasteboard) -> Bool {
        if pasteboard.canReadObject(forClasses: [NSURL.self], options: imageFileOptions) { return true }
        if pasteboard.canReadObject(forClasses: [NSURL.self], options: fileOptions) { return false }
        return pasteboard.availableType(from: dataTypes) != nil
    }

    /// 파일을 읽고 크기를 확인한다. 주 스레드 밖에서 돈다 (느린 디스크·64MB 파일에서 화면이 멈추지 않게)
    @concurrent
    nonisolated static func load(_ source: ImageInputSource) async throws(ImageInputError) -> ImageInputData {
        switch source {
        case .file(let url): try read(fileAt: url)
        case .data(let data): try checked(data)
        }
    }

    /// 이미지 파일을 읽는다 (샌드박스가 허락한 파일: 열기 패널·끌어다 놓기·붙여넣기)
    nonisolated static func read(fileAt url: URL) throws(ImageInputError) -> ImageInputData {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        if let size = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize, size > maxBytes {
            throw .tooLarge
        }
        guard let data = try? Data(contentsOf: url) else { throw .unreadable }
        return try checked(data)
    }

    /// 크기 한도를 확인하고 DPI를 읽는다 (픽셀 수는 머리말만 읽고 디코딩하지 않는다).
    /// 머리말에 크기가 없으면 열지 않는다 (크기를 모르는 채로 디코딩하면 한도를 지킬 수 없다)
    nonisolated static func checked(_ data: Data) throws(ImageInputError) -> ImageInputData {
        guard data.count <= maxBytes else { throw .tooLarge }
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        else { throw .unreadable }
        let width = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.doubleValue ?? 0
        let height = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.doubleValue ?? 0
        guard width > 0, height > 0 else { throw .unreadable }
        guard width * height <= Double(maxPixels) else { throw .tooLarge }
        let dpi = (properties[kCGImagePropertyDPIWidth] as? NSNumber)?.doubleValue ?? 72
        return ImageInputData(data: data, pointsPerPixel: dpi > 72 ? 72 / dpi : nil)
    }

    // MARK: 여는 길

    /// 붙여넣기(⌘V). 일반 클립보드를 읽는 유일한 곳이고 paste:에서만 부른다
    /// (메뉴 확인 단계에서는 판을 건드리지 않는다: macOS 15.4+ 붙여넣기 개인정보 보호)
    static func pasteFromGeneralPasteboard() {
        guard let source = source(from: NSPasteboard.general) else { return report(.noImage) }
        open(source)
    }

    /// 이미지 열기(⌘O): 이미지 파일 하나를 고른다
    static func runOpenPanel() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image]
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.prompt = "열기"
        NSApp.activate()
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            open(.file(url))
        }
    }

    /// 끌어다 놓은 이미지를 연다. 판에 이미지가 없으면 false (받을 수 없는 이미지는 홈 창에 까닭을 보인다)
    static func openDropped(_ pasteboard: NSPasteboard) -> Bool {
        guard let source = source(from: pasteboard) else { return false }
        open(source)
        return true
    }

    /// 찾은 이미지를 읽어 스냅샷 창으로 연다
    static func open(_ source: ImageInputSource) {
        Task {
            let input: ImageInputData
            do throws(ImageInputError) {
                input = try await load(source)
            } catch {
                return report(error)
            }
            do {
                try await SnapshotStore.shared.open(imageData: input.data, pointsPerPixel: input.pointsPerPixel)
            } catch {
                presentError?() // 오류 문구는 SnapshotStore가 이미 넣었다
            }
        }
    }

    /// 단축어 「YomuKo에서 보기」: 크기를 확인하고 연다. 오류는 단축어에도 보인다
    static func open(data: Data) async throws {
        let input: ImageInputData
        do throws(ImageInputError) {
            input = try await load(.data(data))
        } catch {
            SnapshotStore.shared.errorMessage = error.message
            throw error
        }
        try await SnapshotStore.shared.open(imageData: input.data, pointsPerPixel: input.pointsPerPixel)
    }

    private static func report(_ error: ImageInputError) {
        SnapshotStore.shared.errorMessage = error.message
        presentError?()
    }
}
