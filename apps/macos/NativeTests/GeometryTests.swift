import CoreGraphics

func runGeometryTests() {
    typealias G = SelectionGeometry
    let retinaView = CGSize(width: 1512, height: 982)
    let retinaImage = CGSize(width: 3024, height: 1964)

    // 픽셀 상자
    Harness.equal(
        G.pixelRect(for: CGRect(x: 100, y: 800, width: 200, height: 50), viewSize: retinaView, imageSize: retinaImage),
        CGRect(x: 200, y: 264, width: 400, height: 100), "Retina 2배"
    )
    Harness.equal(
        G.pixelRect(
            for: CGRect(x: 10.4, y: 20.6, width: 100.2, height: 50.1),
            viewSize: CGSize(width: 1920, height: 1080), imageSize: CGSize(width: 1920, height: 1080)
        ),
        CGRect(x: 10, y: 1009, width: 101, height: 51), "1배 바깥쪽 반올림"
    )
    Harness.equal(
        G.pixelRect(
            for: CGRect(x: 10, y: 10, width: 101, height: 51),
            viewSize: CGSize(width: 1000, height: 500), imageSize: CGSize(width: 1500, height: 750)
        ),
        CGRect(x: 15, y: 658, width: 152, height: 77), "정수가 아닌 비율"
    )
    Harness.equal(
        G.pixelRect(
            for: CGRect(x: 100, y: 100, width: 300, height: 200),
            viewSize: CGSize(width: 1710, height: 1112), imageSize: CGSize(width: 3420, height: 2224)
        ),
        CGRect(x: 200, y: 1624, width: 600, height: 400), "「공간 더 확보」 배율(2배)"
    )
    Harness.equal(
        G.pixelRect(for: CGRect(x: 300, y: 850, width: -200, height: -50), viewSize: retinaView, imageSize: retinaImage),
        G.pixelRect(for: CGRect(x: 100, y: 800, width: 200, height: 50), viewSize: retinaView, imageSize: retinaImage),
        "거꾸로 끈 선택"
    )
    Harness.equal(
        G.pixelRect(for: CGRect(x: -50, y: 900, width: 100, height: 100), viewSize: retinaView, imageSize: retinaImage),
        CGRect(x: 0, y: 0, width: 100, height: 164), "화면 밖으로 걸친 선택은 자른다"
    )
    Harness.check(
        G.pixelRect(for: CGRect(x: 2000, y: 100, width: 50, height: 50), viewSize: retinaView, imageSize: retinaImage) == nil,
        "화면 밖 선택은 nil"
    )
    Harness.check(G.isTooSmall(CGRect(x: 0, y: 0, width: 3, height: 100)), "폭 3pt는 취소")
    Harness.check(G.isTooSmall(CGRect(x: 0, y: 0, width: 100, height: 3.9)), "높이 3.9pt는 취소")
    Harness.check(!G.isTooSmall(CGRect(x: 0, y: 0, width: 4, height: 4)), "4pt는 받는다")

    // 찍은 자리에 여는 창
    let visible = CGRect(x: 0, y: 0, width: 1512, height: 944)
    Harness.equal(
        G.captureContentRect(selection: CGRect(x: 100, y: 500, width: 200, height: 50), visibleFrame: visible, titlebarHeight: 28),
        CGRect(x: 100, y: 230, width: 480, height: 320), "가장 작은 크기 480×320, 윗변 맞춤"
    )
    Harness.equal(
        G.captureContentRect(selection: CGRect(x: 300, y: 200, width: 800, height: 400), visibleFrame: visible, titlebarHeight: 28),
        CGRect(x: 300, y: 200, width: 800, height: 400), "선택과 같은 자리"
    )
    Harness.equal(
        G.captureContentRect(selection: CGRect(x: 100, y: 400, width: 300, height: 300), visibleFrame: visible, titlebarHeight: 28),
        CGRect(x: 100, y: 220, width: 480, height: 480), "폭을 늘이면 이미지 높이도 늘어난다"
    )
    Harness.equal(
        G.captureContentRect(selection: CGRect(x: 1400, y: 900, width: 300, height: 200), visibleFrame: visible, titlebarHeight: 28),
        CGRect(x: 1032, y: 596, width: 480, height: 320), "visibleFrame 안으로 민다"
    )
    Harness.equal(
        G.captureContentRect(
            selection: CGRect(x: -1800, y: 500, width: 600, height: 400),
            visibleFrame: CGRect(x: -1920, y: 0, width: 1920, height: 1055), titlebarHeight: 28
        ),
        CGRect(x: -1800, y: 500, width: 600, height: 400), "왼쪽 보조 모니터(음수 x)"
    )

    // 작은 선택은 키우지 않고 검게 넓힌다 (선택을 왼쪽 위에 둔다)
    Harness.equal(
        G.paddedAnchor(selection: CGRect(x: 100, y: 500, width: 120, height: 30)),
        CGRect(x: 100, y: 130, width: 480, height: 400), "단어 하나: 480×400으로 넓히고 윗변·왼변 그대로"
    )
    Harness.equal(
        G.paddedAnchor(selection: CGRect(x: 900, y: 100, width: 60, height: 700)),
        CGRect(x: 900, y: 100, width: 480, height: 700), "세로쓰기 한 줄: 폭만 넓힌다"
    )
    Harness.equal(
        G.paddedAnchor(selection: CGRect(x: 300, y: 200, width: 800, height: 400)),
        CGRect(x: 300, y: 200, width: 800, height: 400), "큰 선택은 그대로"
    )
    Harness.equal(
        G.paddedAnchor(selection: CGRect(x: 220, y: 530, width: -120, height: -30)),
        CGRect(x: 100, y: 130, width: 480, height: 400), "거꾸로 끈 선택도 같다"
    )
    // 넓힌 자리는 창 자리 계산에서 1:1로 남는다 (최소 크기에 걸리지 않는다)
    let padded = G.paddedAnchor(selection: CGRect(x: 100, y: 500, width: 120, height: 30))
    Harness.equal(
        G.captureContentRect(selection: padded, visibleFrame: visible, titlebarHeight: 28), padded, "넓힌 자리에 그대로 연다"
    )

    // 파일·붙여넣기로 연 이미지
    Harness.equal(
        G.importContentRect(
            pixelSize: CGSize(width: 1600, height: 1000), pointsPerPixel: 0.5, backingScale: 2, visibleFrame: visible
        ),
        CGRect(x: 356, y: 222, width: 800, height: 500), "144 DPI Retina PNG는 포인트 크기로"
    )
    Harness.equal(
        G.importContentRect(
            pixelSize: CGSize(width: 1600, height: 1000), pointsPerPixel: nil, backingScale: 2, visibleFrame: visible
        ),
        CGRect(x: 356, y: 222, width: 800, height: 500), "DPI가 없으면 화면 배율로"
    )
    let huge = G.importContentRect(
        pixelSize: CGSize(width: 10000, height: 8000), pointsPerPixel: nil, backingScale: 2, visibleFrame: visible
    )
    Harness.check(huge.width <= (visible.width * 0.9).rounded() && huge.height <= (visible.height * 0.9).rounded(), "큰 이미지는 화면의 90%까지")
    Harness.check(visible.contains(huge), "큰 이미지도 화면 안")

    runGeometryEdgeTests()
}

