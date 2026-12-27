import CoreGraphics
import Foundation
import ImageIO

func runSnapshotPrepTests() async {
    // 1배 화면 조각은 두 배로
    let small = makeTestImage(width: 300, height: 100)
    let doubled = await SnapshotStore.prepare(small, upscale: 2)
    Harness.equal(doubled.map { [$0.image.width, $0.image.height] }, [600, 200], "1배는 두 배로 키운다")
    Harness.equal(doubled.flatMap { decodedSize($0.png) }, [600, 200], "PNG를 다시 읽어도 같은 크기")

    // 긴 쪽은 8192까지
    let wide = makeTestImage(width: 5000, height: 1000)
    let capped = await SnapshotStore.prepare(wide, upscale: 2)
    Harness.equal(capped.map { [$0.image.width, $0.image.height] }, [8192, 1638], "긴 쪽은 8192까지")
    Harness.equal(capped.flatMap { decodedSize($0.png) }, [8192, 1638], "줄인 PNG도 같은 크기")

    // Retina 조각은 그대로 (새 비트맵에 다시 그린다)
    let same = await SnapshotStore.prepare(small, upscale: 1)
    Harness.equal(same.map { [$0.image.width, $0.image.height] }, [300, 100], "upscale 1은 그대로")
    Harness.check(same.map { $0.image !== small } ?? false, "새 비트맵에 다시 그린다")

    // iOS와 같은 데이터 경로 (썸네일, 크기 그대로)
    let photo = await SnapshotStore.prepare(pngData(makeTestImage(width: 1000, height: 500)))
    Harness.equal(photo.map { [$0.image.width, $0.image.height] }, [1000, 500], "open(imageData:) 경로는 크기 그대로")
    let tall = await SnapshotStore.prepare(pngData(makeTestImage(width: 100, height: 9000)))
    Harness.equal(tall.map { max($0.image.width, $0.image.height) }, 8192, "데이터 경로도 긴 쪽 8192")

    // 스토어: 픽셀당 포인트는 다시 그린 이미지에 맞춘다
    let store = SnapshotStore.shared
    try? await store.open(image: small, anchor: CGRect(x: 10, y: 20, width: 300, height: 100), pointsPerPixel: 1)
    Harness.equal(store.current.map { [$0.image.width, $0.image.height] }, [600, 200], "찍은 1배 조각을 연다")
    Harness.equal(store.current?.pointsPerPixel, 0.5, "두 배로 키우면 픽셀당 0.5pt")
    Harness.equal(store.current?.anchor, CGRect(x: 10, y: 20, width: 300, height: 100), "고른 자리를 기억한다")
    // 작은 선택: 자리(anchor)가 이미지보다 크면 왼쪽 위에 두고 검게 채운다 (Retina 0.5pt/px, 키우지 않는다)
    let word = makeTestImage(width: 240, height: 60)
    try? await store.open(image: word, anchor: CGRect(x: 10, y: 20, width: 480, height: 400), pointsPerPixel: 0.5)
    Harness.equal(store.current.map { [$0.image.width, $0.image.height] }, [960, 800], "작은 선택은 자리 크기의 바탕에 그린다")
    Harness.equal(store.current?.pointsPerPixel, 0.5, "넓혀도 픽셀당 포인트는 그대로 (1:1)")
    if let padded = store.current?.image {
        let source = pixel(word, x: 5, y: 5) ?? (0, 0, 0)
        Harness.check(isNearlyColor(pixel(padded, x: 5, y: 5), source), "왼쪽 위는 찍은 이미지")
        Harness.check(isNearlyColor(pixel(padded, x: 5, y: 55), pixel(word, x: 5, y: 55) ?? (0, 0, 0)), "위아래가 뒤집히지 않는다")
        Harness.check(isNearlyColor(pixel(padded, x: 900, y: 700), (0, 0, 0)), "넓힌 곳은 검다")
        Harness.check(isNearlyColor(pixel(padded, x: 300, y: 5), (0, 0, 0)), "이미지 오른쪽도 검다")
    } else {
        Harness.check(false, "넓힌 이미지")
    }
    // 반올림 차이(1~2픽셀)로는 넓히지 않는다
    Harness.equal(
        SnapshotStore.canvasSize(image: word, anchor: CGRect(x: 0, y: 0, width: 120.5, height: 30.5), pointsPerPixel: 0.5),
        CGSize(width: 240, height: 60), "반올림 차이는 넓히지 않는다"
    )
    // 1배 화면의 큰 조각은 두 배로 키우지 않는다 (4K 화면 전체가 7680×4320이 되지 않게)
    let screen4K = makeTestImage(width: 3840, height: 2160)
    try? await store.open(image: screen4K, anchor: CGRect(x: 0, y: 0, width: 3840, height: 2160), pointsPerPixel: 1)
    Harness.equal(store.current.map { [$0.image.width, $0.image.height] }, [3840, 2160], "1배 4K 전체는 그대로")
    Harness.equal(store.current?.pointsPerPixel, 1, "키우지 않으면 픽셀당 1pt")
    try? await store.open(imageData: pngData(makeTestImage(width: 64, height: 32)), pointsPerPixel: 0.5)
    Harness.equal(store.current.map { [$0.image.width, $0.image.height] }, [64, 32], "이미지 데이터를 연다")
    Harness.equal(store.current?.anchor, nil, "이미지에는 자리가 없다")
    Harness.equal(store.current?.pointsPerPixel, 0.5, "DPI로 구한 픽셀당 포인트")
    let failed = (try? await store.open(imageData: Data("x".utf8))) == nil
    Harness.check(failed && store.errorMessage == "이미지를 열지 못했습니다", "이미지가 아니면 오류")
    store.close()
    Harness.check(store.current == nil, "닫으면 버린다")
}

func decodedSize(_ png: Data) -> [Int]? {
    guard let source = CGImageSourceCreateWithData(png as CFData, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
    else { return nil }
    return [image.width, image.height]
}

/// 이미지 한 점의 RGB (왼쪽 위 기준)
func pixel(_ image: CGImage, x: Int, y: Int) -> (Int, Int, Int)? {
    guard let context = CGContext(
        data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
        space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
    ) else { return nil }
    context.draw(image, in: CGRect(x: -x, y: -(image.height - 1 - y), width: image.width, height: image.height))
    guard let data = context.data?.assumingMemoryBound(to: UInt8.self) else { return nil }
    return (Int(data[0]), Int(data[1]), Int(data[2]))
}

func isNearlyColor(_ actual: (Int, Int, Int)?, _ expected: (Int, Int, Int)) -> Bool {
    guard let actual else { return false }
    return abs(actual.0 - expected.0) <= 8 && abs(actual.1 - expected.1) <= 8 && abs(actual.2 - expected.2) <= 8
}
