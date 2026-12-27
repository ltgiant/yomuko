import AppKit
import ImageIO
import UniformTypeIdentifiers

func runImageInputTests(outputDirectory: URL) async {
    let image = makeTestImage(width: 40, height: 20)
    let png = pngData(image)
    let fileManager = FileManager.default

    // PNG 데이터
    let board = privatePasteboard()
    board.setData(png, forType: .png)
    let input = try? await ImageInput.imageData(from: board)
    Harness.equal(input?.data, png, "PNG 데이터를 읽는다")
    Harness.equal(input?.pointsPerPixel, nil, "DPI가 72면 픽셀당 포인트를 모른다")
    Harness.check(ImageInput.mightContainImage(board), "PNG 데이터는 끌어다 놓기를 받는다")
    board.releaseGlobally()

    // 파일 주소가 (Finder가 함께 싣는) 아이콘 TIFF보다 먼저
    let imageFile = outputDirectory.appendingPathComponent("native-test-\(UUID().uuidString).png")
    try? png.write(to: imageFile)
    defer { try? fileManager.removeItem(at: imageFile) }
    let iconTIFF = pngData(makeTestImage(width: 8, height: 8)).tiffLike
    let fileBoard = privatePasteboard(item(fileURL: imageFile, [(.tiff, iconTIFF)]))
    Harness.equal(ImageInput.source(from: fileBoard), .file(imageFile), "파일 주소가 TIFF보다 먼저")
    Harness.equal((try? await ImageInput.imageData(from: fileBoard))?.data, png, "이미지 파일을 읽는다")
    fileBoard.releaseGlobally()

    // 이미지가 아닌 파일은 건너뛴다. Finder가 함께 싣는 파일 아이콘(TIFF)도 열지 않는다
    let textFile = outputDirectory.appendingPathComponent("native-test-\(UUID().uuidString).txt")
    try? Data("日本語".utf8).write(to: textFile)
    defer { try? fileManager.removeItem(at: textFile) }
    let pdfFile = outputDirectory.appendingPathComponent("native-test-\(UUID().uuidString).pdf")
    try? Data("%PDF-1.4\n%%EOF\n".utf8).write(to: pdfFile)
    defer { try? fileManager.removeItem(at: pdfFile) }
    let bare = privatePasteboard()
    bare.writeObjects([textFile as NSURL])
    Harness.check(await readsNothing(bare), "이미지가 아닌 파일은 무시")
    bare.releaseGlobally()
    for file in [textFile, pdfFile] {
        let icon = NSWorkspace.shared.icon(forFile: file.path).tiffRepresentation ?? iconTIFF
        let finder = privatePasteboard(item(fileURL: file, [(.tiff, icon)]))
        let name = file.pathExtension
        Harness.check(await readsNothing(finder), "\(name) 파일 + 아이콘 TIFF(Finder 복사)는 무시")
        Harness.check(!ImageInput.mightContainImage(finder), "\(name) 파일 + 아이콘 TIFF는 끌어다 놓기를 받지 않는다")
        finder.releaseGlobally()
    }
    let mixed = privatePasteboard(item(fileURL: textFile, [(.png, png)]))
    Harness.check(await readsNothing(mixed), "이미지가 아닌 파일에 붙은 PNG도 무시 (파일의 미리보기)")
    mixed.releaseGlobally()

    // 글만 있으면 nil
    let text = privatePasteboard()
    text.setString("勉強", forType: .string)
    Harness.check(await readsNothing(text), "글만 있으면 nil")
    Harness.check(!ImageInput.mightContainImage(text), "글만 있으면 끌어다 놓기를 받지 않는다")
    text.releaseGlobally()

    // 끌어다 놓기 종류는 판 읽기 종류와 같다 (jpeg·heic 데이터도 받는다)
    Harness.equal(ImageInput.draggedTypes, [.fileURL] + ImageInput.dataTypes, "끌어다 놓기 종류")
    Harness.check(ImageInput.draggedTypes.contains(NSPasteboard.PasteboardType(UTType.jpeg.identifier)), "jpeg 끌어다 놓기")

    // 64MB가 넘는 파일 (내용을 쓰지 않은 성긴 파일, 읽기 전에 크기로 거절)
    let bigFile = outputDirectory.appendingPathComponent("native-test-\(UUID().uuidString).png")
    fileManager.createFile(atPath: bigFile.path, contents: nil)
    if let handle = try? FileHandle(forWritingTo: bigFile) {
        try? handle.truncate(atOffset: UInt64(ImageInput.maxBytes + 1))
        try? handle.close()
    }
    defer { try? fileManager.removeItem(at: bigFile) }
    let big = privatePasteboard()
    big.writeObjects([bigFile as NSURL])
    Harness.equal(await thrownAsync { try await ImageInput.imageData(from: big) }, .tooLarge, "64MB가 넘는 파일")
    big.releaseGlobally()
    Harness.equal(thrown { try ImageInput.checked(Data(count: ImageInput.maxBytes + 1)) }, .tooLarge, "64MB가 넘는 데이터")

    // 12,000×9,000 머리말: 디코딩 없이 100MP 초과로 거절
    let header = pngHeader(width: 12000, height: 9000)
    Harness.equal(thrown { try ImageInput.checked(header) }, .tooLarge, "100MP 초과 데이터")
    let headerFile = outputDirectory.appendingPathComponent("native-test-\(UUID().uuidString).png")
    try? header.write(to: headerFile)
    defer { try? fileManager.removeItem(at: headerFile) }
    let huge = privatePasteboard()
    huge.writeObjects([headerFile as NSURL])
    Harness.equal(await thrownAsync { try await ImageInput.imageData(from: huge) }, .tooLarge, "100MP 초과 파일")
    huge.releaseGlobally()
    Harness.equal(thrown { try ImageInput.checked(Data("not an image".utf8)) }, .unreadable, "이미지가 아닌 데이터")

    // 크기를 알려 주지 않는 머리말은 디코딩하지 않고 거절 (ImageIO는 압축률이 말이 안 되는 PNG의 크기를 빼고 준다)
    let sizeless = pngHeader(width: 2000, height: 1000, idatBytes: 16)
    Harness.equal(thrown { try ImageInput.checked(sizeless) }, .unreadable, "크기를 모르는 이미지는 열지 않는다")

    // 파일 읽기와 머리말 확인(load, @concurrent)
    Harness.equal((try? await ImageInput.load(.file(imageFile)))?.data, png, "load: 파일")
    Harness.equal((try? await ImageInput.load(.data(png)))?.data, png, "load: 데이터")

    // DPI 144 → 0.5
    let retina = pngData(image, dpi: 144)
    Harness.equal((try? ImageInput.checked(retina))?.pointsPerPixel, 0.5, "144 DPI는 픽셀당 0.5pt")
}