/// 여러 모니터·배율·뒤집힌 y 좌표의 가장자리 경우
func runGeometryEdgeTests() {
    typealias G = SelectionGeometry
    let retinaView = CGSize(width: 1512, height: 982)
    let retinaImage = CGSize(width: 3024, height: 1964)

    // 뒤집힌 y: 화면 아래 끝은 이미지 맨 아래, 위 끝은 이미지 맨 위
    Harness.equal(
        G.pixelRect(for: CGRect(x: 0, y: 0, width: 100, height: 10), viewSize: retinaView, imageSize: retinaImage),
        CGRect(x: 0, y: 1944, width: 200, height: 20), "아래 끝 선택은 이미지 맨 아래"
    )
    Harness.equal(
        G.pixelRect(for: CGRect(x: 0, y: 972, width: 100, height: 10), viewSize: retinaView, imageSize: retinaImage),
        CGRect(x: 0, y: 0, width: 200, height: 20), "위 끝 선택은 이미지 맨 위"
    )
    Harness.equal(
        G.pixelRect(for: CGRect(x: 10, y: 950, width: 100, height: 100), viewSize: retinaView, imageSize: retinaImage),
        CGRect(x: 20, y: 0, width: 200, height: 64), "위로 걸친 선택은 위에서 자른다"
    )
    Harness.equal(
        G.pixelRect(for: CGRect(x: 1462, y: -20, width: 100, height: 40), viewSize: retinaView, imageSize: retinaImage),
        CGRect(x: 2924, y: 1924, width: 100, height: 40), "오른쪽 아래로 걸친 선택"
    )
    Harness.equal(
        G.pixelRect(for: CGRect(origin: .zero, size: retinaView), viewSize: retinaView, imageSize: retinaImage),
        CGRect(origin: .zero, size: retinaImage), "화면 전체"
    )
    // 축마다 다른 배율 (이미지/뷰를 축마다 구한다)
    Harness.equal(
        G.pixelRect(
            for: CGRect(x: 100, y: 100, width: 100, height: 100),
            viewSize: CGSize(width: 1000, height: 500), imageSize: CGSize(width: 2000, height: 1500)
        ),
        CGRect(x: 200, y: 900, width: 200, height: 300), "가로 2배·세로 3배"
    )
    // RegionPicker와 같은 순서: 포인트에서 integral → 픽셀
    Harness.equal(
        G.pixelRect(
            for: CGRect(x: 10.3, y: 20.7, width: 50.2, height: 30.1).integral, viewSize: retinaView, imageSize: retinaImage
        ),
        CGRect(x: 20, y: 1862, width: 102, height: 62), "integral 뒤 Retina"
    )
    // 1배 외장 모니터 (보조 모니터의 뷰 좌표는 그 화면 기준이라 원점과 무관)
    Harness.equal(
        G.pixelRect(
            for: CGRect(x: 1800, y: 1000, width: 120, height: 80),
            viewSize: CGSize(width: 1920, height: 1080), imageSize: CGSize(width: 1920, height: 1080)
        ),
        CGRect(x: 1800, y: 0, width: 120, height: 80), "1배 외장 모니터 오른쪽 위 구석"
    )
    // 「공간 더 확보」 4K 27인치 (3008×1692pt, 6016×3384px)
    Harness.equal(
        G.pixelRect(
            for: CGRect(x: 0.25, y: 0.25, width: 10, height: 10),
            viewSize: CGSize(width: 3008, height: 1692), imageSize: CGSize(width: 6016, height: 3384)
        ),
        CGRect(x: 0, y: 3363, width: 21, height: 21), "배율 해상도 4분의 1 포인트는 바깥쪽으로"
    )
    Harness.check(
        G.pixelRect(for: CGRect(x: 10, y: 10, width: 0, height: 0), viewSize: retinaView, imageSize: retinaImage) == nil,
        "넓이가 0이면 nil"
    )

    // 찍은 자리 창: 여러 모니터
    Harness.equal(
        G.captureContentRect(
            selection: CGRect(x: 100, y: 1500, width: 600, height: 400),
            visibleFrame: CGRect(x: -200, y: 982, width: 2560, height: 1415), titlebarHeight: 28
        ),
        CGRect(x: 100, y: 1500, width: 600, height: 400), "위쪽 보조 모니터"
    )
    Harness.equal(
        G.captureContentRect(
            selection: CGRect(x: 50, y: -500, width: 600, height: 400),
            visibleFrame: CGRect(x: 0, y: -1080, width: 1920, height: 1055), titlebarHeight: 28
        ),
        CGRect(x: 50, y: -500, width: 600, height: 400), "아래쪽 보조 모니터(음수 y)"
    )
    Harness.equal(
        G.captureContentRect(
            selection: CGRect(x: 50, y: -410, width: 600, height: 400),
            visibleFrame: CGRect(x: 0, y: -1080, width: 1920, height: 1055), titlebarHeight: 28
        ),
        CGRect(x: 50, y: -453, width: 600, height: 400), "아래쪽 모니터 위 끝: 제목 막대가 그 화면 안에 남는다"
    )
    Harness.equal(
        G.captureContentRect(
            selection: CGRect(x: 3300, y: 100, width: 200, height: 100),
            visibleFrame: CGRect(x: 1512, y: 0, width: 1920, height: 1055), titlebarHeight: 28
        ),
        CGRect(x: 2952, y: 0, width: 480, height: 320), "오른쪽 보조 모니터 오른쪽 끝"
    )
    let full = G.captureContentRect(
        selection: CGRect(x: 0, y: 0, width: 1512, height: 982),
        visibleFrame: CGRect(x: 0, y: 0, width: 1512, height: 944), titlebarHeight: 28
    )
    Harness.equal(full, CGRect(x: 0, y: 0, width: 1512, height: 916), "화면 전체 선택: 제목 막대까지 visibleFrame 안")
    Harness.check(full.maxY + 28 <= 944, "제목 막대가 메뉴 막대 아래")

    // 가져온 이미지: 왼쪽 보조 모니터 가운데, 1배 모니터
    Harness.equal(
        G.importContentRect(
            pixelSize: CGSize(width: 1600, height: 1000), pointsPerPixel: 0.5, backingScale: 2,
            visibleFrame: CGRect(x: -1920, y: 0, width: 1920, height: 1055)
        ),
        CGRect(x: -1360, y: 278, width: 800, height: 500), "왼쪽 보조 모니터 가운데"
    )
    Harness.equal(
        G.importContentRect(
            pixelSize: CGSize(width: 1000, height: 600), pointsPerPixel: nil, backingScale: 1,
            visibleFrame: CGRect(x: 0, y: 0, width: 1920, height: 1055)
        ),
        CGRect(x: 460, y: 228, width: 1000, height: 600), "1배 모니터는 픽셀 = 포인트"
    )

    // 왼쪽 아래 보조 모니터(x·y 모두 음수): 작은 선택을 넓혀도 윗변·왼변이 그대로이고 그 화면 안에 연다
    let lowerLeft = CGRect(x: -1920, y: -1080, width: 1920, height: 1055)
    let paddedLowerLeft = G.paddedAnchor(selection: CGRect(x: -1800, y: -500, width: 100, height: 30))
    Harness.equal(paddedLowerLeft, CGRect(x: -1800, y: -870, width: 480, height: 400), "음수 좌표에서도 윗변·왼변 그대로")
    Harness.equal(
        G.captureContentRect(selection: paddedLowerLeft, visibleFrame: lowerLeft, titlebarHeight: 28),
        paddedLowerLeft, "음수 좌표 화면에서 넓힌 자리에 그대로"
    )
    // 선택 화면(패널)의 뷰 좌표는 그 화면 기준이다: 1배 외장 모니터의 왼쪽 위 구석은 이미지 (0,0)
    Harness.equal(
        G.pixelRect(
            for: CGRect(x: 0, y: 1430, width: 50, height: 10),
            viewSize: CGSize(width: 2560, height: 1440), imageSize: CGSize(width: 2560, height: 1440)
        ),
        CGRect(x: 0, y: 0, width: 50, height: 10), "1배 외장 모니터 왼쪽 위 구석"
    )

    // 창을 열 화면: 넓힌 자리의 가운데가 옆 모니터로 넘어가도 원래 선택이 있는 화면을 고른다
    let builtIn = CGRect(x: 0, y: 0, width: 1512, height: 982)
    let rightDisplay = CGRect(x: 1512, y: 0, width: 1920, height: 1080)
    let belowDisplay = CGRect(x: 0, y: -1080, width: 1920, height: 1080)
    let nearRight = G.paddedAnchor(selection: CGRect(x: 1300, y: 500, width: 100, height: 30))
    Harness.check(rightDisplay.contains(CGPoint(x: nearRight.midX, y: nearRight.midY)), "넓힌 자리의 가운데는 오른쪽 모니터 (고치기 전 원인)")
    Harness.check(builtIn.contains(G.screenProbe(for: nearRight)), "오른쪽 가장자리 근처 선택은 내장 화면에 연다")
    let nearBottom = G.paddedAnchor(selection: CGRect(x: 200, y: 40, width: 120, height: 30))
    Harness.check(belowDisplay.contains(CGPoint(x: nearBottom.midX, y: nearBottom.midY)), "넓힌 자리의 가운데는 아래 모니터 (고치기 전 원인)")
    Harness.check(builtIn.contains(G.screenProbe(for: nearBottom)), "아래 가장자리 근처 선택은 내장 화면에 연다")
    Harness.check(
        lowerLeft.contains(G.screenProbe(for: paddedLowerLeft)), "음수 좌표 화면의 선택은 그 화면에 연다"
    )
}
