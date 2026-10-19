import CoreGraphics

/// 화면 영역 고르기·스냅샷 창 자리의 계산 (순수 함수, apps/macos/test-native.sh가 따로 컴파일한다).
/// 화면 좌표는 Cocoa(왼쪽 아래 기준, 포인트), 이미지 좌표는 왼쪽 위 기준 픽셀이다.
nonisolated enum SelectionGeometry {
    /// 이보다 작은 선택(그냥 클릭)은 취소로 본다 (포인트)
    static let minimumSide: CGFloat = 4
    /// 스냅샷 창 내용의 가장 작은 크기
    static let minimumContentSize = CGSize(width: 480, height: 320)
    /// 찍은 영역을 여는 창의 가장 작은 크기. 높이는 사전 카드(창 높이의 60%까지)에 뜻이 여럿 보이게 넉넉히 둔다
    static let minimumCaptureSize = CGSize(width: 480, height: 400)

    /// 화면 위 선택 영역(뷰 포인트)을 찍은 이미지의 픽셀 상자로 바꾼다.
    /// 배율은 축마다 이미지/뷰로 구한다 (Retina 2배·「공간 더 확보」 배율·1배 외장 모니터·정수가 아닌 비율).
    /// 바깥쪽으로 반올림하고(작은 쪽 내림, 큰 쪽 올림) y를 뒤집고 이미지 안으로 자른다. 남는 게 없으면 nil
    static func pixelRect(for selection: CGRect, viewSize: CGSize, imageSize: CGSize) -> CGRect? {
        guard viewSize.width > 0, viewSize.height > 0, imageSize.width > 0, imageSize.height > 0 else { return nil }
        let rect = selection.standardized
        let scaleX = imageSize.width / viewSize.width
        let scaleY = imageSize.height / viewSize.height
        let minX = (rect.minX * scaleX).rounded(.down)
        let maxX = (rect.maxX * scaleX).rounded(.up)
        let minY = ((viewSize.height - rect.maxY) * scaleY).rounded(.down)
        let maxY = ((viewSize.height - rect.minY) * scaleY).rounded(.up)
        let pixels = CGRect(x: minX, y: minY, width: maxX - minX, height: maxY - minY)
            .intersection(CGRect(origin: .zero, size: imageSize))
        guard !pixels.isNull, pixels.width >= 1, pixels.height >= 1 else { return nil }
        return pixels
    }

    /// 너무 작은 선택인지 (한 변이라도 minimumSide보다 작으면 취소)
    static func isTooSmall(_ selection: CGRect) -> Bool {
        let rect = selection.standardized
        return rect.width < minimumSide || rect.height < minimumSide
    }

    /// 작은 선택을 키우지 않고 1:1로 보이게 할 자리 (화면 좌표).
    /// 웹 화면은 이미지를 창 폭에 맞추므로, 창의 가장 작은 폭보다 좁은 선택(단어 하나, 세로쓰기 한 줄)은
    /// 그대로 두면 몇 배로 커져 흐려지고 글자가 원래 자리에서 벗어난다. 선택을 왼쪽 위에 두고 오른쪽·아래로
    /// 넓힌 자리를 돌려준다 (넓힌 곳은 SnapshotStore가 검게 채운다)
    static func paddedAnchor(selection: CGRect, minSize: CGSize = minimumCaptureSize) -> CGRect {
        let rect = selection.standardized
        let width = Swift.max(rect.width, minSize.width)
        let height = Swift.max(rect.height, minSize.height)
        return CGRect(x: rect.minX, y: rect.maxY - height, width: width, height: height)
    }

    /// 스냅샷 창을 열 화면을 고를 점. paddedAnchor는 선택을 오른쪽·아래로 넓히므로 그 가운데는 옆 모니터에
    /// 떨어질 수 있다. 넓혀도 그대로인 원래 선택의 왼쪽 위 구석 바로 안쪽 점을 쓴다 (선택은 minimumSide 이상)
    static func screenProbe(for anchor: CGRect) -> CGPoint {
        let rect = anchor.standardized
        return CGPoint(x: rect.minX + 1, y: rect.maxY - 1)
    }

    /// 찍은 자리에 여는 스냅샷 창의 내용 사각형 (화면 좌표).
    /// 웹 화면은 이미지를 창 폭에 맞추므로 높이는 늘어난 폭에 맞춘 이미지 높이로 정한다.
    /// 내용의 윗변·왼변을 선택 영역에 맞추고 visibleFrame 안으로 민다 (왼쪽·아래 보조 모니터는 음수 좌표다)
    static func captureContentRect(
        selection: CGRect,
        visibleFrame: CGRect,
        minSize: CGSize = minimumContentSize,
        titlebarHeight: CGFloat
    ) -> CGRect {
        let rect = selection.standardized
        let width = clamp(rect.width, min: minSize.width, max: visibleFrame.width)
        let displayedHeight = rect.width > 0 ? rect.height * width / rect.width : minSize.height
        let height = clamp(displayedHeight, min: minSize.height, max: visibleFrame.height - titlebarHeight)
        let left = clamp(rect.minX, min: visibleFrame.minX, max: visibleFrame.maxX - width)
        let top = clamp(rect.maxY, min: visibleFrame.minY + height, max: visibleFrame.maxY - titlebarHeight)
        return CGRect(x: left, y: top - height, width: width, height: height)
    }

    /// 파일·붙여넣기·단축어로 연 이미지의 창 내용 사각형: 원래 포인트 크기로, 화면의 90%까지, 가운데에
    static func importContentRect(
        pixelSize: CGSize,
        pointsPerPixel: Double?,
        backingScale: CGFloat,
        visibleFrame: CGRect,
        minSize: CGSize = minimumContentSize
    ) -> CGRect {
        let perPixel = pointsPerPixel.map { CGFloat($0) } ?? 1 / max(backingScale, 1)
        let aspect = pixelSize.width > 0 ? pixelSize.height / pixelSize.width : 1
        let width = clamp(pixelSize.width * perPixel, min: minSize.width, max: visibleFrame.width * 0.9)
        let height = clamp(width * aspect, min: minSize.height, max: visibleFrame.height * 0.9)
        return CGRect(
            x: (visibleFrame.midX - width / 2).rounded(),
            y: (visibleFrame.midY - height / 2).rounded(),
            width: width.rounded(),
            height: height.rounded()
        )
    }

    /// min이 max보다 크면 max (작은 화면에서는 화면에 맞추는 쪽을 따른다)
    static func clamp(_ value: CGFloat, min lower: CGFloat, max upper: CGFloat) -> CGFloat {
        Swift.min(Swift.max(value, lower), upper)
    }
}
