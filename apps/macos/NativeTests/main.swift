import Foundation

// Mac 앱 스냅샷 모드 네이티브 테스트 (apps/macos/test-native.sh가 앱 소스 몇 개와 함께 컴파일한다).
// 앱을 실행하지 않고 화면 기록 권한·일반 클립보드도 쓰지 않는다. 임시 파일은 출력 폴더에만 두고 지운다
let outputDirectory = URL(
    fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : NSTemporaryDirectory(),
    isDirectory: true
)

runGeometryTests()
runHotKeyTests()
runScreenAccessTests()
await runImageInputTests(outputDirectory: outputDirectory)
await runSnapshotPrepTests()
await runOCRTests()
Harness.finish()

/// 아주 작은 검사 도구 (XCTest 없이 swiftc만으로 돈다)
enum Harness {
    private(set) static var checks = 0
    private(set) static var failures: [String] = []

    static func check(_ condition: Bool, _ name: String, file: StaticString = #fileID, line: UInt = #line) {
        checks += 1
        guard !condition else { return }
        failures.append(name)
        print("FAIL \(name) (\(file):\(line))")
    }

    static func equal<T: Equatable>(
        _ actual: T, _ expected: T, _ name: String, file: StaticString = #fileID, line: UInt = #line
    ) {
        check(actual == expected, "\(name): \(actual) ≠ \(expected)", file: file, line: line)
    }

    static func finish() -> Never {
        if failures.isEmpty {
            print("ALL PASS (\(checks) checks)")
            exit(0)
        }
        print("\(failures.count) FAILED of \(checks) checks")
        exit(1)
    }
}