/// 따로 만든 판 (일반 클립보드는 건드리지 않는다). 다 쓰면 releaseGlobally
func privatePasteboard(_ items: NSPasteboardItem...) -> NSPasteboard {
    let board = NSPasteboard(name: NSPasteboard.Name("dev.yomuko.nativetests.\(UUID().uuidString)"))
    board.clearContents()
    if !items.isEmpty { board.writeObjects(items) }
    return board
}

/// 파일 주소와 데이터를 함께 실은 항목 하나 (Finder에서 복사한 파일처럼)
func item(fileURL: URL, _ data: [(NSPasteboard.PasteboardType, Data)]) -> NSPasteboardItem {
    let item = NSPasteboardItem()
    item.setString(fileURL.absoluteString, forType: .fileURL)
    for (type, value) in data { item.setData(value, forType: type) }
    return item
}

/// 오류 없이 nil (이미지가 없음)
func readsNothing(_ board: NSPasteboard) async -> Bool {
    do {
        return try await ImageInput.imageData(from: board) == nil
    } catch {
        return false
    }
}

func thrown(_ body: () throws -> Any?) -> ImageInputError? {
    do {
        _ = try body()
        return nil
    } catch {
        return error as? ImageInputError
    }
}

func thrownAsync(_ body: () async throws -> Any?) async -> ImageInputError? {
    do {
        _ = try await body()
        return nil
    } catch {
        return error as? ImageInputError
    }
}

/// 색이 섞인 시험 이미지 (sRGB)
func makeTestImage(width: Int, height: Int) -> CGImage {
    let context = CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    context.setFillColor(CGColor(red: 0.9, green: 0.4, blue: 0.1, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    context.setFillColor(CGColor(red: 0.1, green: 0.3, blue: 0.9, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width / 2, height: height / 2))
    return context.makeImage()!
}

func pngData(_ image: CGImage, dpi: Double? = nil) -> Data {
    let data = NSMutableData()
    let destination = CGImageDestinationCreateWithData(data as CFMutableData, UTType.png.identifier as CFString, 1, nil)!
    let properties: [CFString: Any]? = dpi.map { [kCGImagePropertyDPIWidth: $0, kCGImagePropertyDPIHeight: $0] }
    CGImageDestinationAddImage(destination, image, properties as CFDictionary?)
    CGImageDestinationFinalize(destination)
    return data as Data
}

/// 머리말만 진짜인 PNG (서명 + IHDR + 0으로 채운 IDAT + IEND). 픽셀 데이터가 깨져 있어 디코딩하면 실패한다.
/// ImageIO는 압축률이 말이 안 되게 작은 파일의 크기를 알려 주지 않으므로 IDAT를 400KB 채운다
func pngHeader(width: UInt32, height: UInt32, idatBytes: Int = 400_000) -> Data {
    func chunk(_ type: String, _ body: [UInt8]) -> [UInt8] {
        let typed = Array(type.utf8) + body
        return bigEndian(UInt32(body.count)) + typed + bigEndian(crc32(typed))
    }
    let ihdr = bigEndian(width) + bigEndian(height) + [8, 2, 0, 0, 0]
    let filler = [0x78, 0x9C] + [UInt8](repeating: 0, count: idatBytes)
    let bytes: [UInt8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] + chunk("IHDR", ihdr) + chunk("IDAT", filler)
        + chunk("IEND", [])
    return Data(bytes)
}

private func bigEndian(_ value: UInt32) -> [UInt8] {
    [UInt8(value >> 24 & 0xFF), UInt8(value >> 16 & 0xFF), UInt8(value >> 8 & 0xFF), UInt8(value & 0xFF)]
}

private func crc32(_ bytes: [UInt8]) -> UInt32 {
    var crc: UInt32 = 0xFFFF_FFFF
    for byte in bytes {
        crc ^= UInt32(byte)
        for _ in 0..<8 { crc = crc & 1 != 0 ? (crc >> 1) ^ 0xEDB8_8320 : crc >> 1 }
    }
    return crc ^ 0xFFFF_FFFF
}

private extension Data {
    /// 파일 아이콘 대신 넣는 TIFF
    var tiffLike: Data { NSBitmapImageRep(data: self)?.tiffRepresentation ?? self }
}
