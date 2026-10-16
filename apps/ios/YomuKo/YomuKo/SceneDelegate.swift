//
//  SceneDelegate.swift
//  YomuKo
//
//  Created by jihoon_macbook_air_13_m2 on 2026. 10. 16..
//

import SwiftUI
import UIKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        // 첫 화면은 SwiftUI (사진에서 열기·단축어 안내·스냅샷 화면)
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = UIHostingController(
            rootView: HomeView().environmentObject(SnapshotStore.shared)
        )
        window.makeKeyAndVisible()
        self.window = window
    }

    // 스냅샷은 잠깐 보는 것: 비활성이면 가리고, 백그라운드로 가면 메모리에서 지운다.
    // 시스템이 앱 전환 화면용으로 저장하는 캡처에 스냅샷이 남지 않게 한다
    func sceneWillResignActive(_ scene: UIScene) {
        SnapshotStore.shared.obscured = true
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        SnapshotStore.shared.obscured = false
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        SnapshotStore.shared.close()
    }

}
