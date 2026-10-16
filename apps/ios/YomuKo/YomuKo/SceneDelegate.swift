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

}
