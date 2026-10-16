import PhotosUI
import SwiftUI

/// 앱 첫 화면: 사진에서 열기, 백탭·동작 버튼 설정 안내, Safari 확장 켜는 법.
struct HomeView: View {
    @EnvironmentObject private var store: SnapshotStore
    @State private var picked: PhotosPickerItem?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    PhotosPicker(selection: $picked, matching: .images) {
                        Label("사진에서 열기", systemImage: "photo.on.rectangle")
                    }
                    if let message = store.errorMessage {
                        Text(message).foregroundStyle(.red)
                    }
                } footer: {
                    Text("스크린샷 속 일본어를 눌러 뜻·읽기·한자음을 봅니다. 단축어로 찍은 스크린샷은 사진 앱에 저장되지 않고, 앱에서 나가면 지워집니다. 이미지는 기기 밖으로 나가지 않습니다.")
                }

                Section("백탭·동작 버튼으로 바로 열기") {
                    Step(1, "단축어 앱에서 새 단축어를 만듭니다.")
                    Step(2, "「스크린샷 찍기」 동작을 넣습니다.")
                    Step(3, "그 아래에 YomuKo의 「YomuKo에서 보기」를 넣습니다.")
                    Step(4, "설정 → 손쉬운 사용 → 터치 → 뒷면 탭에서 이 단축어를 고릅니다. 동작 버튼이 있으면 설정 → 동작 버튼 → 단축어에서도 고를 수 있습니다.")
                }

                Section("Safari에서 쓰기") {
                    Step(1, "설정 → 앱 → Safari → 확장 프로그램 → YomuKo를 켜고, 웹사이트 접근을 「허용」으로 둡니다.")
                    Step(2, "일본어가 있는 웹페이지에서 단어를 누릅니다. 링크 안의 단어는 한 번 누르면 뜻, 다시 누르면 이동합니다.")
                }
            }
            .navigationTitle("YomuKo")
        }
        .onChange(of: picked) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self) {
                    try? await store.open(imageData: data)
                } else {
                    store.errorMessage = "사진을 읽지 못했습니다"
                }
                picked = nil
            }
        }
        .fullScreenCover(item: $store.current) { snapshot in
            SnapshotScreen(snapshot: snapshot)
        }

    }
}

private struct Step: View {
    let number: Int
    let text: String

    init(_ number: Int, _ text: String) {
        self.number = number
        self.text = text
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("\(number)").font(.footnote.bold()).foregroundStyle(.secondary)
            Text(text)
        }
    }
}

/// 스냅샷 전체 화면 (닫기 버튼만 둔다)
private struct SnapshotScreen: View {
    @EnvironmentObject private var store: SnapshotStore
    let snapshot: Snapshot

    var body: some View {
        // 단축어를 다시 실행해 새 스냅샷이 오면 화면(WebView·OCR)을 새로 만든다
        SnapshotWebView(snapshot: snapshot)
            .id(snapshot.id)
            .ignoresSafeArea(edges: .bottom)
            .background(Color.black)
            .overlay(alignment: .topTrailing) {
                Button {
                    store.close()
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .font(.title)
                        .symbolRenderingMode(.palette)
                        .foregroundStyle(.white, .black.opacity(0.6))
                }
                .accessibilityLabel("닫기")
                .padding(12)
            }
            // 앱 전환 화면에 남는 캡처(시스템이 디스크에 저장)에 스냅샷이 찍히지 않게 가린다
            .overlay {
                if store.obscured {
                    Color.black.ignoresSafeArea()
                }
            }
    }
}
