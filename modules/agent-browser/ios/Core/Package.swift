// swift-tools-version: 6.0
// The plain Swift core of the agent browser (node 12).
// AgentBrowserLogic has no UIKit or WebKit import, so it builds and runs on macOS
// with the command line tools: `swift run logic-checks`.
// AgentBrowserWebKit and its tests need Xcode and an iOS simulator.
import PackageDescription

let package = Package(
  name: "AgentBrowserCore",
  platforms: [.macOS(.v14), .iOS(.v17)],
  products: [
    .library(name: "AgentBrowserLogic", targets: ["AgentBrowserLogic"]),
    .library(name: "AgentBrowserWebKit", targets: ["AgentBrowserWebKit"]),
  ],
  targets: [
    .target(name: "AgentBrowserLogic"),
    .target(name: "AgentBrowserWebKit", dependencies: ["AgentBrowserLogic"]),
    .executableTarget(name: "logic-checks", dependencies: ["AgentBrowserLogic"]),
    .testTarget(name: "AgentBrowserWebKitTests", dependencies: ["AgentBrowserWebKit", "AgentBrowserLogic"]),
  ],
  swiftLanguageModes: [.v5]
)
